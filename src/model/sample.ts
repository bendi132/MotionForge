import {
  BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  SphereGeometry, Vector3,
} from 'three';
import type { BoneData, RigData, Vec3 } from '../core/types';
import { makeBone } from '../rig/skeleton';

/** A tube through the given joints whose radius tapers from joint to joint. */
function limb(points: Vec3[], radii: number[], radial = 9, perSegment = 12): BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  const rings: { c: Vector3; r: number; d: Vector3 }[] = [];
  for (let s = 0; s < points.length - 1; s++) {
    const a = new Vector3(...points[s]), b = new Vector3(...points[s + 1]);
    for (let i = s ? 1 : 0; i <= perSegment; i++) {
      const u = i / perSegment;
      // Slight swelling between joints reads as segmented exoskeleton.
      const swell = 1 + 0.28 * Math.sin(Math.PI * u);
      const r = (radii[s] + (radii[s + 1] - radii[s]) * u) * swell;
      const d = b.clone().sub(a).normalize();
      if (i === perSegment && s < points.length - 2) {
        d.add(new Vector3(...points[s + 2]).sub(b).normalize()).normalize();
      }
      rings.push({ c: a.clone().lerp(b, u), r, d });
    }
  }
  let normal = new Vector3(0, 1, 0);
  rings.forEach((ring) => {
    normal.sub(ring.d.clone().multiplyScalar(normal.dot(ring.d)));
    if (normal.lengthSq() < 1e-6) normal.set(1, 0, 0).sub(ring.d.clone().multiplyScalar(ring.d.x));
    normal.normalize();
    const side = ring.d.clone().cross(normal);
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const p = ring.c.clone().addScaledVector(normal, Math.cos(a) * ring.r).addScaledVector(side, Math.sin(a) * ring.r);
      positions.push(p.x, p.y, p.z);
    }
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < radial; k++) {
      const a = i * radial + k, b = i * radial + ((k + 1) % radial), c = a + radial, d = b + radial;
      index.push(a, b, c, b, d, c);
    }
  }
  for (const [ringIndex, flip] of [[0, false], [rings.length - 1, true]] as const) {
    const ring = rings[ringIndex];
    const center = positions.length / 3;
    positions.push(ring.c.x, ring.c.y, ring.c.z);
    for (let k = 0; k < radial; k++) {
      const a = ringIndex * radial + k, b = ringIndex * radial + ((k + 1) % radial);
      if (flip) index.push(center, a, b);
      else index.push(center, b, a);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

function ellipsoid(center: Vec3, size: Vec3, tilt = 0): BufferGeometry {
  const g = new SphereGeometry(1, 40, 28);
  g.deleteAttribute('uv');
  g.scale(...size);
  g.rotateX(tilt);
  g.translate(...center);
  return g;
}

// Left-side limbs; the right side is mirrored in X. The ant faces +Z.
const LEGS: [string, Vec3[]][] = [
  ['Front', [[0.1, 0.42, 0.22], [0.26, 0.38, 0.36], [0.5, 0.56, 0.56], [0.66, 0.18, 0.74], [0.76, 0.02, 0.92]]],
  ['Middle', [[0.12, 0.4, 0.06], [0.3, 0.37, 0.06], [0.64, 0.6, 0.04], [0.86, 0.18, 0.02], [1.04, 0.02, -0.02]]],
  ['Rear', [[0.1, 0.4, -0.1], [0.26, 0.36, -0.22], [0.54, 0.62, -0.52], [0.72, 0.2, -0.84], [0.86, 0.02, -1.1]]],
];
const ANTENNA: Vec3[] = [[0.1, 0.64, 0.8], [0.3, 0.92, 0.94], [0.4, 0.78, 1.24], [0.44, 0.64, 1.42]];
const SEGMENTS = ['Coxa', 'Femur', 'Tibia', 'Tarsus'];
const mirror = (p: Vec3[]): Vec3[] => p.map(([x, y, z]) => [-x, y, z]);

export function createSampleAnt(): Group {
  const body = new MeshStandardMaterial({ name: 'Chitin', color: '#7a2e16', roughness: 0.38, metalness: 0.1 });
  const dark = new MeshStandardMaterial({ name: 'Gaster', color: '#2a120b', roughness: 0.28, metalness: 0.15 });
  const limbs = new MeshStandardMaterial({ name: 'Legs', color: '#4a1c0e', roughness: 0.45, metalness: 0.05 });
  const eye = new MeshStandardMaterial({ name: 'Eyes', color: '#050505', roughness: 0.08, metalness: 0.4 });
  const group = new Group();
  group.name = 'Sample ant';
  const add = (name: string, g: BufferGeometry, m: MeshStandardMaterial) => {
    if (g.attributes.uv) g.deleteAttribute('uv');
    const mesh = new Mesh(g, m);
    mesh.name = name;
    group.add(mesh);
  };
  add('Thorax', ellipsoid([0, 0.46, 0.08], [0.17, 0.17, 0.34]), body);
  add('Neck', limb([[0, 0.48, 0.32], [0, 0.53, 0.52]], [0.07, 0.07]), body);
  add('Head', ellipsoid([0, 0.54, 0.7], [0.23, 0.18, 0.25], 0.35), body);
  add('Petiole', ellipsoid([0, 0.46, -0.34], [0.07, 0.11, 0.09]), body);
  add('Waist', limb([[0, 0.44, -0.2], [0, 0.46, -0.34], [0, 0.45, -0.5]], [0.05, 0.05, 0.05]), body);
  add('Gaster', ellipsoid([0, 0.47, -0.8], [0.29, 0.25, 0.4], -0.12), dark);
  for (const x of [-0.19, 0.19]) add('Eye', ellipsoid([x, 0.6, 0.76], [0.065, 0.075, 0.085]), eye);
  for (const x of [-1, 1]) {
    add('Mandible', limb([[x * 0.1, 0.46, 0.88], [x * 0.13, 0.4, 1.04], [x * 0.02, 0.37, 1.1]], [0.045, 0.03, 0.006]), dark);
    add('Antenna', limb(x > 0 ? ANTENNA : mirror(ANTENNA), [0.028, 0.025, 0.02, 0.016]), limbs);
    for (const [name, pts] of LEGS) {
      add(`${name} leg`, limb(x > 0 ? pts : mirror(pts), [0.062, 0.052, 0.036, 0.024, 0.009]), limbs);
    }
  }
  return group;
}

/** A ready-made skeleton for the sample ant. */
export function createSampleRig(): RigData {
  const bones: BoneData[] = [];
  const legs: RigData['legs'] = {};
  const add = (name: string, parent: BoneData | null, head: Vec3, tail: Vec3, radius = 1) => {
    const b = makeBone({ name, parentId: parent?.id ?? null, head, tail, radius });
    bones.push(b);
    return b;
  };
  const mark = (r: BoneData['role'], b: BoneData) => { b.role = r; return b; };
  const thorax = add('Thorax', null, [0, 0.46, -0.2], [0, 0.47, 0.36], 2.6);
  mark('body', thorax);
  const head = mark('head', add('Head', thorax, [0, 0.49, 0.38], [0, 0.55, 0.92], 3.2));
  const petiole = mark('abdomen', add('Petiole', thorax, [0, 0.46, -0.24], [0, 0.46, -0.46], 1.4));
  mark('abdomen', add('Gaster', petiole, [0, 0.46, -0.46], [0, 0.47, -1.14], 3.6));
  // With +Z as the front, the ant's left side is +X.
  for (const [side, sign] of [['L', 1], ['R', -1]] as const) {
    const pts = sign > 0 ? ANTENNA : mirror(ANTENNA);
    let parent = head;
    ['Scape', 'Funiculus', 'Antenna tip'].forEach((seg, i) => {
      parent = mark('antenna', add(`${seg} ${side}`, parent, pts[i], pts[i + 1], 0.55));
    });
    for (const [name, left] of LEGS) {
      const p = sign > 0 ? left : mirror(left);
      let from = thorax;
      SEGMENTS.forEach((seg, i) => {
        from = mark('leg', add(`${name} ${seg} ${side}`, from, p[i], p[i + 1], 0.65));
        if (i === 0) legs[`${name.toLowerCase()}${side === 'L' ? 'Left' : 'Right'}` as keyof RigData['legs']] = from.id;
      });
    }
  }
  return { bones, front: '+z', legs };
}
