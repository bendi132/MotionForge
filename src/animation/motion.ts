import { Euler, Quaternion, Vector3 } from 'three';
import type { ModelKey, Quat, Vec3 } from '../core/types';
import { snapTime, uid } from '../core/util';
import { state } from '../state/store';
import { insertKey, sampleModel, type Placement } from './interpolate';
import { frontVector, modelQuaternion } from './basis';

const toQuat = (q: Quaternion): Quat => [q.x, q.y, q.z, q.w];

/** The placement set in the Model tab (used when there are no motion keyframes). */
export function basePlacement(): Placement {
  const { model } = state().doc;
  return { position: [...model.position], rotation: toQuat(modelQuaternion(model.rotation)), scale: model.scale };
}

/** What the Motion tab is moving: the main model or one scene object. */
export const motionTarget = (): string => {
  const { ui, doc } = state();
  const t = ui.motionTarget ?? 'model';
  return t === 'model' || doc.props.some((p) => p.id === t) ? t : 'model';
};

const prop = (id: string) => state().doc.props.find((p) => p.id === id);

export function targetKeys(t = motionTarget()): ModelKey[] {
  const { doc } = state();
  return t === 'model' ? doc.animation.modelKeys : prop(t)?.keys ?? [];
}

/** Resting placement of the target when it has no keys. */
export function targetBase(t = motionTarget()): Placement {
  const p = prop(t);
  if (t === 'model' || !p) return basePlacement();
  return { position: [...p.position], rotation: toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (p.rotationY * Math.PI) / 180)), scale: p.scale };
}

/** Replaces the keys of the target. */
export function setTargetKeys(keys: ModelKey[], t = motionTarget()) {
  state().edit((d) => (t === 'model'
    ? { animation: { ...d.animation, modelKeys: keys } }
    : { props: d.props.map((p) => (p.id === t ? { ...p, keys } : p)) }));
}

/** Placement at the playhead: keyframed motion if any, otherwise the base placement. */
export function placementNow(): Placement {
  const { doc, ui } = state();
  const t = motionTarget();
  if (t === 'model') return sampleModel(doc.animation, ui.time) ?? basePlacement();
  return sampleModel({ ...doc.animation, modelKeys: targetKeys(t) }, ui.time) ?? targetBase(t);
}

export const eulerDegrees = (q: Quat): Vec3 => {
  const e = new Euler().setFromQuaternion(new Quaternion(...q).normalize(), 'XYZ');
  return [(e.x * 180) / Math.PI, (e.y * 180) / Math.PI, (e.z * 180) / Math.PI];
};

const keyOf = (p: Placement, time: number): ModelKey => ({
  id: uid('mkey'), time, ease: 'smooth', position: [...p.position], rotation: [...p.rotation], scale: p.scale,
});

/** Stores a placement as a keyframe at the playhead (and a starting key at 0 for the first one). */
export function keyPlacement(p: Placement) {
  const { ui, edit } = state();
  const time = snapTime(ui.time);
  const t = motionTarget();
  let keys = targetKeys(t);
  if (!keys.length && time > 1 / 120) keys = insertKey(keys, keyOf(targetBase(t), 0));
  keys = insertKey(keys, keyOf(p, time));
  edit((d) => (t === 'model'
    ? { animation: { ...d.animation, modelKeys: keys } }
    : { props: d.props.map((x) => (x.id === t ? { ...x, keys } : x)) }), 'model-key');
}

/** Writes a placement: as a keyframe in Motion mode, otherwise into the model's base placement. */
export function writePlacement(p: Placement, keyed: boolean) {
  if (keyed) return keyPlacement(p);
  const { edit } = state();
  edit((d) => ({ model: { ...d.model, position: p.position, rotation: eulerDegrees(p.rotation), scale: p.scale } }), 'placement');
}

export const patchPlacement = (patch: Partial<Placement>, keyed: boolean) => {
  writePlacement({ ...(keyed ? placementNow() : basePlacement()), ...patch }, keyed);
};

export function addModelKey() {
  keyPlacement(placementNow());
  const { ui, setUI } = state();
  const t = motionTarget();
  setUI({ selectedKey: { track: t === 'model' ? 'model' : `prop:${t}`, time: snapTime(ui.time) } });
}

export function clearModelKeys() {
  setTargetKeys([]);
}

