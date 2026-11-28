import type { Vec3, WaterSettings } from '../core/types';

/** Water model without any three.js: drops fall, land on a stone (height map) and flow downhill, drip off its edge into tubes. */
export interface Drop {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  age: number; prevY: number; splash: boolean;
  /** Sliding along the stone instead of falling. */
  surf: boolean;
  /** Seconds spent without moving (water pooling in a dip). */
  rest: number;
  dead?: boolean;
}
export interface Ring { x: number; y: number; z: number; age: number }
export type SourceAt = (t: number) => Vec3 | null;

/** Top surface of the stone, sampled on a grid. `h` holds the highest point per cell, EMPTY where nothing is there. */
export interface HeightField { id: number; x0: number; z0: number; cell: number; n: number; h: Float32Array }
export const EMPTY = -1e9;

const STEP = 1 / 120;
export const MAX_DROPS = 600;
export const MAX_RINGS = 24;
export const RING_LIFE = 1.2;
let fieldId = 1;

/** Rasterises world-space triangles (xyz triples plus optional indices) into a height map. */
export function buildHeightField(pos: ArrayLike<number>, index: ArrayLike<number> | null, n = 56): HeightField | null {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) {
    x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]);
    z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]);
  }
  if (!(x1 > x0) || !(z1 > z0)) return null;
  const cell = Math.max(x1 - x0, z1 - z0) / (n - 2);
  x0 -= cell; z0 -= cell;
  const h = new Float32Array(n * n).fill(EMPTY);
  const at = (i: number) => (index ? index[i] : i) * 3;
  const count = index ? index.length : pos.length / 3;
  const stamp = (cx: number, cz: number, y: number) => {
    if (cx >= 0 && cz >= 0 && cx < n && cz < n && y > h[cz * n + cx]) h[cz * n + cx] = y;
  };
  for (let t = 0; t + 2 < count; t += 3) {
    const a = at(t), b = at(t + 1), c = at(t + 2);
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    stamp(Math.floor((ax - x0) / cell), Math.floor((az - z0) / cell), ay);
    stamp(Math.floor((bx - x0) / cell), Math.floor((bz - z0) / cell), by);
    stamp(Math.floor((cx - x0) / cell), Math.floor((cz - z0) / cell), cy);
    const minX = Math.max(0, Math.floor((Math.min(ax, bx, cx) - x0) / cell)), maxX = Math.min(n - 1, Math.floor((Math.max(ax, bx, cx) - x0) / cell));
    const minZ = Math.max(0, Math.floor((Math.min(az, bz, cz) - z0) / cell)), maxZ = Math.min(n - 1, Math.floor((Math.max(az, bz, cz) - z0) / cell));
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(den) < 1e-12) continue;
    for (let j = minZ; j <= maxZ; j++) {
      for (let i = minX; i <= maxX; i++) {
        const px = x0 + (i + 0.5) * cell, pz = z0 + (j + 0.5) * cell;
        const u = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / den;
        const v = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / den;
        const w = 1 - u - v;
        if (u < -0.02 || v < -0.02 || w < -0.02) continue;
        const y = u * ay + v * by + w * cy;
        if (y > h[j * n + i]) h[j * n + i] = y;
      }
    }
  }
  return { id: fieldId++, x0, z0, cell, n, h };
}

/** Height of the stone under (x, z), or EMPTY when there is none. */
export function heightAt(f: HeightField, x: number, z: number): number {
  const i = Math.floor((x - f.x0) / f.cell), j = Math.floor((z - f.z0) / f.cell);
  return i < 0 || j < 0 || i >= f.n || j >= f.n ? EMPTY : f.h[j * f.n + i];
}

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

const DIRS = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);
const SPANS = [1, 2, 4, 8];

const signature = (w: WaterSettings, f: HeightField | null) =>
  [w.seed, w.rate, w.gravity, w.floor, w.dropRise, f?.id ?? 0, ...w.containers.map((c) => `${c.id}:${c.position}:${c.radius}:${c.height}`)].join('|');

export class WaterSim {
  drops: Drop[] = [];
  rings: Ring[] = [];
  levels = new Map<string, number>();
  time = 0;
  private acc = 0;
  private random = rng(1);
  private sig = '';

