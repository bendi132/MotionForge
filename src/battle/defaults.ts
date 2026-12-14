/** The 25-second portrait film: one continuous camera, titles and scene settings. */
import { createDoc } from '../core/defaults';
import type { CameraKey, ProjectDoc, TextItem, Vec3 } from '../core/types';
import { environmentFor, lightingFor } from '../scene/presets';
import { makeAnts, trailPoint } from './ants';
import { makeSoldiers } from './soldiers';
import { ground, NESTS } from './terrain';

const key = (time: number, position: Vec3, target: Vec3, fov: number): CameraKey =>
  // An eased curve that never overshoots (a spline would dive under the soil after the high map view).
  ({ id: `cam${time}`, time, position, target, fov, ease: 'bezier', bezier: [0.3, 0.08, 0.7, 0.92] });

export function battleCamera(seed: number): CameraKey[] {
  // Follow the lone forager of the opening.
  const hero = makeAnts(1, seed, makeSoldiers(100, seed))[0];
  const forager = (time: number): Vec3 => {
    const p: [number, number] = [0, 0];
    trailPoint(hero, time, null, p);
    return [p[0], ground(p[0], p[1]) + 0.012, p[1]];
  };
  const near = (time: number, x: number, y: number, z: number, fov: number) => {
    const [hx, hy, hz] = forager(time);
    return key(time, [hx + x, hy + y, hz + z], [hx, hy, hz], fov);
  };
  const nest = NESTS[1];
  return [
    // Push in on one ordinary ant.
    near(0, 0.3, 0.17, 0.34, 40),
    near(1.1, 0.12, 0.07, 0.1, 40),
    near(2, 0.085, 0.05, 0.075, 40),
    // From the ant to the soldiers.
    key(3.2, [0.5, 0.8, 9.4], [0.7, 1.15, 5.8], 42),
    key(4.4, [-3, 2.6, 9.8], [-0.3, 0.8, 2.6], 44),
    // Smoothly up into a map view.
    key(6, [0, 25, 2.6], [0, 0, 1], 46),
    key(8.8, [0, 26, 2.4], [0, 0, 1], 46),
    // Down to one nest as it opens.
    key(9.45, [nest.x + 0.9, 6.5, nest.z + 3.2], [nest.x, 0.1, nest.z], 44),
    key(10.1, [nest.x + 0.55, 0.85, nest.z + 1.1], [nest.x, 0.14, nest.z - 0.05], 42),
    key(11, [nest.x + 0.75, 0.75, nest.z + 0.85], [nest.x - 0.1, 0.1, nest.z - 0.2], 44),
    // Pull back with the columns, then face the general.
    key(12.1, [5.8, 3.6, 10.2], [0.8, 0.3, 5], 48),
    key(13.2, [2.7, 1.7, 10], [0.6, 1.25, 5.6], 42),
    key(14.3, [2.5, 1.65, 9.8], [0.6, 1.25, 5.6], 42),
    // The volley, seen along the front line.
    key(15.1, [-4.9, 1.35, 6.4], [-1.3, 0.7, 3.4], 46),
    // Boots and gaiters as the workers climb.
    key(16.4, [-1.7, 0.42, 5.1], [-1.75, 0.34, 3.5], 42),
    key(17.3, [-2.3, 0.85, 5.2], [-1.6, 0.6, 3.2], 44),
    // The formation breaks.
    key(18.5, [4.8, 3.2, 9.4], [0.3, 0.6, 2.2], 50),
    // Napoleon runs.
    key(20.3, [8.6, 2.6, 7], [3.2, 0.7, 3.4], 46),
    // Over the field.
    key(22.3, [1.5, 13, 6], [0.6, 0, 1.6], 46),
    key(25, [0.3, 24, 2.4], [0.2, 0, 0.6], 46),
  ];
}

const title = (id: string, text: string, size: number, y: TextItem['y'], oy: number, start: number, duration: number, color: string): TextItem =>
  ({ id, text, font: 'Georgia', size, color, bold: true, x: 'center', y, ox: 0, oy, start, duration, fade: 0.4 });

export function battleDoc(assets: { ant: string; soldier: string; general: string }): ProjectDoc {
  const doc = createDoc();
  const seed = 7;
  return {
    ...doc,
    battle: { antAsset: assets.ant, soldierAsset: assets.soldier, generalAsset: assets.general, ants: 10000, soldiers: 100, antLength: 0.032, seed },
    animation: { ...doc.animation, duration: 25, loop: false, cameraKeys: battleCamera(seed) },
    camera: { ...doc.camera, mode: 'keyframes' },
    environment: { ...environmentFor('forest'), skyTop: '#5d7fa6', skyBottom: '#d9c6a2', groundColor: '#6a5134', fog: 0.01, particles: 0 },
    lighting: { ...lightingFor('daylight'), sunColor: '#ffe2b8', sunIntensity: 3.4, sunAzimuth: 55, sunElevation: 38, ambient: 0.95, envIntensity: 0.45, rim: 1.1, exposure: 0.9, shadows: true, shadowSoftness: 2 },
    effects: { ao: false, dof: true, aperture: 0.35, bloom: 0.08 },
    texts: [
      title('m1', '100 KATONA + NAPÓLEON', 3, 'top', -3, 6.3, 2.7, '#ffd23c'),
      title('m2', '5 KOLÓNIA · ÖSSZESEN', 2.8, 'bottom', 13, 7.6, 1.5, '#ffffff'),
      title('m3', '10 000 DOLGOZÓHANGYA', 3.3, 'bottom', 8, 7.8, 1.3, '#ffd23c'),
      title('t1', '10 000 HANGYA VS. 100 KATONA', 2.7, 'top', -8, 22.4, 2.6, '#fff6e0'),
      title('t2', 'A HANGYÁK GYŐZTEK!', 3.7, 'top', -13, 23.1, 1.9, '#ffd45a'),
    ],
    render: { resolution: '1080p', portrait: true, fps: 30, quality: 'good', duration: 25, filename: '10000-hangya-vs-100-katona' },
  };
}
