import { Quaternion } from 'three';
import type { AnimationData, BonePose, CameraKey, Ease, Keyframe, ModelKey, Pose, Quat, Vec3 } from '../core/types';
import { lerp } from '../core/util';

function cubicBezier(x: number, [x1, y1, x2, y2]: [number, number, number, number]): number {
  const at = (t: number, a: number, b: number) => 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t * t * b + t ** 3;
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid, x1, x2) < x) lo = mid;
    else hi = mid;
  }
  return at((lo + hi) / 2, y1, y2);
}

export function easeValue(t: number, ease: Ease, bezier?: [number, number, number, number]): number {
  if (ease === 'easeIn') return t * t * t;
  if (ease === 'easeOut') return 1 - (1 - t) ** 3;
  if (ease === 'bezier') return cubicBezier(t, bezier ?? [0.42, 0, 0.58, 1]);
  return t;
}

export interface Segment<K> {
  k0: K; k1: K; k2: K; k3: K;
  /** Normalised position between k1 and k2. */
  u: number;
  t0: number; t1: number; t2: number; t3: number;
}

/** Finds the keys surrounding `time`. With looping, the last key blends back into the first. */
export function findSegment<K extends { time: number }>(
  keys: K[], time: number, duration: number, loop: boolean,
): Segment<K> | K {
  // In a loop, a key sitting exactly on the end duplicates the start; it is skipped when a start key exists.
  let list = keys;
  if (loop && keys.length > 1 && keys[0].time < 1e-4 && keys[keys.length - 1].time >= duration - 1e-4) {
    list = keys.slice(0, -1);
  }
  const n = list.length;
  if (n === 1) return list[0];
  let i = -1;
  while (i + 1 < n && list[i + 1].time <= time + 1e-6) i++;
  if (!loop) {
    if (i < 0) return list[0];
    if (i >= n - 1) return list[n - 1];
  }
  const get = (j: number): [K, number] => {
    if (loop) {
      const cycle = Math.floor(j / n);
      const k = list[j - cycle * n];
      return [k, k.time + cycle * duration];
    }
    const k = list[Math.max(0, Math.min(n - 1, j))];
    return [k, k.time];
  };
  if (loop && i < 0) {
    i = n - 1;
    time += duration;
  }
  const [k0, t0] = get(i - 1);
  const [k1, t1] = get(i);
  const [k2, t2] = get(i + 1);
  const [k3, t3] = get(i + 2);
  const u = t2 > t1 ? Math.max(0, Math.min(1, (time - t1) / (t2 - t1))) : 0;
  return { k0, k1, k2, k3, u, t0, t1, t2, t3 };
}

/** Hermite spline with Catmull-Rom tangents that respect uneven key spacing. */
function spline(p0: number, p1: number, p2: number, p3: number, s: Segment<unknown>): number {
  const span = s.t2 - s.t1;
  const m1 = s.t2 > s.t0 ? ((p2 - p0) / (s.t2 - s.t0)) * span : 0;
  const m2 = s.t3 > s.t1 ? ((p3 - p1) / (s.t3 - s.t1)) * span : 0;
  const u = s.u, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p1 + (u3 - 2 * u2 + u) * m1 + (-2 * u3 + 3 * u2) * p2 + (u3 - u2) * m2;
}

function sameHemisphere(q: Quat, ref: Quat): Quat {
  const dot = q[0] * ref[0] + q[1] * ref[1] + q[2] * ref[2] + q[3] * ref[3];
  return dot < 0 ? [-q[0], -q[1], -q[2], -q[3]] : q;
}

const mix3 = (s: Segment<unknown>, ease: Ease, u: number, p: Vec3[]): Vec3 =>
  [0, 1, 2].map((i) =>
    ease === 'smooth' ? spline(p[0][i], p[1][i], p[2][i], p[3][i], s) : lerp(p[1][i], p[2][i], u),
  ) as Vec3;

