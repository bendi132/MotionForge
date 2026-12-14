/** Deterministic timelines of the soldiers and the general: every state is a pure function of time. */
import { rng } from '../core/util';

export const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (a: number, b: number, t: number) => {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
};

export interface Soldier {
  id: number;
  rank: number;
  x: number;
  z: number;
  panic: number;
  /** Time the musket is let go. */
  drop: number;
  /** Time the body starts to fall, or Infinity. */
  fall: number;
  fallDir: number;
  /** Flight after panic: heading (radians, 0 = +Z) and distance. */
  flee: number;
  fleeDist: number;
  shots: number[];
  phase: number;
}

export const FLEE_SPEED = 1.25;
export const FALL_TIME = 0.75;

/** Where Napoleon ends up, alone at the edge of the field. */
export const REFUGE: [number, number] = [5.5, 2.6];

/** Length of a fallen body along the ground, in metres. */
const LYING = 1.7;

/** Well separated places over the whole field where the broken army ends up. */
function scatterSpots(count: number, r: () => number): [number, number][] {
  const spots: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    let best: [number, number] = [0, 0], score = -1;
    for (let k = 0; k < 40; k++) {
      const p: [number, number] = [(r() - 0.5) * 9.4, -5.8 + r() * 10.4];
      if (Math.hypot(p[0] - REFUGE[0], p[1] - REFUGE[1]) < 2) continue;
      const d = Math.min(9, ...spots.map((s) => Math.hypot(s[0] - p[0], s[1] - p[1])));
      if (d > score) { score = d; best = p; }
    }
    spots.push(best);
  }
  return spots;
}

/** How close two bodies lying on the ground come to each other. */
function gap(a: [number, number, number, number], b: [number, number, number, number]) {
  let min = Infinity;
  for (let i = 0; i <= 6; i++) {
    for (let j = 0; j <= 6; j++) {
      min = Math.min(min, Math.hypot(a[0] + a[2] * (i / 6) - b[0] - b[2] * (j / 6), a[1] + a[3] * (i / 6) - b[1] - b[3] * (j / 6)));
    }
  }
  return min;
}

export function makeSoldiers(count: number, seed: number): Soldier[] {
  const r = rng(seed + 1);
  const cols = 10, ranks = Math.ceil(count / cols);
  const home = Array.from({ length: count }, (_, i) => {
    const col = i % cols, rank = Math.floor(i / cols); // rank 0 is the front line (+Z)
    return { col, rank, x: (col - (cols - 1) / 2) * 0.72 + (r() - 0.5) * 0.04, z: ((ranks - 1) / 2 - rank) * 0.78 + (r() - 0.5) * 0.04 };
  });
  // The outermost soldiers take the outermost places, so paths rarely cross.
  const spots = scatterSpots(count, r);
  const assigned = new Map<number, [number, number]>();
  const order = home.map((_, i) => i).sort((a, b) => Math.hypot(home[b].x, home[b].z) - Math.hypot(home[a].x, home[a].z));
  for (const i of order) {
    let best = 0, bestD = Infinity;
    spots.forEach((s, k) => {
      const d = Math.hypot(s[0] - home[i].x, s[1] - home[i].z);
      if (d < bestD) { bestD = d; best = k; }
    });
    assigned.set(i, spots.splice(best, 1)[0]);
  }
  const lying: [number, number, number, number][] = [];
  return home.map(({ col, rank, x, z }, i) => {
    const edge = col === 0 || col === cols - 1;
    const panic = 15.6 + Math.min(rank, edge ? 2 : 99) * 0.2 + r() * 0.9;
    // The front three ranks fire on the lowered hand; the first rank manages a second shot.
    const shots: number[] = [];
    if (rank < 3) shots.push(14.55 + r() * 0.12);
    if (rank === 0) shots.push(16 + r() * 0.3);
    const spot = assigned.get(i)!;
    const flee = Math.atan2(spot[0] - x, spot[1] - z);
    const fleeDist = Math.hypot(spot[0] - x, spot[1] - z);
    const falls = true;
    let fallDir = 0;
    if (falls) {
      // Fall in the direction that keeps clear of the others already on the ground.
      let score = -1, body: [number, number, number, number] = [0, 0, 0, 0];
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2 + r() * 0.2;
        const candidate: [number, number, number, number] = [spot[0], spot[1], Math.sin(a) * LYING, Math.cos(a) * LYING];
        const d = Math.min(9, ...lying.map((o) => gap(candidate, o)));
        if (d > score) { score = d; body = candidate; fallDir = Math.atan2(-Math.sin(a), Math.cos(a)); }
      }
      lying.push(body);
    }
    return {
      id: i, rank, x, z, panic,
      drop: panic + 0.25 + r() * 0.9,
      fall: Math.min(21.6, panic + 0.9 + fleeDist / FLEE_SPEED + r() * 0.7),
      fallDir, flee, fleeDist,
      shots: shots.filter((t) => t < panic),
      phase: r() * 10,
    };
  });
}

