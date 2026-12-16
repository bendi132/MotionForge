/** The 15-second macro close-up: camera path, sunlight and the document. */
import { createDoc } from '../core/defaults';
import type { CameraKey, ProjectDoc, Vec3 } from '../core/types';
import { environmentFor, lightingFor } from '../scene/presets';
import { DURATION, position, ramp, SPOT } from './timeline';

type Shot = [time: number, aim: Vec3, offset: Vec3, fov: number];

/**
 * The camera is designed as a few shots (what it looks at and where it stands relative to that), then smoothed
 * into a continuous path and baked into closely spaced keys. While the ant walks the view is tied to the ant,
 * so the camera keeps pace with it instead of stopping and starting at every key.
 */
const SHOTS: Shot[] = [
  [0, [0, 0, 0.1], [-1.2, 1.8, 0.6], 32],
  [2.6, [0.1, 0.1, 0.1], [-1.2, 1.7, 0.6], 30],
  [4.4, [0.1, 0.1, 0.15], [-1.2, 1.55, 0.5], 28],
  [5.6, [0.3, 0.25, 0.18], [-1.0, 1.3, 0.25], 27],
  [6.8, [0.36, 0.3, 0.2], [-0.78, 1.04, 0.1], 26],
  [8.2, [-0.1, -0.02, 0.17], [-0.8, 1.04, 0.15], 25],
  [9.4, [-0.35, -0.17, 0.15], [-0.78, 1.04, 0.15], 24],
  [10.8, [-0.35, -0.17, 0.1], [-0.6, 0.62, 0.5], 26],
  [12.6, [-0.35, -0.17, 0.05], [-0.5, -1.2, 0.8], 28],
  [15, [-0.35, -0.17, 0.05], [-0.25, -1.45, 0.75], 30],
];

/** Cubic Hermite through the shots with finite-difference tangents: continuous speed, no overshoot to speak of. */
function curve(get: (s: Shot) => number[]) {
  const n = SHOTS.length;
  return (t: number): number[] => {
    let i = 0;
    while (i < n - 2 && t > SHOTS[i + 1][0]) i++;
    const [t0, t1] = [SHOTS[i][0], SHOTS[i + 1][0]];
    const u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0))), h = t1 - t0;
    const p0 = get(SHOTS[i]), p1 = get(SHOTS[i + 1]);
    const a = SHOTS[Math.max(0, i - 1)], b = SHOTS[Math.min(n - 1, i + 2)];
    const m0 = get(SHOTS[i + 1]).map((v, k) => (v - get(a)[k]) / (t1 - a[0])), m1 = get(b).map((v, k) => (v - get(SHOTS[i])[k]) / (b[0] - t0));
    const u2 = u * u, u3 = u2 * u;
    return p0.map((v, k) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * h * m0[k] + (-2 * u3 + 3 * u2) * p1[k] + (u3 - u2) * h * m1[k]);
  };
}

export const stingCamera = (): CameraKey[] => {
  const aim = curve((s) => s[1]), off = curve((s) => s[2]), fov = curve((s) => [s[3]]);
  const keys: CameraKey[] = [];
  const STEP = 0.2;
  for (let t = 0; t <= DURATION + 1e-6; t += STEP) {
    const follow = 1 - ramp(11, 12, t);
    const ant = position(t);
    const anchor = [SPOT.x + (ant.x - SPOT.x) * follow, SPOT.y + (ant.y - SPOT.y) * follow, SPOT.z];
    const a = aim(t), o = off(t);
    const target = anchor.map((v, k) => v + a[k]) as Vec3;
    keys.push({
      id: `cam${keys.length}`, time: +t.toFixed(3), position: target.map((v, k) => v + o[k]) as Vec3,
      target, fov: fov(t)[0], ease: 'smooth',
    });
  }
  return keys;
};

export function stingDoc(assets: { ant: string; soldier: string }): ProjectDoc {
  const doc = createDoc();
  return {
    ...doc,
    sting: { antAsset: assets.ant, soldierAsset: assets.soldier, seed: 11 },
    animation: { ...doc.animation, duration: DURATION, loop: false, cameraKeys: stingCamera() },
    camera: { ...doc.camera, mode: 'keyframes' },
    environment: { ...environmentFor('forest'), skyTop: '#6f98cf', skyBottom: '#d3e2ee', groundColor: '#5c6b3a', fog: 0, particles: 0 },
    lighting: { ...lightingFor('macro'), sunIntensity: 3.2, sunAzimuth: -35, sunElevation: 45, ambient: 0.35, envIntensity: 0.5, shadows: true },
    effects: { ao: false, dof: true, aperture: 0.35, bloom: 0.05, vignette: 0 },
    texts: [],
    render: { resolution: '1080p', fps: 30, quality: 'good', duration: DURATION, filename: 'tuzhangya-csipes' },
  };
}