export function sampleTrack(keys: Keyframe[], time: number, duration: number, loop: boolean): BonePose {
  const s = findSegment(keys, time, duration, loop);
  if (!('u' in s)) return { r: [...s.r], t: [...s.t], s: s.s };
  const { k0, k1, k2, k3 } = s;
  const u = easeValue(s.u, k1.ease, k1.bezier);
  let r: Quat;
  if (k1.ease === 'smooth') {
    const q1 = k1.r;
    const q0 = sameHemisphere(k0.r, q1);
    const q2 = sameHemisphere(k2.r, q1);
    const q3 = sameHemisphere(k3.r, q2);
    const q = new Quaternion(...([0, 1, 2, 3].map((i) => spline(q0[i], q1[i], q2[i], q3[i], s)) as Quat)).normalize();
    r = [q.x, q.y, q.z, q.w];
  } else {
    const q = new Quaternion(...k1.r).slerp(new Quaternion(...k2.r), u);
    r = [q.x, q.y, q.z, q.w];
  }
  return {
    r,
    t: mix3(s, k1.ease, u, [k0.t, k1.t, k2.t, k3.t]),
    s: k1.ease === 'smooth' ? spline(k0.s, k1.s, k2.s, k3.s, s) : lerp(k1.s, k2.s, u),
  };
}

/** Maps absolute time to animation time. */
export function localTime(anim: AnimationData, time: number): number {
  if (!anim.loop) return Math.min(time, anim.duration);
  const t = time % anim.duration;
  return t < 0 ? t + anim.duration : t;
}

export function samplePose(anim: AnimationData, time: number): Pose {
  const t = localTime(anim, time);
  const pose: Pose = {};
  for (const [id, keys] of Object.entries(anim.tracks)) {
    if (keys.length) pose[id] = sampleTrack(keys, t, anim.duration, anim.loop);
  }
  return pose;
}

export function sampleCamera(anim: AnimationData, time: number): { position: Vec3; target: Vec3; fov: number; focus?: Vec3 } | null {
  if (!anim.cameraKeys.length) return null;
  // Camera moves never wrap around: a shot holds its last position.
  const s = findSegment<CameraKey>(anim.cameraKeys, localTime(anim, time), anim.duration, false);
  if (!('u' in s)) return { position: s.position, target: s.target, fov: s.fov, focus: s.focus };
  const { k0, k1, k2, k3 } = s;
  const u = easeValue(s.u, k1.ease, k1.bezier);
  // Focus glides linearly; a key without one focuses on its own target.
  const focus: Vec3 | undefined = k1.focus || k2.focus
    ? ([0, 1, 2].map((i) => lerp((k1.focus ?? k1.target)[i], (k2.focus ?? k2.target)[i], u)) as Vec3)
    : undefined;
  return {
    position: mix3(s, k1.ease, u, [k0.position, k1.position, k2.position, k3.position]),
    target: mix3(s, k1.ease, u, [k0.target, k1.target, k2.target, k3.target]),
    fov: lerp(k1.fov, k2.fov, u),
    focus,
  };
}

export interface Placement {
  position: Vec3;
  rotation: Quat;
  scale: number;
}

/** Placement of the whole model from its keyframes, or null when it has none. Holds the first and last key. */
export function sampleModel(anim: AnimationData, time: number): Placement | null {
  if (!anim.modelKeys?.length) return null;
  const s = findSegment<ModelKey>(anim.modelKeys, localTime(anim, time), anim.duration, false);
  if (!('u' in s)) return { position: [...s.position], rotation: [...s.rotation], scale: s.scale };
  const { k0, k1, k2, k3 } = s;
  const u = easeValue(s.u, k1.ease, k1.bezier);
  let rotation: Quat;
  if (k1.ease === 'smooth') {
    const q1 = k1.rotation;
    const q0 = sameHemisphere(k0.rotation, q1), q2 = sameHemisphere(k2.rotation, q1), q3 = sameHemisphere(k3.rotation, q2);
    const q = new Quaternion(...([0, 1, 2, 3].map((i) => spline(q0[i], q1[i], q2[i], q3[i], s)) as Quat)).normalize();
    rotation = [q.x, q.y, q.z, q.w];
  } else {
    const q = new Quaternion(...k1.rotation).slerp(new Quaternion(...k2.rotation), u);
    rotation = [q.x, q.y, q.z, q.w];
  }
  return {
    position: mix3(s, k1.ease, u, [k0.position, k1.position, k2.position, k3.position]),
    rotation,
    scale: k1.ease === 'smooth' ? spline(k0.scale, k1.scale, k2.scale, k3.scale, s) : lerp(k1.scale, k2.scale, u),
  };
}

/** Inserts a key, replacing one at the same time (keeping its id and easing). */
export function insertKey<K extends { id: string; time: number; ease: Ease }>(keys: K[], key: K): K[] {
  const same = keys.find((k) => Math.abs(k.time - key.time) < 1 / 120);
  const rest = keys.filter((k) => k !== same);
  const merged = same ? { ...key, id: same.id, ease: same.ease } : key;
  return [...rest, merged].sort((a, b) => a.time - b.time);
}
