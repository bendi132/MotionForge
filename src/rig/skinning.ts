import type { SkinSettings, Vec3 } from '../core/types';

export interface SkinBone {
  id: string;
  head: Vec3;
  tail: Vec3;
  radius: number;
  strength: number;
}

export interface SkinResult {
  /** Four bone indices per vertex. */
  indices: Uint16Array;
  /** Four weights per vertex, summing to 1. */
  weights: Float32Array;
  /** Connected part id per vertex (used by rigid mode). */
  parts: Uint32Array;
}

export interface Topology {
  /** Vertex -> welded point index. */
  weld: Uint32Array;
  pointCount: number;
  /** Welded point positions. */
  points: Float32Array;
  adjacencyStart: Uint32Array;
  adjacency: Uint32Array;
  /** Welded point -> connected part. */
  part: Uint32Array;
  partCount: number;
}

/** Welds coincident vertices and finds surface neighbours and connected parts. */
export function buildTopology(positions: Float32Array, index: Uint32Array): Topology {
  const n = positions.length / 3;
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < positions.length; i++) {
    if (positions[i] < min) min = positions[i];
    if (positions[i] > max) max = positions[i];
  }
  const q = 1 / Math.max((max - min) * 1e-5, 1e-9);
  const map = new Map<string, number>();
  const weld = new Uint32Array(n);
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
    const key = `${Math.round(x * q)},${Math.round(y * q)},${Math.round(z * q)}`;
    let id = map.get(key);
    if (id === undefined) {
      id = map.size;
      map.set(key, id);
      pts.push(x, y, z);
    }
    weld[i] = id;
  }
  const pointCount = map.size;
  const neighbours: number[][] = Array.from({ length: pointCount }, () => []);
  const link = (a: number, b: number) => {
    if (a !== b && !neighbours[a].includes(b)) {
      neighbours[a].push(b);
      neighbours[b].push(a);
    }
  };
  for (let i = 0; i + 2 < index.length; i += 3) {
    const a = weld[index[i]], b = weld[index[i + 1]], c = weld[index[i + 2]];
    link(a, b);
    link(b, c);
    link(c, a);
  }
  const adjacencyStart = new Uint32Array(pointCount + 1);
  for (let i = 0; i < pointCount; i++) adjacencyStart[i + 1] = adjacencyStart[i] + neighbours[i].length;
  const adjacency = new Uint32Array(adjacencyStart[pointCount]);
  neighbours.forEach((list, i) => adjacency.set(list, adjacencyStart[i]));

  const part = new Uint32Array(pointCount).fill(0xffffffff);
  let partCount = 0;
  for (let i = 0; i < pointCount; i++) {
    if (part[i] !== 0xffffffff) continue;
    const stack = [i];
    part[i] = partCount;
    while (stack.length) {
      const p = stack.pop()!;
      for (const o of neighbours[p]) {
        if (part[o] === 0xffffffff) {
          part[o] = partCount;
          stack.push(o);
        }
      }
    }
    partCount++;
  }
  return { weld, pointCount, points: new Float32Array(pts), adjacencyStart, adjacency, part, partCount };
}

export function segmentDistance(px: number, py: number, pz: number, a: Vec3, b: Vec3): number {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
  const len = dx * dx + dy * dy + dz * dz;
  let t = len > 0 ? ((px - a[0]) * dx + (py - a[1]) * dy + (pz - a[2]) * dz) / len : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - a[0] - dx * t, py - a[1] - dy * t, pz - a[2] - dz * t);
}

type Weights = Map<number, number>;

function normalise(w: Weights) {
  let sum = 0;
  for (const v of w.values()) sum += v;
  if (sum > 0) for (const [k, v] of w) w.set(k, v / sum);
}

function strongest(w: Weights, count: number): Weights {
  if (w.size <= count) return w;
  return new Map([...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, count));
}

/**
 * Automatic skinning. Each surface point starts bound to the nearest bone segment (with a soft
 * blend between near-equal candidates), then weights are diffused along the mesh surface so that
 * joints bend smoothly without leaking across gaps between separate limbs.
 */
