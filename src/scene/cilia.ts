import { BufferAttribute, Mesh, type Material, type Object3D } from 'three';

/**
 * Beating cilia. A mesh whose material is named "Cilia" is built from strips of 6 vertices
 * (three pairs: base, middle, tip). Every strip bends along the x axis in a travelling
 * (metachronal) wave, so the fringe ripples from front to back like a real Paramecium.
 */
const isCilia = (m: Material | Material[]) => (Array.isArray(m) ? m : [m]).some((x) => x.name === 'Cilia');

interface Rest {
  base: Float32Array;
  rest: Float32Array;
  s: Float32Array;
  len: Float32Array;
}

function prepare(mesh: Mesh): Rest | null {
  const pos = mesh.geometry.getAttribute('position') as BufferAttribute;
  if (pos.count % 6) return null;
  const n = pos.count;
  const rest = new Float32Array(pos.array as ArrayLike<number>);
  const base = new Float32Array(n * 3);
  const s = new Float32Array(n);
  const len = new Float32Array(n);
  for (let k = 0; k < n; k += 6) {
    const b = [0, 1, 2].map((i) => (rest[k * 3 + i] + rest[(k + 1) * 3 + i]) / 2);
    const tip = [0, 1, 2].map((i) => (rest[(k + 4) * 3 + i] + rest[(k + 5) * 3 + i]) / 2);
    const l = Math.hypot(tip[0] - b[0], tip[1] - b[1], tip[2] - b[2]);
    for (let j = 0; j < 6; j++) {
      s[k + j] = [0, 0, 0.5, 0.5, 1, 1][j];
      len[k + j] = l;
      for (let i = 0; i < 3; i++) base[(k + j) * 3 + i] = b[i];
    }
  }
  return { base, rest, s, len };
}

export function animateCilia(root: Object3D, time: number) {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !isCilia(mesh.material)) return;
    const cache = (mesh.userData.cilia ??= prepare(mesh)) as Rest | null;
    if (!cache) return;
    const attr = mesh.geometry.getAttribute('position') as BufferAttribute;
    const a = attr.array as Float32Array;
    const { base, rest, s, len } = cache;
    for (let v = 0; v < attr.count; v++) {
      const i = v * 3;
      const bx = base[i], bz = base[i + 2];
      // Wave travels from the front (+x) to the back; a little sideways phase shift gives it a diagonal look.
      const phase = time * 22 - bx * 16 - bz * 5;
      const power = Math.sin(phase) + 0.35 * Math.sin(2 * phase + 0.8);
      const k = s[v] * s[v] * len[v];
      a[i] = rest[i] + k * 0.75 * power;
      a[i + 1] = rest[i + 1] + k * 0.18 * Math.cos(phase);
      a[i + 2] = rest[i + 2];
    }
    attr.needsUpdate = true;
  });
}
