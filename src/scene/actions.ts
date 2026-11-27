import type { CameraKey, CameraMode } from '../core/types';
import { insertKey } from '../animation/interpolate';
import { snapTime, uid } from '../core/util';
import { engine } from '../engine/Engine';
import { state } from '../state/store';
import { ENVIRONMENTS, environmentFor, lightingFor } from './presets';
import { trackingShot } from './camera';

/** Switches the whole look: ground, sky, lights and effects. */
export function applyEnvironment(id: string) {
  const preset = ENVIRONMENTS[id];
  if (!preset) return;
  state().edit((doc) => ({
    environment: { ...environmentFor(id), seed: doc.environment.seed, scale: doc.environment.scale },
    lighting: lightingFor(preset.lighting),
    effects: { ...preset.effects },
    ...(preset.camera ? { camera: { ...doc.camera, ...preset.camera, mode: 'free' as const } } : {}),
  }));
}

export function setCameraMode(mode: CameraMode) {
  const { doc, edit } = state();
  if (!engine) return;
  const view = engine.currentView();
  // Start from what is on screen so the picture does not jump.
  edit(() => ({ camera: { ...doc.camera, ...view, fov: doc.camera.fov, mode } }));
}

export function addCameraKey() {
  const { doc, ui, edit, setUI, notify } = state();
  if (!engine) return;
  const view = engine.currentView();
  const time = snapTime(ui.time);
  const key: CameraKey = { id: uid('cam'), time, ease: 'smooth', ...view, fov: doc.camera.fov };
  edit(() => ({
    animation: { ...doc.animation, cameraKeys: insertKey(doc.animation.cameraKeys, key) },
    camera: { ...doc.camera, mode: 'keyframes' },
  }));
  setUI({ selectedKey: { track: 'camera', time } });
  notify(`Camera keyframe added at ${time.toFixed(2)} s.`);
}

/** Frames the model from a pleasing angle and follows it. */
export function autoCamera() {
  if (!engine) return;
  engine.setView('threeQuarter');
  state().edit((doc) => ({ camera: { ...doc.camera, mode: 'track' } }));
  state().notify('Auto camera: the view now follows the model. Drag to adjust the angle.');
}

export function cinematicShot() {
  if (!engine) return;
  const keys = trackingShot(state().doc, engine.bounds);
  state().edit((doc) => ({
    animation: { ...doc.animation, cameraKeys: keys },
    camera: { ...doc.camera, mode: 'keyframes' },
  }));
  state().setTime(0);
  state().notify('Created a cinematic tracking shot. Its keyframes are on the camera track.');
}
