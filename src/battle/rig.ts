/** Splits the soldier and Napoleon models into rigid parts and poses them, one instanced mesh per part. */
import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, Color, Euler, InstancedMesh, Material, Matrix4, MeshStandardMaterial,
  Quaternion, Vector3, type Mesh, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const HIP = 0.59, KNEE = 0.34, SHOULDER = 0.99;
const ARM = 0.27;

/** All triangles of the meshes under `root`, in one non-indexed geometry, scaled to `height` with feet at the origin. */
function flatten(root: Object3D, filter: (mesh: Mesh) => boolean, turn: number, scale: number, offset: Vector3) {
  const position: number[] = [], normal: number[] = [], uv: number[] = [];
  let material: MeshStandardMaterial | null = null;
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !filter(mesh)) return;
    material ??= mesh.material as MeshStandardMaterial;
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    g.applyMatrix4(mesh.matrixWorld);
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), t = g.getAttribute('uv');
    for (let i = 0; i < p.count; i++) {
      position.push(p.getX(i), p.getY(i), p.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      uv.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.applyMatrix4(new Matrix4().makeScale(scale, scale, scale).multiply(new Matrix4().makeRotationY(turn)));
  g.translate(offset.x, offset.y, offset.z);
  return { geometry: g, material: material! as MeshStandardMaterial };
}

function pick(g: BufferGeometry, test: (x: number, y: number, z: number) => boolean) {
  const p = g.getAttribute('position');
  const keep: number[] = [];
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    if (test(x, y, z)) keep.push(i, i + 1, i + 2);
  }
  const out = new BufferGeometry();
  for (const [name, attribute] of Object.entries(g.attributes)) {
    const size = attribute.itemSize;
    const data = new Float32Array(keep.length * size);
    keep.forEach((v, i) => { for (let k = 0; k < size; k++) data[i * size + k] = attribute.getComponent(v, k); });
    out.setAttribute(name, new BufferAttribute(data, size));
  }
  return out;
}

export interface Part { geometry: BufferGeometry; material: Material; pivot?: Vector3 }
export type Parts = Record<string, Part>;

const solid = (color: string) => new MeshStandardMaterial({ color: new Color(color), roughness: 0.85 });
const box = (w: number, h: number, d: number, y: number) => new BoxGeometry(w, h, d).translate(0, y, 0);

export function soldierParts(root: Object3D): Parts {
  const scale = 0.645;
  const isRifle = (m: Mesh) => /rifle/i.test(m.name) || /rifle/i.test(m.parent?.name ?? '');
  const probe = flatten(root, (m) => !isRifle(m), 0, scale, new Vector3()).geometry;
  // Centre on the legs, which are symmetric (the plume is not).
  const legs = pick(probe, (_x, y) => y < 0.5);
  legs.computeBoundingBox();
  const c = legs.boundingBox!.getCenter(new Vector3());
  const offset = new Vector3(-c.x, -legs.boundingBox!.min.y, -c.z);
  const body = flatten(root, (m) => !isRifle(m), 0, scale, offset);
  const rifle = flatten(root, isRifle, 0, scale, offset);
  rifle.geometry.computeBoundingBox();
  const rc = rifle.geometry.boundingBox!.getCenter(new Vector3());
  // Origin of the musket at the grip, barrel along +Y.
  rifle.geometry.translate(-rc.x, -rifle.geometry.boundingBox!.min.y - 0.42, -rc.z);
  // The modelled musket is taller than its owner.
  rifle.geometry.scale(0.85, 0.85, 0.85);
  const material = body.material;
  material.roughness = 0.82;
  material.metalness = 0;
  rifle.material.roughness = 0.45;
  rifle.material.metalness = 0.35;
  const cut = (test: (x: number, y: number) => boolean) => ({ geometry: pick(body.geometry, test), material });
  const coat = solid('#232a8c'), skin = solid('#c98a5c'), cuff = solid('#b3202a'), trouser = solid('#141414');
  const fill = (g: BufferGeometry, m: Material) => ({ geometry: g, material: m });
  return {
    torso: cut((_x, y) => y >= HIP),
    thighL: cut((x, y) => y >= KNEE && y < HIP && x >= 0),
    thighR: cut((x, y) => y >= KNEE && y < HIP && x < 0),
    shinL: cut((x, y) => y < KNEE && x >= 0),
    shinR: cut((x, y) => y < KNEE && x < 0),
    // The model has no arms and its legs are single boxes: these fill the gaps.
    kneeL: fill(box(0.085, 0.07, 0.085, -0.1), trouser),
    kneeR: fill(box(0.085, 0.07, 0.085, -0.1), trouser),
    upperL: fill(box(0.095, ARM + 0.03, 0.1, -ARM / 2), coat),
    upperR: fill(box(0.095, ARM + 0.03, 0.1, -ARM / 2), coat),
    foreL: fill(box(0.085, ARM - 0.02, 0.09, -ARM / 2 + 0.02), coat),
    foreR: fill(box(0.085, ARM - 0.02, 0.09, -ARM / 2 + 0.02), coat),
    cuffL: fill(box(0.09, 0.04, 0.095, -ARM + 0.04), cuff),
    cuffR: fill(box(0.09, 0.04, 0.095, -ARM + 0.04), cuff),
    handL: fill(box(0.07, 0.08, 0.06, -ARM - 0.02), skin),
    handR: fill(box(0.07, 0.08, 0.06, -ARM - 0.02), skin),
    rifle: { geometry: rifle.geometry, material: rifle.material },
  };
}

