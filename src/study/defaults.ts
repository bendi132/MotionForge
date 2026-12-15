/** The 16-second study scene: camera path, night look and the document. */
import { createDoc } from '../core/defaults';
import type { CameraKey, ProjectDoc, Vec3 } from '../core/types';
import { environmentFor, lightingFor } from '../scene/presets';
import { DURATION } from './pose';

const key = (time: number, position: Vec3, target: Vec3, fov: number): CameraKey =>
  ({ id: `cam${time}`, time, position, target, fov, ease: 'bezier', bezier: [0.3, 0.08, 0.7, 0.92] });

export const studyCamera = (): CameraKey[] => [
  key(0, [2.9, 1.7, 3.1], [-0.15, 1.0, 0], 42),
  key(4, [1.9, 1.45, 2.2], [-0.12, 0.98, 0.05], 40),
  // Over the desk to the page and the quill.
  key(5.5, [0.35, 1.15, 1.0], [-0.14, 0.82, 0.2], 36),
  // To the maps he stares at.
  key(7, [1.9, 1.5, 2.0], [-1.1, 1.25, -0.1], 50),
  key(9.4, [1.5, 1.4, 1.7], [-1.3, 1.3, -0.1], 46),
  // Face and bowed head.
  key(11, [0.6, 1.15, 1.35], [0, 1.0, -0.4], 32),
  key(13, [-0.4, 1.0, 1.1], [-0.05, 0.9, 0.1], 36),
  key(16, [2.6, 1.8, 3.4], [-0.1, 1.0, 0], 44),
];

export function studyDoc(assets: { general: string; candle: string }): ProjectDoc {
  const doc = createDoc();
  return {
    ...doc,
    study: { generalAsset: assets.general, candleAsset: assets.candle, seed: 5 },
    animation: { ...doc.animation, duration: DURATION, loop: false, cameraKeys: studyCamera() },
    camera: { ...doc.camera, mode: 'keyframes' },
    environment: { ...environmentFor('midnight'), fog: 0, particles: 0 },
    lighting: {
      ...lightingFor('moonlight'),
      sunColor: '#8fb0ff', sunIntensity: 1.1, sunAzimuth: 200, sunElevation: 28, ambient: 0.12, envIntensity: 0.06,
      rim: 0, point: 0, spot: 0, exposure: 1.0, shadows: true, shadowSoftness: 3,
    },
    effects: { ao: false, dof: true, aperture: 0.25, bloom: 0.12, vignette: 0 },
    texts: [],
    render: { resolution: '1080p', fps: 30, quality: 'good', duration: DURATION, filename: 'napoleon-iroasztal' },
  };
}
