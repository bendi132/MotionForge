/**
 * Stateless ant crowd: recruitment waves along a few pheromone trails, wandering, climbing and dying.
 * Each ant's place is an analytic function of time, so scrubbing and export give identical frames.
 */
import { Matrix4, Vector3 } from 'three';
import { rng } from '../core/util';
import { ground, NESTS } from './terrain';
import { clamp01, REFUGE, soldierAt, type Shot, type Soldier } from './soldiers';

export const WALK = 0, ATTACK = 1, DEAD = 2;

/** When the nests open. */
export const EMERGE = 8.9;

export interface Ant {
  t0: number;
  speed: number;
  sx: number; sz: number; cx: number; cz: number; ex: number; ez: number;
  length: number;
  arrive: number;
  size: number;
  /** Soldier to climb, or -1. */
  host: number;
  /** Position on the body. */
  angle: number; top: number; climb: number;
  seed: number;
  death: number;
  impactX: number; impactZ: number;
}

export interface AntState {
  position: Vector3;
  forward: Vector3;
  up: Vector3;
  clip: number;
  /** Position within the clip, in cycles. */
  phase: number;
}

export const newAntState = (): AntState => ({ position: new Vector3(), forward: new Vector3(0, 0, 1), up: new Vector3(0, 1, 0), clip: WALK, phase: 0 });

export function makeAnts(count: number, seed: number, soldiers: Soldier[]): Ant[] {
  const r = rng(seed + 2);
  const gauss = () => (r() + r() + r() - 1.5) / 1.5;
  const ants: Ant[] = [];
  const add = (a: Omit<Ant, 'length' | 'arrive' | 'seed' | 'death' | 'impactX' | 'impactZ' | 'angle' | 'top' | 'climb' | 'cx' | 'cz'>, bend: number) => {
    const dx = a.ex - a.sx, dz = a.ez - a.sz, d = Math.hypot(dx, dz) || 1;
    const cx = (a.sx + a.ex) / 2 - (dz / d) * bend, cz = (a.sz + a.ez) / 2 + (dx / d) * bend;
    const length = (Math.hypot(cx - a.sx, cz - a.sz) + Math.hypot(a.ex - cx, a.ez - cz) + d) / 2;
    ants.push({
      ...a, cx, cz, length, arrive: a.t0 + length / a.speed, seed: r() * 1000, death: Infinity, impactX: 0, impactZ: 0,
      angle: r() * Math.PI * 2, top: 0.08 + Math.pow(r(), 0.8) * 1.45, climb: 0.14 + r() * 0.2,
    });
    return ants[ants.length - 1];
  };
  // The first ant of the film, out foraging on its own. The camera finds it.
  add({ t0: -2, speed: 0.05, sx: 0.35, sz: 7.0, ex: 0.1, ez: 5.6, host: -1, size: 1.15 }, 0.05).seed = 4.2;
  // A few more scouts near it.
  for (let i = 0; i < Math.min(5, count - 1); i++) {
    add({ t0: -1 + r() * 3, speed: 0.05 + r() * 0.05, sx: -0.8 + r() * 0.5, sz: 6.4 + r(), ex: -1.4 + r() * 0.8, ez: 4.4 + r(), host: -1, size: 1 }, gauss() * 0.2);
  }
  const rest = count - ants.length;
  for (let i = 0; i < rest; i++) {
    let pick = r(), nest = NESTS[0];
    for (const n of NESTS) {
      if (pick < n.share) { nest = n; break; }
      pick -= n.share;
    }
    // They pour out of the entrance: a trickle, then a flood.
    const t0 = EMERGE + 6 * Math.pow(i / rest, 0.75) + r() * 0.3;
    const sx = nest.x + gauss() * 0.07, sz = nest.z + gauss() * 0.07;
    const size = 0.78 + r() * 0.42;
    let speed = 0.55 + r() * 0.45;
    if (r() < 0.56) {
      let host = 0, bestD = Infinity;
      for (let k = 0; k < 5; k++) {
        const c = Math.floor(r() * soldiers.length);
        const d = Math.hypot(soldiers[c].x - sx, soldiers[c].z - sz);
        if (d < bestD) { bestD = d; host = c; }
      }
      let ex = soldiers[host].x + (r() - 0.5) * 0.25, ez = soldiers[host].z + (r() - 0.5) * 0.25;
      // The first climbers reach the line just after the volley.
      const due = 15 + 5 * Math.pow(r(), 1.2) + soldiers[host].rank * 0.2;
      speed = Math.min(1.1, Math.max(0.3, Math.hypot(ex - sx, ez - sz) / Math.max(0.5, due - t0)));
      // Aim at where the soldier will be when the ant gets there.
      const there = soldierAt(soldiers[host], Math.min(25, t0 + Math.hypot(ex - sx, ez - sz) / speed));
      ex += there.x - soldiers[host].x;
      ez += there.z - soldiers[host].z;
      add({ t0, speed, sx, sz, ex, ez, host, size }, gauss() * 0.6);
    } else {
      let ex: number, ez: number;
      do {
        ex = gauss() * 5;
        ez = 0.3 + gauss() * 6.5;
      } while (Math.hypot(ex - REFUGE[0], ez - REFUGE[1]) < 1.1);
      add({ t0, speed, sx, sz, ex, ez, host: -1, size }, gauss() * 0.9);
    }
  }
  return ants;
}

