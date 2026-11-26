import { Matrix4, Vector3 } from 'three';
import type { CameraKey, ProjectDoc, Vec3 } from '../core/types';
import { uid } from '../core/util';
import { sampleCamera, samplePose } from '../animation/interpolate';
import { frontVector, modelQuaternion } from '../animation/basis';
import { computeDeltas, v3 } from '../rig/skeleton';

/** Rest-pose measurements of the model, in model space. */
export interface ModelBounds {
  center: Vector3;
  radius: number;
  /** Lowest world-space height of the rotated, unscaled model. */
  minY: number;
}

/** Places the model in the world: user transform, ground alignment and travel. */
export function modelMatrix(doc: ProjectDoc, bounds: ModelBounds, time: number, travel: boolean): Matrix4 {
  const m = doc.model;
  const position = v3(m.position);
  if (m.autoGround) position.y -= bounds.minY * m.scale;
  const t = doc.animation.travel;
  if (travel && t.enabled) {
    const dir = frontVector(doc.rig.front).applyAxisAngle(new Vector3(0, 1, 0), (-t.heading * Math.PI) / 180);
    position.addScaledVector(dir, t.speed * time);
  }
  return new Matrix4().compose(position, modelQuaternion(m.rotation), new Vector3(m.scale, m.scale, m.scale));
}

/** World position of the middle of the (animated) model. */
export function subjectAt(doc: ProjectDoc, bounds: ModelBounds, time: number): Vector3 {
  const point = bounds.center.clone();
  const roots = doc.rig.bones.filter((b) => !b.parentId);
  if (roots.length) {
    const deltas = computeDeltas(doc.rig.bones, samplePose(doc.animation, time));
    const shift = new Vector3();
    for (const r of roots) shift.add(v3(r.head).applyMatrix4(deltas.get(r.id)!).sub(v3(r.head)));
    point.add(shift.divideScalar(roots.length));
  }
  return point.applyMatrix4(modelMatrix(doc, bounds, time, true));
}

export interface CameraView {
  position: Vector3;
  target: Vector3;
  fov: number;
}

export function cameraAt(doc: ProjectDoc, bounds: ModelBounds, time: number): CameraView {
  const c = doc.camera;
  let view: CameraView = { position: v3(c.position), target: v3(c.target), fov: c.fov };
  if (c.mode === 'keyframes') {
    const k = sampleCamera(doc.animation, time);
    if (k) view = { position: v3(k.position), target: v3(k.target), fov: k.fov };
  } else if (c.mode === 'track' || c.mode === 'orbit') {
    const move = subjectAt(doc, bounds, time).sub(subjectAt(doc, bounds, 0));
    view.target.add(move);
    if (c.mode === 'orbit') {
      const offset = v3(c.position).sub(v3(c.target)).applyAxisAngle(new Vector3(0, 1, 0), (c.orbitSpeed * time * Math.PI) / 180);
      view.position = view.target.clone().add(offset);
    } else view.position.add(move);
  }
  // Never let a moving shot end up inside the model.
  if (c.mode !== 'free') {
    const subject = subjectAt(doc, bounds, time);
    const min = bounds.radius * doc.model.scale * 1.05;
    const away = view.position.clone().sub(subject);
    if (away.length() < min) view.position = subject.add((away.lengthSq() ? away.normalize() : new Vector3(0, 0.4, 1)).multiplyScalar(min));
  }
  return view;
}

export type ViewName = 'front' | 'side' | 'top' | 'threeQuarter' | 'closeup';

/** A camera that frames the whole model from the requested direction. */
export function frameView(doc: ProjectDoc, bounds: ModelBounds, name: ViewName, time: number): { position: Vec3; target: Vec3 } {
  const target = subjectAt(doc, bounds, time);
  const front = frontVector(doc.rig.front);
  const up = new Vector3(0, 1, 0);
  const side = up.clone().cross(front).normalize();
  const dir =
    name === 'front' ? front.clone().setY(0.12)
      : name === 'side' ? side.clone().setY(0.12)
        : name === 'top' ? up.clone().addScaledVector(front, -0.02)
          : name === 'closeup' ? front.clone().addScaledVector(side, 0.65).setY(0.35)
            : front.clone().addScaledVector(side, 1.1).setY(0.75);
  const radius = bounds.radius * doc.model.scale;
  const fit = radius / Math.sin((doc.camera.fov * Math.PI) / 360);
  if (name === 'closeup') target.addScaledVector(front, radius * 0.35);
  const distance = Math.max(radius * 1.3, fit * (name === 'closeup' ? 0.55 : 0.98));
  const position = target.clone().addScaledVector(dir.normalize(), distance);
  return { position: [position.x, position.y, position.z], target: [target.x, target.y, target.z] };
}

/** Keyframes for a slow cinematic move that follows the subject while circling it. */
export function trackingShot(doc: ProjectDoc, bounds: ModelBounds): CameraKey[] {
  const front = frontVector(doc.rig.front);
  const side = new Vector3(0, 1, 0).cross(front).normalize();
  const radius = bounds.radius * doc.model.scale;
  const fit = radius / Math.sin((doc.camera.fov * Math.PI) / 360);
  const n = 6;
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = i / n;
    const time = u * doc.animation.duration;
    // The very end of a loop equals its start, so sample just before it.
    const target = subjectAt(doc, bounds, Math.min(time, doc.animation.duration - 1e-3));
    const angle = 1.35 - u * 0.9;
    const dir = front.clone().multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle));
    dir.y = 0.5 - u * 0.2;
    const position = target.clone().addScaledVector(dir.normalize(), fit * (1.08 - u * 0.28));
    return {
      id: uid('cam'), time, ease: 'smooth' as const, fov: doc.camera.fov,
      position: [position.x, position.y, position.z] as Vec3,
      target: [target.x, target.y, target.z] as Vec3,
    };
  });
}