  /** Moves the simulation to `target` seconds. Going back in time (or changing the setup) restarts it. */
  advance(target: number, w: WaterSettings, source: SourceAt, field: HeightField | null = null) {
    if (target < this.time - 1e-6 || signature(w, field) !== this.sig) this.reset(w, field);
    while (this.time + STEP <= target + 1e-9) this.step(STEP, w, source, field);
  }

  private reset(w: WaterSettings, field: HeightField | null) {
    this.sig = signature(w, field);
    this.time = 0;
    this.acc = 0;
    this.drops = [];
    this.rings = [];
    this.random = rng(w.seed);
    this.levels = new Map(w.containers.map((c) => [c.id, c.level]));
  }

  private spawn(d: Pick<Drop, 'x' | 'y' | 'z' | 'vx' | 'vy' | 'vz' | 'splash'> & Partial<Drop>) {
    if (this.drops.length < MAX_DROPS) this.drops.push({ age: 0, prevY: d.y, surf: false, rest: 0, ...d });
  }

  /** Slides one drop downhill on the stone. Returns false when it ran off an edge (it then falls as a normal drop). */
  private slide(d: Drop, dt: number, w: WaterSettings, f: HeightField) {
    const h0 = heightAt(f, d.x, d.z);
    if (h0 === EMPTY) { d.surf = false; return; }
    d.y = h0 + 0.012;
    let best = 0, bx = 0, bz = 0;
    for (const [dx, dz] of DIRS) {
      for (const span of SPANS) {
        const dist = span * f.cell;
        const hn = heightAt(f, d.x + dx * dist, d.z + dz * dist);
        const drop = hn === EMPTY ? 0.4 : h0 - hn;
        const score = drop / dist;
        if (score > best) { best = score; bx = dx; bz = dz; }
      }
    }
    if (best < 0.03) {
      // A dip or a flat top: the water pools here and soaks away after a short while.
      d.vx *= 0.9; d.vz *= 0.9;
      d.rest += dt;
      if (d.rest > 1.8) d.dead = true;
    } else {
      d.rest = 0;
      const accel = w.gravity * Math.min(1, 0.25 + best);
      d.vx = (d.vx + bx * accel * dt) * (1 - 2.5 * dt);
      d.vz = (d.vz + bz * accel * dt) * (1 - 2.5 * dt);
    }
    const speed = Math.hypot(d.vx, d.vz);
    if (speed > 0.9) { d.vx *= 0.9 / speed; d.vz *= 0.9 / speed; }
    const nx = d.x + d.vx * dt, nz = d.z + d.vz * dt;
    const hn = heightAt(f, nx, nz);
    d.x = nx;
    d.z = nz;
    if (hn === EMPTY || h0 - hn > 0.08) {
      // Over the edge: leave the surface with the sliding speed and fall.
      d.surf = false;
      d.vy = -0.05;
      d.y = Math.max(hn === EMPTY ? h0 : hn, h0 - 0.02);
    }
  }

  private step(dt: number, w: WaterSettings, source: SourceAt, field: HeightField | null) {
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
      d.age += dt;
      if (d.age > 14) { d.dead = true; continue; }
      if (d.surf && field) { this.slide(d, dt, w, field); if (d.surf || d.dead) continue; }
      d.prevY = d.y;
      d.vy -= w.gravity * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.z += d.vz * dt;
      if (field && d.vy < 0 && !d.splash) {
        const top = heightAt(field, d.x, d.z);
        if (top !== EMPTY && d.y <= top + 0.012 && d.prevY >= top - 0.05) {
          // Landed on the stone: it now runs along the surface.
          d.surf = true; d.y = top + 0.012; d.vx *= 0.3; d.vz *= 0.3; d.vy = 0;
          continue;
        }
      }
      for (const c of w.containers) {
        if (Math.hypot(d.x - c.position[0], d.z - c.position[2]) > c.radius * 0.92) continue;
        const surface = c.position[1] + (this.levels.get(c.id) ?? 0);
        if (!(d.prevY > surface && d.y <= surface)) continue;
        d.dead = true;
        if (d.splash) break;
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