const bez = (a: number, c: number, b: number, u: number) => (1 - u) * (1 - u) * a + 2 * u * (1 - u) * c + u * u * b;

/** Where the ant walks on the ground `t` seconds into the video. */
export function trailPoint(a: Ant, t: number, shots: Shot[] | null, out: [number, number]) {
  const s = Math.max(0, (t - a.t0) * a.speed);
  const u = clamp01(s / a.length);
  let x = bez(a.sx, a.cx, a.ex, u), z = bez(a.sz, a.cz, a.ez, u);
  // Meandering with small changes of direction, fading out on approach to a soldier.
  // No sideways play right at the entrance, so ants really come out of the hole.
  const free = (a.host >= 0 ? 1 - u * u : 1) * Math.min(1, s / 0.5);
  x += (Math.sin(s * 7 + a.seed) * 0.045 + Math.sin(s * 2.3 + a.seed * 3) * 0.09) * free;
  z += (Math.cos(s * 6.1 + a.seed * 2) * 0.045 + Math.sin(s * 1.9 + a.seed * 5) * 0.09) * free;
  if (s > a.length && a.host < 0) {
    // Arrived workers keep exploring in loops of their own.
    const w = t - a.arrive, k = Math.min(1, w), r = 0.05 + (a.seed % 1) * 0.16;
    const dir = a.seed % 2 < 1 ? 1 : -1, om = (a.speed * 0.7) / r;
    x += (Math.cos(a.seed + dir * om * w) - Math.cos(a.seed)) * r * k;
    z += (Math.sin(a.seed + dir * om * w) - Math.sin(a.seed)) * r * k;
  }
  if (shots) {
    // Workers near a ball strike scatter outwards and drift back.
    for (const h of shots) {
      const age = t - h.t;
      if (age < 0) break;
      if (age > 1.6) continue;
      const dx = x - h.x, dz = z - h.z, d2 = dx * dx + dz * dz;
      if (d2 > 0.36) continue;
      const d = Math.sqrt(d2) || 0.01;
      const push = 0.28 * (1 - d / 0.6) * Math.sin(Math.PI * clamp01(age / 1.6)) ;
      x += (dx / d) * push;
      z += (dz / d) * push;
    }
  }
  out[0] = x;
  out[1] = z;
}

/** Marks the workers hit by each ball as dead. */
export function applyDeaths(ants: Ant[], shots: Shot[]) {
  const p: [number, number] = [0, 0];
  for (const h of shots) {
    let n = 0;
    for (const a of ants) {
      if (n >= 9) break;
      if (a.death < h.t || a.t0 > h.t || (a.host >= 0 && a.arrive < h.t)) continue;
      trailPoint(a, h.t, null, p);
      if (Math.hypot(p[0] - h.x, p[1] - h.z) > 0.22) continue;
      a.death = h.t;
      a.impactX = h.x;
      a.impactZ = h.z;
      n++;
    }
  }
}

/** Height of the body parts, in metres, used for climbing. */
export const PARTS = { knee: 0.34, hip: 0.59, shoulder: 1.03, neck: 1.05, top: 1.77 };

export interface Surface {
  /** World matrices of one soldier's parts. */
  legL: Matrix4; legR: Matrix4; shinL: Matrix4; shinR: Matrix4; torso: Matrix4;
}

const nrm = new Vector3(), pt = new Vector3(), ahead = new Vector3();