export interface Body {
  x: number;
  z: number;
  heading: number;
  /** Walked distance, drives the step cycle. */
  walked: number;
  walking: number;
  /** 0 = upright, 1 = lying. */
  fallen: number;
  fallDir: number;
}

export function soldierAt(s: Soldier, t: number): Body {
  let x = s.x, z = s.z, heading = 0;
  let walked = 0, walking = 0;
  const turnStart = s.panic + 0.6;
  if (s.fleeDist > 0 && t > turnStart) {
    const turn = smooth(turnStart, turnStart + 0.6, t);
    let a = s.flee % (Math.PI * 2);
    if (a > Math.PI) a -= Math.PI * 2;
    heading = a * turn;
    const d = Math.min(s.fleeDist, Math.max(0, Math.min(t, s.fall) - turnStart - 0.4) * FLEE_SPEED);
    x += Math.sin(s.flee) * d;
    z += Math.cos(s.flee) * d;
    walked = d;
    walking = smooth(0, 0.15, d) * (1 - smooth(s.fleeDist - 0.2, s.fleeDist, d));
    if (t > s.fall) walking = 0;
  }
  const u = clamp01((t - s.fall) / FALL_TIME);
  const bounce = t > s.fall + FALL_TIME ? Math.max(0, Math.sin((t - s.fall - FALL_TIME) * 14)) * Math.exp(-(t - s.fall - FALL_TIME) * 7) * 0.06 : 0;
  return { x, z, heading, walked, walking, fallen: u * u - bounce, fallDir: s.fallDir };
}

/** Napoleon: orders the volley, sees it fail, then runs for the edge of the field. */
export function generalAt(t: number): Body {
  const from = [0.9, 6], to = REFUGE;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const dx = (to[0] - from[0]) / length, dz = (to[1] - from[1]) / length;
  // A sprint that never stops: he accelerates for 0.8 s, then runs on at 3.2 m/s straight out of the picture.
  const s = Math.max(0, t - 18.3);
  const dist = 3.2 * (s < 0.8 ? (s * s) / 1.6 : s - 0.4);
  const heading = Math.atan2(dx, dz) * smooth(17.9, 18.6, t);
  return { x: from[0] + dx * dist, z: from[1] + dz * dist, heading, walked: dist, walking: smooth(18.3, 18.6, t), fallen: 0, fallDir: 0 };
}

export interface Shot {
  t: number;
  soldier: number;
  /** Point on the ground hit by the ball. */
  x: number;
  z: number;
}

export function makeShots(soldiers: Soldier[], seed: number): Shot[] {
  const r = rng(seed + 9);
  return soldiers.flatMap((s) => s.shots.map((t) => {
    const side = s.rank >= 3 ? Math.sign(s.x) : 0;
    return {
      t, soldier: s.id,
      x: s.x + (side ? side * (0.9 + r() * 0.8) : (r() - 0.5) * 0.7),
      z: s.z + (side ? (r() - 0.5) * 0.6 : 1.0 + r() * 1.3),
    };
  })).sort((a, b) => a.t - b.t);
}