export function computeWeights(
  topo: Topology,
  bones: SkinBone[],
  settings: Pick<SkinSettings, 'mode' | 'falloff' | 'smoothness' | 'paint' | 'parts'>,
): SkinResult {
  const n = topo.weld.length;
  const result: SkinResult = {
    indices: new Uint16Array(n * 4),
    weights: new Float32Array(n * 4),
    parts: new Uint32Array(n),
  };
  for (let i = 0; i < n; i++) result.parts[i] = topo.part[topo.weld[i]];
  if (!bones.length) {
    for (let i = 0; i < n; i++) result.weights[i * 4] = 1;
    return result;
  }
  const pc = topo.pointCount;
  const P = topo.points;
  const boneIndex = new Map(bones.map((b, i) => [b.id, i]));
  let field: Weights[] = new Array(pc);

  const score = (p: number, b: SkinBone) =>
    segmentDistance(P[p * 3], P[p * 3 + 1], P[p * 3 + 2], b.head, b.tail) /
    Math.max(0.05, b.radius * (0.5 + 0.5 * b.strength));

  if (settings.mode === 'rigid') {
    // Every connected part follows exactly one bone: the one closest to most of its surface.
    const totals = Array.from({ length: topo.partCount }, () => new Float64Array(bones.length));
    for (let p = 0; p < pc; p++) {
      for (let b = 0; b < bones.length; b++) totals[topo.part[p]][b] += score(p, bones[b]);
    }
    const choice = totals.map((t, part) => {
      const manual = boneIndex.get(settings.parts[String(part)]);
      if (manual !== undefined) return manual;
      let best = 0;
      for (let b = 1; b < t.length; b++) if (t[b] < t[best]) best = b;
      return best;
    });
    for (let p = 0; p < pc; p++) field[p] = new Map([[choice[topo.part[p]], 1]]);
  } else {
    // `falloff` widens or narrows the band in which neighbouring bones share a point.
    const sharpness = 8 / Math.max(0.2, settings.falloff);
    const scores = new Float64Array(bones.length);
    for (let p = 0; p < pc; p++) {
      let best = Infinity;
      for (let b = 0; b < bones.length; b++) {
        scores[b] = score(p, bones[b]);
        if (scores[b] < best) best = scores[b];
      }
      const w: Weights = new Map();
      const ref = Math.max(best, 1e-6);
      for (let b = 0; b < bones.length; b++) {
        const v = Math.pow(ref / Math.max(scores[b], 1e-6), sharpness) * bones[b].strength;
        if (v > 0.02) w.set(b, v);
      }
      const top = strongest(w, 4);
      normalise(top);
      field[p] = top;
    }
    for (let pass = 0; pass < settings.smoothness; pass++) {
      const out: Weights[] = new Array(pc);
      for (let p = 0; p < pc; p++) {
        const from = topo.adjacencyStart[p], to = topo.adjacencyStart[p + 1];
        if (to === from) {
          out[p] = field[p];
          continue;
        }
        const w: Weights = new Map();
        for (const [k, v] of field[p]) w.set(k, v * 0.5);
        const share = 0.5 / (to - from);
        for (let e = from; e < to; e++) {
          for (const [k, v] of field[topo.adjacency[e]]) w.set(k, (w.get(k) ?? 0) + v * share);
        }
        out[p] = strongest(w, 6);
        normalise(out[p]);
      }
      field = out;
    }
    // Hand-painted corrections.
    for (const stroke of settings.paint) {
      const b = boneIndex.get(stroke.boneId);
      if (b === undefined) continue;
      for (let p = 0; p < pc; p++) {
        const d = Math.hypot(P[p * 3] - stroke.point[0], P[p * 3 + 1] - stroke.point[1], P[p * 3 + 2] - stroke.point[2]);
        if (d >= stroke.radius) continue;
        const fall = 1 - (d / stroke.radius) ** 2;
        const amount = Math.max(0, Math.min(1, stroke.strength * fall));
        const w: Weights = new Map();
        for (const [k, v] of field[p]) w.set(k, v * (1 - amount));
        w.set(b, (w.get(b) ?? 0) + amount);
        field[p] = w;
      }
    }
  }

  const packed = field.map((w) => {
    const top = strongest(w, 4);
    normalise(top);
    return [...top.entries()];
  });
  for (let i = 0; i < n; i++) {
    packed[topo.weld[i]].forEach(([bone, weight], k) => {
      result.indices[i * 4 + k] = bone;
      result.weights[i * 4 + k] = weight;
    });
  }
  return result;
}