export interface MotionParams {
  pattern: 'none' | 'steady' | 'stopgo' | 'backforth';
  /** World units per second while moving. */
  speed: number;
  /** Direction in degrees (0 = along the model's front). */
  heading: number;
  /** Steady turning in degrees per second. */
  curve: number;
  /** Side-to-side steering swing in degrees. */
  wobble: number;
  /** Seconds per stop-go or back-and-forth cycle, and per wobble. */
  period: number;
  /** Turn the model to face where it is heading. */
  follow: boolean;
  /** Full turns during the animation about the vertical, the front-to-back and the sideways axis. */
  spinY: number;
  spinX: number;
  spinZ: number;
}

export const defaultMotion = (): MotionParams => ({
  pattern: 'stopgo', speed: 0.25, heading: 0, curve: 0, wobble: 8, period: 3, follow: true, spinY: 0, spinX: 0, spinZ: 0,
});

const rad = Math.PI / 180;

/**
 * Builds model keyframes for a glide and/or a rotation, starting from the base placement.
 * No skeleton is needed: the whole model moves as one rigid body.
 */
export function generateMotion(p: MotionParams): ModelKey[] {
  const { doc } = state();
  const duration = doc.animation.duration;
  const base = targetBase();
  const up = new Vector3(0, 1, 0);
  const front = frontVector(doc.rig.front);
  const qBase = new Quaternion(...base.rotation);
  const steps = Math.min(480, Math.max(4, Math.round(duration * 12), Math.ceil((Math.max(Math.abs(p.spinX), Math.abs(p.spinY), Math.abs(p.spinZ)) * 360) / 12)));
  const sub = 4;
  const dt = duration / (steps * sub);
  const period = Math.max(0.2, p.period);
  const heading = (t: number) => p.heading + p.curve * t + p.wobble * Math.sin((2 * Math.PI * t) / period);
  const speed = (t: number) => {
    if (p.pattern === 'none') return 0;
    if (p.pattern === 'steady') return p.speed;
    if (p.pattern === 'backforth') return p.speed * Math.cos((2 * Math.PI * t) / period);
    // Stop-and-go: glide for 65% of each cycle with smooth starts and stops.
    const s = (t / period) % 1;
    return s < 0.65 ? p.speed * (Math.PI / 2) * Math.sin((Math.PI * s) / 0.65) : 0;
  };
  const position = new Vector3(...base.position);
  const keys: ModelKey[] = [];
  const axisX = front.clone();
  const axisZ = new Vector3().crossVectors(up, front).normalize();
  for (let step = 0; step <= steps; step++) {
    const time = (step * duration) / steps;
    const u = step / steps;
    const yaw = new Quaternion().setFromAxisAngle(up, p.follow ? -heading(time) * rad : 0);
    const spin = new Quaternion()
      .setFromAxisAngle(up, p.spinY * 2 * Math.PI * u)
      .multiply(new Quaternion().setFromAxisAngle(axisX, p.spinX * 2 * Math.PI * u))
      .multiply(new Quaternion().setFromAxisAngle(axisZ, p.spinZ * 2 * Math.PI * u));
    const q = yaw.multiply(spin).multiply(qBase);
    keys.push({ id: uid('mkey'), time, ease: 'smooth', position: [position.x, position.y, position.z], rotation: toQuat(q), scale: base.scale });
    for (let k = 0; k < sub; k++) {
      const t = time + (k * duration) / (steps * sub);
      position.addScaledVector(front.clone().applyAxisAngle(up, -heading(t) * rad), speed(t) * dt);
    }
  }
  return keys;
}

export function applyMotion(p: MotionParams) {
  const keys = generateMotion(p);
  const { setTime, setUI } = state();
  setTargetKeys(keys);
  setTime(0);
  setUI({ playing: true, selectedKey: null });
}

/** Moves the main model or a scene object to a position (as a keyframe in Motion mode). */
export function moveTarget(id: string, position: Vec3, keyed: boolean) {
  const { edit, setUI } = state();
  if (id === 'model') return writePlacement({ ...(keyed ? placementNow() : basePlacement()), position }, keyed);
  if (keyed) {
    setUI({ motionTarget: id });
    return keyPlacement({ ...placementNow(), position });
  }
  edit((d) => ({ props: d.props.map((p) => (p.id === id ? { ...p, position } : p)) }), 'placement');
}
