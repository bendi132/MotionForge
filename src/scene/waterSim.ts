import type { Vec3, WaterSettings } from '../core/types';

/** Pure water model (no three.js): drops fall under gravity, land in tubes, raise the liquid and splash. */
export interface Drop { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; prevY: number; splash: boolean; dead?: boolean }
export interface Ring { x: number; y: number; z: number; age: number }
export type SourceAt = (t: number) => Vec3 | null;

const STEP = 1 / 120;
export const MAX_DROPS = 320;
export const MAX_RINGS = 24;
export const RING_LIFE = 1.2;

/** Small seeded random generator, so the same settings always give the same water. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const signature = (w: WaterSettings) =>
  [w.seed, w.rate, w.gravity, w.floor, w.dropRise, ...w.containers.map((c) => `${c.id}:${c.position}:${c.radius}:${c.height}`)].join('|');

export class WaterSim {
  drops: Drop[] = [];
  rings: Ring[] = [];
  levels = new Map<string, number>();
  time = 0;
  private acc = 0;
  private random = rng(1);
  private sig = '';

  /** Moves the simulation to `target` seconds. Going back in time (or changing the setup) restarts it. */
  advance(target: number, w: WaterSettings, source: SourceAt) {
    if (target < this.time - 1e-6 || signature(w) !== this.sig) this.reset(w);
    while (this.time + STEP <= target + 1e-9) this.step(STEP, w, source);
  }

  private reset(w: WaterSettings) {
    this.sig = signature(w);
    this.time = 0;
    this.acc = 0;
    this.drops = [];
    this.rings = [];
    this.random = rng(w.seed);
    this.levels = new Map(w.containers.map((c) => [c.id, c.level]));
  }

  private spawn(d: Omit<Drop, 'age' | 'prevY' | 'dead'>) {
    if (this.drops.length < MAX_DROPS) this.drops.push({ ...d, age: 0, prevY: d.y });
  }

  private step(dt: number, w: WaterSettings, source: SourceAt) {
    const src = source(this.time);
    if (src) {
      this.acc += w.rate * dt;
      while (this.acc >= 1) {
        this.acc -= 1;
        const r = this.random;
        this.spawn({ x: src[0] + (r() - 0.5) * 0.03, y: src[1], z: src[2] + (r() - 0.5) * 0.03, vx: (r() - 0.5) * 0.05, vy: -0.05, vz: (r() - 0.5) * 0.05, splash: false });
      }
    }

    for (const d of this.drops) {
      if (d.dead) continue;
      d.prevY = d.y;
      d.vy -= w.gravity * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      d.age += dt;
      if (d.age > 8) { d.dead = true; continue; }
      for (const c of w.containers) {
        if (Math.hypot(d.x - c.position[0], d.z - c.position[2]) > c.radius * 0.92) continue;
        const surface = c.position[1] + (this.levels.get(c.id) ?? 0);
        if (!(d.prevY > surface && d.y <= surface)) continue;
        d.dead = true;
        if (d.splash) break; // splash drops only fall back in, they do not raise the level again
        this.levels.set(c.id, Math.min(c.height, (this.levels.get(c.id) ?? 0) + w.dropRise));
        if (this.rings.length < MAX_RINGS) this.rings.push({ x: d.x, y: surface, z: d.z, age: 0 });
        const r = this.random;
        for (let k = 0; k < 2; k++) {
          this.spawn({ x: d.x, y: surface + 0.01, z: d.z, vx: (r() - 0.5) * 0.3, vy: 0.3 + r() * 0.3, vz: (r() - 0.5) * 0.3, splash: true });
        }
        break;
      }
      if (!d.dead && d.y <= w.floor) d.dead = true;
    }

    this.drops = this.drops.filter((d) => !d.dead);
    for (const ring of this.rings) ring.age += dt;
    this.rings = this.rings.filter((r) => r.age < RING_LIFE);
    this.time += dt;
  }
}