/** True when the mesh sits under a node whose name starts with `group`. */
function under(mesh: Object3D, group: string) {
  for (let o: Object3D | null = mesh; o; o = o.parent) if (o.name.startsWith(group)) return true;
  return false;
}

/** Napoleon's model already separates head, body, arms and legs; only the knees are cut here. */
export function generalParts(root: Object3D): Parts {
  const all = flatten(root, () => true, 0, 1, new Vector3()).geometry;
  all.computeBoundingBox();
  const size = all.boundingBox!.getSize(new Vector3());
  const boots = flatten(root, (m) => under(m, 'left_leg') || under(m, 'right_leg'), 0, 1, new Vector3()).geometry;
  boots.computeBoundingBox();
  const c = boots.boundingBox!.getCenter(new Vector3());
  const scale = 1.74 / size.y;
  // The model looks towards -Z; turn it to face +Z like everyone else.
  const offset = new Vector3(c.x * scale, -all.boundingBox!.min.y * scale, c.z * scale);
  const get = (test: (m: Mesh) => boolean) => flatten(root, test, Math.PI, scale, offset);
  const body = get((m) => !under(m, 'right_arm') && !under(m, 'left_leg') && !under(m, 'right_leg'));
  const arm = get((m) => under(m, 'right_arm'));
  const legs = [get((m) => under(m, 'left_leg')), get((m) => under(m, 'right_leg'))];
  for (const part of [body, arm, ...legs]) {
    part.material.roughness = 0.75;
    part.material.metalness = 0;
  }
  // The arm group also carries a loose thin blade that looks stuck into him: only the sleeve is kept.
  const isSleeve = (_x: number, y: number) => y > 0.68 && y < 1.42;
  const sleeve = pick(arm.geometry, isSleeve);
  sleeve.computeBoundingBox();
  const box3 = sleeve.boundingBox!;
  // Shoulder joint: near the top of the sleeve, on the side next to the body.
  const centre = box3.getCenter(new Vector3()).x;
  const parts: Parts = {
    torso: body,
    armR: { geometry: sleeve, material: arm.material, pivot: new Vector3(centre, box3.max.y - 0.09, 0) },
  };
  const centres = legs.map((leg) => {
    leg.geometry.computeBoundingBox();
    return leg.geometry.boundingBox!.getCenter(new Vector3()).x;
  });
  // The two legs can sit on the same side of the middle, so compare them with each other.
  legs.forEach((leg, i) => {
    const side = centres[i] >= centres[1 - i] ? 'L' : 'R';
    parts[`thigh${side}`] = { geometry: pick(leg.geometry, (_x, y) => y >= KNEE), material: leg.material };
    parts[`shin${side}`] = { geometry: pick(leg.geometry, (_x, y) => y < KNEE), material: leg.material };
  });
  return parts;
}

export interface Pose {
  /** Forward swing of the thighs and bend of the knees, radians. */
  legL: number; legR: number; kneeL: number; kneeR: number;
  lean: number; twist: number; roll: number;
  handL: Vector3; handR: Vector3;
  /** Raise of a modelled right arm (Napoleon), radians forward and up, about `shoulder`. */
  armR: number;
  shoulder: Vector3;
  /** Musket in body space, or null once dropped (then `loose` places it in the world). */
  rifle: Matrix4 | null;
  loose: Matrix4 | null;
}

export const newPose = (): Pose => ({
  armR: 0, shoulder: new Vector3(-0.2, 1.22, 0), legL: 0, legR: 0, kneeL: 0, kneeR: 0, lean: 0, twist: 0, roll: 0,
  handL: new Vector3(0.255, 0.49, 0.02), handR: new Vector3(-0.255, 0.49, 0.02), rifle: null, loose: null,
});

