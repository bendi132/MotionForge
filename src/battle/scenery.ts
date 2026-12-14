/** The battlefield: soil with sandy patches, pebbles, clods, grass tufts and small plants. */
import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry,
  InstancedMesh, Mesh, MeshStandardMaterial, Object3D, PlaneGeometry, RepeatWrapping, SRGBColorSpace,
} from 'three';
import { rng } from '../core/util';
import { fbm, noise } from '../scene/noise';
import { ground, NESTS, soil as soilHeight } from './terrain';

function grain() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  const image = c.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise((x / size) * 16, (y / size) * 16, 3, 16) * 0.35 + noise((x / size) * 64, (y / size) * 64, 4, 64) * 0.35
        + noise((x / size) * 256, (y / size) * 256, 5, 256) * 0.3;
      const v = Math.max(0, Math.min(255, 205 + (n - 0.5) * 260));
      image.data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  c.putImageData(image, 0, 0);
  const t = new CanvasTexture(canvas);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.repeat.set(36, 36);
  t.anisotropy = 8;
  t.colorSpace = SRGBColorSpace;
  return t;
}

function lumpy(detail: number, seed: number) {
  const g = new IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.65 + 0.7 * fbm(x * 1.7 + y * 0.9, z * 1.7 - y * 0.6, seed);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** Bent, tapering blades from a common root; height 1. */
function tuft(blades: number, width: number, seed: number) {
  const r = rng(seed);
  const position: number[] = [];
  for (let b = 0; b < blades; b++) {
    const a = r() * Math.PI * 2, lean = 0.15 + r() * 0.6, h = 0.5 + r() * 0.5;
    const ox = (r() - 0.5) * 0.25, oz = (r() - 0.5) * 0.25;
    const sx = -Math.sin(a) * width, sz = Math.cos(a) * width;
    const point = (u: number) => [ox + Math.cos(a) * lean * u * u, h * (u - 0.25 * u * u * lean), oz + Math.sin(a) * lean * u * u, 1 - u * 0.95];
    for (let i = 0; i < 4; i++) {
      const [x0, y0, z0, w0] = point(i / 4), [x1, y1, z1, w1] = point((i + 1) / 4);
      position.push(x0 - sx * w0, y0, z0 - sz * w0, x0 + sx * w0, y0, z0 + sz * w0, x1 + sx * w1, y1, z1 + sz * w1);
      position.push(x0 - sx * w0, y0, z0 - sz * w0, x1 + sx * w1, y1, z1 + sz * w1, x1 - sx * w1, y1, z1 - sz * w1);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(position, 3));
  g.computeVertexNormals();
  return g;
}

export function buildBattlefield(seed: number): Group {
  const group = new Group();
  const r = rng(seed + 20);
  const plane = new PlaneGeometry(70, 70, 420, 420);
  plane.rotateX(-Math.PI / 2);
  const p = plane.getAttribute('position');
  const colors = new Float32Array(p.count * 3);
  const soil = new Color('#5d4329'), sand = new Color('#a98e5f'), dark = new Color('#3b2b1b'), moss = new Color('#56612c');
  const c = new Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i);
    p.setY(i, soilHeight(x, z));
    c.copy(soil).lerp(sand, Math.min(1, Math.max(0, (fbm(x * 0.55, z * 0.55, 21) - 0.45) * 4)));
    c.lerp(dark, Math.min(1, Math.max(0, (fbm(x * 1.4, z * 1.4, 22) - 0.55) * 3)));
    const far = Math.min(1, Math.max(0, (Math.hypot(x, z - 1) - 7) / 6));
    c.lerp(moss, Math.max(far * 0.85, Math.min(1, Math.max(0, (fbm(x * 0.8, z * 0.8, 23) - 0.62) * 4)) * 0.7));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  plane.setAttribute('color', new BufferAttribute(colors, 3));
  plane.computeVertexNormals();
  const map = grain();
  const soilMesh = new Mesh(plane, new MeshStandardMaterial({ vertexColors: true, map, bumpMap: map, bumpScale: 1.6, roughness: 0.97 }));
  soilMesh.receiveShadow = true;
  group.add(soilMesh);

  const dummy = new Object3D();
  const scatter = (
    geometry: BufferGeometry, color: string, count: number, spread: number, size: [number, number],
    o: { flat?: number; shadow?: boolean; clear?: number; sink?: number } = {},
  ) => {
    const mesh = new InstancedMesh(geometry, new MeshStandardMaterial({ roughness: 0.9, side: DoubleSide }), count);
    const base = new Color(color);
    for (let i = 0; i < count; i++) {
      let x = 0, z = 0;
      do {
        const d = Math.pow(r(), 0.8) * spread, a = r() * Math.PI * 2;
        x = Math.cos(a) * d;
        z = 1 + Math.sin(a) * d;
      } while ((o.clear && Math.abs(x) < o.clear * 0.8 && Math.abs(z - 1.5) < o.clear) || NESTS.some((n) => Math.hypot(x - n.x, z - n.z) < 0.8)
        // Keep the lone forager of the opening in clear view.
        || (size[1] > 0.02 && Math.hypot(x - 0.3, z - 6.7) < 1.1));
      const k = size[0] + Math.pow(r(), 2.5) * (size[1] - size[0]);
      dummy.position.set(x, ground(x, z) - k * (o.sink ?? 0), z);
      dummy.rotation.set((r() - 0.5) * 0.3, r() * Math.PI * 2, (r() - 0.5) * 0.3);
      dummy.scale.set(k, k * (o.flat ?? 1), k);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, base.clone().offsetHSL((r() - 0.5) * 0.05, (r() - 0.5) * 0.2, (r() - 0.5) * 0.16));
    }
    mesh.castShadow = o.shadow ?? true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
  };
  scatter(lumpy(1, 1), '#8a847a', 3200, 11, [0.006, 0.045], { flat: 0.6, sink: 0.2 });
  scatter(lumpy(2, 2), '#777268', 110, 14, [0.04, 0.2], { flat: 0.55, sink: 0.25, clear: 4.6 });
  scatter(lumpy(1, 3), '#56402a', 5200, 10, [0.004, 0.028], { flat: 0.7, sink: 0.15 });
  scatter(tuft(14, 0.028, 4), '#62802f', 420, 9, [0.05, 0.17], { clear: 3.6, shadow: true });
  scatter(tuft(16, 0.035, 5), '#718a34', 1600, 24, [0.15, 0.55], { clear: 6.5, shadow: false });
  scatter(tuft(22, 0.02, 6), '#a39352', 500, 12, [0.04, 0.13], { clear: 2.5, shadow: false });
  scatter(tuft(9, 0.07, 7), '#4f7a2e', 130, 12, [0.05, 0.12], { clear: 5.4 });
  // Ant hills: freshly dug grains around a dark entrance.
  const fresh = new Color('#765130'), hole = new Color('#0c0704'), pellet = lumpy(0, 9);
  NESTS.forEach((n, k) => {
    const hill = new PlaneGeometry(1.5, 1.5, 90, 90);
    hill.rotateX(-Math.PI / 2);
    const q = hill.getAttribute('position');
    const tint = new Float32Array(q.count * 3);
    for (let i = 0; i < q.count; i++) {
      const x = q.getX(i) + n.x, z = q.getZ(i) + n.z, d = Math.hypot(x - n.x, z - n.z);
      // The rim of the square dips under the field.
      q.setXYZ(i, x, ground(x, z) + (d > 0.7 ? -0.05 : 0.003), z);
      const grainy = 0.75 + fbm(x * 45, z * 45, 31) * 0.55;
      const c2 = fresh.clone().multiplyScalar(grainy).lerp(hole, Math.min(1, Math.max(0, (0.14 - d) * 14)));
      tint.set([c2.r, c2.g, c2.b], i * 3);
    }
    hill.setAttribute('color', new BufferAttribute(tint, 3));
    hill.computeVertexNormals();
    const mesh = new Mesh(hill, new MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    mesh.receiveShadow = true;
    group.add(mesh);
    const grains = new InstancedMesh(pellet, new MeshStandardMaterial({ color: '#80592f', roughness: 1 }), 700);
    const rg = rng(seed + 40 + k);
    for (let i = 0; i < 700; i++) {
      const d = 0.12 + Math.abs(rg() + rg() - 1) * 0.5, a = rg() * Math.PI * 2;
      const x = n.x + Math.cos(a) * d, z = n.z + Math.sin(a) * d;
      dummy.position.set(x, ground(x, z), z);
      dummy.rotation.set(rg() * 3, rg() * 3, rg() * 3);
      dummy.scale.setScalar(0.006 + rg() * 0.012);
      dummy.updateMatrix();
      grains.setMatrixAt(i, dummy.matrix);
    }
    grains.receiveShadow = grains.castShadow = true;
    group.add(grains);
  });
  return group;
}