/** Point and normal on the surface of a soldier for a climbing height `h`. */
function onBody(a: Ant, h: number, around: number, s: Surface, point: Vector3, normal: Vector3) {
  const left = a.seed % 1 < 0.5;
  let m: Matrix4, rx: number, rz: number, cx = 0;
  if (h < PARTS.hip) {
    m = h < PARTS.knee ? (left ? s.shinL : s.shinR) : (left ? s.legL : s.legR);
    cx = left ? 0.085 : -0.085;
    rx = 0.08; rz = 0.085;
  } else {
    m = s.torso;
    if (h < PARTS.neck) { rx = 0.21; rz = 0.125; }
    else if (h < 1.28) { rx = 0.14; rz = 0.125; }
    else { rx = 0.125; rz = 0.14; }
  }
  const c = Math.cos(around), n = Math.sin(around);
  // Slightly squared cross section, like the boxy model.
  const k = 1 / Math.pow(Math.abs(c) ** 4 + Math.abs(n) ** 4, 0.25);
  point.set(cx + c * rx * k, h, n * rz * k).applyMatrix4(m);
  normal.set(c * c * c, 0, n * n * n).transformDirection(m);
}

export function antAt(a: Ant, t: number, shots: Shot[], surfaces: Surface[], stride: number, out: AntState): boolean {
  if (t < a.t0) return false;
  const p: [number, number] = [0, 0], q: [number, number] = [0, 0];
  const stepRate = (v: number) => Math.min(v / (stride * a.size), 8.5);
  if (t >= a.death) {
    const age = t - a.death;
    trailPoint(a, a.death, shots, p);
    trailPoint(a, a.death + 0.04, shots, q);
    const flip = clamp01(age / 0.35);
    let dx = p[0] - a.impactX, dz = p[1] - a.impactZ;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    const hop = Math.sin(Math.PI * flip) * 0.07;
    const x = p[0] + dx * 0.09 * flip, z = p[1] + dz * 0.09 * flip;
    // The clip has no death pose: the worker is thrown, rolls on its back and curls.
    out.position.set(x, ground(x, z) + hop + 0.012 * flip, z);
    out.forward.set(q[0] - p[0], 0, q[1] - p[1]).normalize();
    nrm.set(0, 1, 0).applyAxisAngle(out.forward, Math.PI * flip);
    out.up.copy(nrm);
    out.clip = DEAD;
    out.phase = clamp01(age / 0.9);
    return true;
  }
  const surface = a.host >= 0 ? surfaces[a.host] : undefined;
  if (surface && t >= a.arrive) {
    const w = t - a.arrive;
    const reach = a.top / a.climb;
    const still = w > reach;
    const h = still ? a.top + Math.sin((w - reach) * 1.7 + a.seed) * 0.012 : Math.max(0.012, w * a.climb);
    const around = a.angle + Math.sin(h * 9 + a.seed) * 0.55 + (still ? Math.sin((w - reach) * 0.8 + a.seed) * 0.12 : 0);
    onBody(a, h, around, surface, pt, out.up);
    onBody(a, h + 0.02, a.angle + Math.sin((h + 0.02) * 9 + a.seed) * 0.55, surface, ahead, nrm);
    out.position.copy(pt).addScaledVector(out.up, 0.002);
    out.forward.copy(ahead).sub(pt);
    if (out.forward.lengthSq() < 1e-8) out.forward.set(0, 0, 1);
    out.forward.normalize();
    const floor = ground(out.position.x, out.position.z) + 0.004;
    if (out.position.y < floor) { out.position.y = floor; out.up.set(0, 1, 0); }
    const biting = still && a.seed % 7 < 4;
    out.clip = biting ? ATTACK : WALK;
    out.phase = biting ? (w * 0.8 + a.seed) % 1 : still ? (a.seed % 1) + w * 0.6 : (h / (stride * a.size)) % 1;
    return true;
  }
  trailPoint(a, t, shots, p);
  trailPoint(a, t + 0.05, shots, q);
  const y = ground(p[0], p[1]);
  out.position.set(p[0], y, p[1]);
  out.forward.set(q[0] - p[0], ground(q[0], q[1]) - y, q[1] - p[1]);
  const moving = out.forward.length();
  if (moving < 1e-5) out.forward.set(Math.sin(a.seed), 0, Math.cos(a.seed));
  out.forward.normalize();
  // Tilt with the slope.
  out.up.set(y - ground(p[0] + 0.03, p[1]), 0.03, y - ground(p[0], p[1] + 0.03)).normalize();
  out.clip = WALK;
  const s = (t - a.t0) * a.speed;
  out.phase = (a.seed + (a.speed < 0.2 ? s / (stride * a.size) : (t - a.t0) * stepRate(a.speed))) % 1;
  return true;
}