const q = new Quaternion(), e = new Euler(), one = new Vector3(1, 1, 1), v = new Vector3();
const down = new Vector3(0, -1, 0);
const local = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new Matrix4().compose(new Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);

/** A pivot inside part space: rotate about (0, y, 0). */
const about = (y: number, rx: number, ry = 0, rz = 0) => local(0, y, 0, rx, ry, rz).multiply(local(0, -y, 0));

function arm(shoulder: Vector3, hand: Vector3, side: number): [Matrix4, Matrix4] {
  const reach = v.subVectors(hand, shoulder).length();
  const d = Math.min(reach, ARM * 2 - 0.001);
  const dir = v.clone().normalize();
  const h = Math.sqrt(Math.max(0, ARM * ARM - (d * d) / 4));
  const pole = new Vector3(side * 0.2, -0.3, -1);
  pole.addScaledVector(dir, -pole.dot(dir)).normalize();
  const elbow = shoulder.clone().addScaledVector(dir, d / 2).addScaledVector(pole, h);
  const end = shoulder.clone().addScaledVector(dir, d);
  const bone = (a: Vector3, b: Vector3) =>
    new Matrix4().compose(a, q.setFromUnitVectors(down, b.clone().sub(a).normalize()), one);
  return [bone(shoulder, elbow), bone(elbow, end)];
}

export type PartMatrices = Record<string, Matrix4>;

/** World matrices of every part for one body standing at `root`. */
export function solve(root: Matrix4, p: Pose): PartMatrices {
  const bob = HIP * (Math.cos(Math.min(Math.abs(p.legL), Math.abs(p.legR))) - 1);
  const base = root.clone().multiply(local(0, bob, 0));
  const torso = base.clone().multiply(about(HIP, p.lean, p.twist, p.roll));
  const out: PartMatrices = { torso };
  for (const [side, swing, knee] of [['L', p.legL, p.kneeL], ['R', p.legR, p.kneeR]] as const) {
    const thigh = base.clone().multiply(about(HIP, -swing));
    const shin = thigh.clone().multiply(about(KNEE, knee));
    out[`thigh${side}`] = thigh;
    out[`shin${side}`] = shin;
    out[`knee${side}`] = thigh.clone().multiply(local(side === 'L' ? 0.078 : -0.078, KNEE + 0.1, 0));
  }
  for (const [side, sign, hand] of [['L', 1, p.handL], ['R', -1, p.handR]] as const) {
    const [upper, fore] = arm(new Vector3(sign * 0.215, SHOULDER, 0), hand, sign);
    out[`upper${side}`] = torso.clone().multiply(upper);
    out[`fore${side}`] = out[`cuff${side}`] = out[`hand${side}`] = torso.clone().multiply(fore);
  }
  const j = p.shoulder;
  out.armR = torso.clone().multiply(local(j.x, j.y, j.z, -p.armR, 0, -p.armR * 0.22)).multiply(local(-j.x, -j.y, -j.z));
  if (p.rifle) out.rifle = torso.clone().multiply(p.rifle);
  else if (p.loose) out.rifle = p.loose;
  return out;
}

const hidden = new Matrix4().makeScale(0, 0, 0);

export class Troop {
  meshes: [string, InstancedMesh][];

  constructor(parts: Parts, count: number) {
    this.meshes = Object.entries(parts).map(([name, part]) => {
      const mesh = new InstancedMesh(part.geometry, part.material, count);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return [name, mesh];
    });
  }

  set(i: number, m: PartMatrices) {
    for (const [name, mesh] of this.meshes) mesh.setMatrixAt(i, m[name] ?? hidden);
  }

