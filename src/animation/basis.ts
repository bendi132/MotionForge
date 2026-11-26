import { Euler, Quaternion, Vector3 } from 'three';
import type { FrontAxis, Vec3 } from '../core/types';

export interface Basis {
  up: Vector3;
  forward: Vector3;
  right: Vector3;
}

export const frontVector = (front: FrontAxis) =>
  front === '+z' ? new Vector3(0, 0, 1)
    : front === '-z' ? new Vector3(0, 0, -1)
      : front === '+x' ? new Vector3(1, 0, 0)
        : new Vector3(-1, 0, 0);

export const modelQuaternion = (rotationDeg: Vec3) =>
  new Quaternion().setFromEuler(
    new Euler(...(rotationDeg.map((d) => (d * Math.PI) / 180) as Vec3), 'XYZ'),
  );

/** World up/front expressed in model space, so animation presets work on rotated imports. */
export function modelBasis(front: FrontAxis, rotationDeg: Vec3): Basis {
  const inv = modelQuaternion(rotationDeg).invert();
  const up = new Vector3(0, 1, 0).applyQuaternion(inv);
  const forward = frontVector(front).applyQuaternion(inv);
  const right = forward.clone().cross(up).normalize();
  return { up, forward, right };
}
