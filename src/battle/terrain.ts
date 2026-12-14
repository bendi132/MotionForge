import { fbm } from '../scene/noise';

export interface Nest { x: number; z: number; share: number }

/** The ant colonies around the army; `share` is each one's part of all workers. */
export const NESTS: Nest[] = [
  { x: -3.8, z: 7.7, share: 0.26 },
  { x: 3.6, z: 7.6, share: 0.21 },
  { x: -1.4, z: 9.0, share: 0.15 },
  { x: -4.4, z: -6.8, share: 0.18 },
  { x: 4.3, z: -6.5, share: 0.2 },
];

export function soil(x: number, z: number): number {
  const d = Math.hypot(x, z - 1);
  const far = Math.min(1, Math.max(0, (d - 11) / 10));
  return (fbm(x * 0.9 + 3, z * 0.9 + 7, 11) - 0.5) * 0.09 + (fbm(x * 4, z * 4, 12) - 0.5) * 0.015
    + (fbm(x * 0.12, z * 0.12, 5) - 0.45) * 3 * far * far;
}

/** Height of the excavated soil of a nest at `r` metres from its entrance. */
export function mound(r: number): number {
  if (r > 0.75) return 0;
  return 0.17 * Math.exp(-(((r - 0.19) / 0.19) ** 2)) * Math.min(1, (0.75 - r) * 4);
}

/** Battlefield height in metres: gentle bumps, the nest mounds, low hills far away. */
export function ground(x: number, z: number): number {
  let h = soil(x, z);
  for (const n of NESTS) {
    const dx = x - n.x, dz = z - n.z;
    if (Math.abs(dx) < 0.75 && Math.abs(dz) < 0.75) h += mound(Math.hypot(dx, dz));
  }
  return h;
}