  commit() {
    for (const [, mesh] of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }
}

export interface SeatedJoints {
  neck: Vector3;
  shoulder: Record<'L' | 'R', Vector3>;
  elbow: Record<'L' | 'R', Vector3>;
  hand: Record<'L' | 'R', Vector3>;
}

/**
 * Napoleon for the study: head, torso, both arms (cut at the elbow) and both legs as separate rigid parts.
 * L and R are on the world side of +X and -X when he faces +Z.
 */
export function seatedParts(root: Object3D, k = 1): { parts: Parts; joints: SeatedJoints } {
  const all = flatten(root, () => true, 0, 1, new Vector3()).geometry;
  all.computeBoundingBox();
  const size = all.boundingBox!.getSize(new Vector3());
  const boots = flatten(root, (m) => under(m, 'left_leg') || under(m, 'right_leg'), 0, 1, new Vector3()).geometry;
  boots.computeBoundingBox();
  const c = boots.boundingBox!.getCenter(new Vector3());
  const scale = (1.74 * k) / size.y;
  const offset = new Vector3(c.x * scale, -all.boundingBox!.min.y * scale, c.z * scale);
  const blade = (m: Mesh) => {
    const b = new Box3().setFromObject(m), d = b.getSize(new Vector3()).toArray().sort((a, c) => a - c);
    return d[2] > 0.8 && d[2] / Math.max(d[1], 1e-6) > 5;
  };
  const get = (test: (m: Mesh) => boolean) => flatten(root, (m) => test(m) && !(blade(m) && !under(m, 'head')), Math.PI, scale, offset);
  const limb = (m: Mesh) => under(m, 'left_arm') || under(m, 'right_arm') || under(m, 'left_leg') || under(m, 'right_leg');
  const headAll = get((m) => under(m, 'head'));
  // The head group also carries pieces of coat; only what is above the collar turns with the head.
  const NECK = 1.2;
  const head = { geometry: pick(headAll.geometry, (_x, y) => y >= NECK), material: headAll.material };
  const torsoAll = get((m) => !under(m, 'head') && !limb(m));
  const torso = { geometry: pick(mergeGeometries([torsoAll.geometry, pick(headAll.geometry, (_x, y) => y < NECK)])!, (x) => Math.abs(x) < 0.55), material: torsoAll.material };
  // A loose sword hangs beside each limb: keep what is near the limb's own middle.
  const slim = (g: BufferGeometry) => {
    const p = g.getAttribute('position'), xs: number[] = [];
    for (let i = 0; i < p.count; i += 7) xs.push(p.getX(i));
    xs.sort((a, b) => a - b);
    const mid = xs[Math.floor(xs.length / 2)];
    return pick(g, (x) => Math.abs(x - mid) < 0.16);
  };
  const arms = [get((m) => under(m, 'left_arm')), get((m) => under(m, 'right_arm'))].map((a) => ({ ...a, geometry: slim(a.geometry) }));
  const legs = [get((m) => under(m, 'left_leg')), get((m) => under(m, 'right_leg'))].map((a) => ({ ...a, geometry: slim(a.geometry) }));
  for (const part of [head, torso, ...arms, ...legs]) {
    part.material.roughness = 0.75;
    part.material.metalness = 0;
  }
  head.geometry.computeBoundingBox();
  const hb = head.geometry.boundingBox!;
  const neck = new Vector3((hb.min.x + hb.max.x) / 2, NECK, (hb.min.z + hb.max.z) / 2);

  const parts: Parts = {
    torso: { geometry: torso.geometry, material: torso.material },
    head: { geometry: head.geometry, material: head.material },
  };
  const joints: SeatedJoints = { neck, shoulder: {} as never, elbow: {} as never, hand: {} as never };
  const sleeves = arms.map((a) => {
    const g = pick(a.geometry, (_x, y) => y > 0.68 && y < 1.42);
    g.computeBoundingBox();
    return { g, material: a.material, box: g.boundingBox!, x: g.boundingBox!.getCenter(new Vector3()).x };
  });
  sleeves.forEach((s, i) => {
    const side = s.x >= sleeves[1 - i].x ? 'L' : 'R';
    const centre = s.box.getCenter(new Vector3());
    const shoulder = new Vector3(centre.x, s.box.max.y - 0.09, centre.z);
    const hand = new Vector3(centre.x, s.box.min.y, centre.z);
    const elbow = new Vector3(centre.x, (shoulder.y + hand.y) / 2 + 0.03, centre.z);
    joints.shoulder[side] = shoulder;
    joints.elbow[side] = elbow;
    joints.hand[side] = hand;
    parts[`upper${side}`] = { geometry: pick(s.g, (_x, y) => y >= elbow.y), material: s.material };
    parts[`fore${side}`] = { geometry: pick(s.g, (_x, y) => y < elbow.y), material: s.material };
  });
  const centres = legs.map((leg) => {
    leg.geometry.computeBoundingBox();
    return leg.geometry.boundingBox!.getCenter(new Vector3()).x;
  });
  legs.forEach((leg, i) => {
    const side = centres[i] >= centres[1 - i] ? 'L' : 'R';
    parts[`thigh${side}`] = { geometry: pick(leg.geometry, (_x, y) => y >= KNEE * k), material: leg.material };
    parts[`shin${side}`] = { geometry: pick(leg.geometry, (_x, y) => y < KNEE * k), material: leg.material };
  });
  return { parts, joints };
}
