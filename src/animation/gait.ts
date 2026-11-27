import { Quaternion, Vector3 } from 'three';
import { LIMB_SLOTS, type BoneData, type BoneRole, type Keyframe, type LimbSlot, type Pose, type RigData } from '../core/types';
import { uid } from '../core/util';
import { childrenOf, poseOf, v3 } from '../rig/skeleton';
import { chainFromRoot, limbChain, solveIK } from '../rig/ik';
import type { Basis } from './basis';

const leaves = (bones: BoneData[]) => bones.filter((b) => childrenOf(bones, b.id).length === 0);

export function skeletonStats(bones: BoneData[], basis: Basis) {
  const points = bones.flatMap((b) => [v3(b.head), v3(b.tail)]);
  const center = points.reduce((a, p) => a.add(p), new Vector3()).divideScalar(Math.max(1, points.length));
  const heights = points.map((p) => p.dot(basis.up));
  const min = Math.min(...heights), max = Math.max(...heights);
  const spread = (axis: Vector3) => {
    const v = points.map((p) => p.dot(axis));
    return Math.max(...v) - Math.min(...v);
  };
  const size = Math.max(spread(basis.up), spread(basis.right), spread(basis.forward), 1e-6);
  return { center, min, max, size };
}

/** Finds leg-like limbs (chains ending low and to one side) and assigns them to slots. */
export function detectLegs(bones: BoneData[], basis: Basis): RigData['legs'] {
  if (!bones.length) return {};
  const { center, min, max } = skeletonStats(bones, basis);
  const height = Math.max(max - min, 1e-6);
  const found = new Map<string, { hip: BoneData; side: number; along: number }>();
  for (const leaf of leaves(bones)) {
    const chain = limbChain(bones, leaf.id);
    const hip = chain[0];
    if (!hip || !hip.parentId) continue;
    const tip = v3(chain[chain.length - 1].tail);
    const tipHeight = tip.dot(basis.up);
    if (tipHeight > min + height * 0.4) continue;
    if (tipHeight >= v3(hip.head).dot(basis.up) - height * 0.05) continue;
    const side = tip.clone().sub(center).dot(basis.right);
    if (Math.abs(side) < 1e-4) continue;
    found.set(hip.id, { hip, side, along: v3(hip.head).dot(basis.forward) });
  }
  return assignSlots([...found.values()]);
}

function assignSlots(found: { hip: BoneData; side: number; along: number }[]): RigData['legs'] {
  const legs: RigData['legs'] = {};
  for (const [sideName, sign] of [['Left', -1], ['Right', 1]] as const) {
    const list = found.filter((f) => Math.sign(f.side) === sign).sort((a, b) => b.along - a.along);
    const names = list.length >= 3 ? ['front', 'middle', 'rear'] : list.length === 2 ? ['front', 'rear'] : ['front'];
    const picks = list.length > 3 ? [list[0], list[Math.floor(list.length / 2)], list[list.length - 1]] : list;
    picks.forEach((f, i) => {
      legs[`${names[i]}${sideName}` as LimbSlot] = f.hip.id;
    });
  }
  return legs;
}

/** Leg slots from bones marked as "leg": the first bone of every leg chain becomes a hip. */
export function legsFromRoles(bones: BoneData[], basis: Basis): RigData['legs'] {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const hips = bones.filter((b) => b.role === 'leg' && byId.get(b.parentId ?? '')?.role !== 'leg');
  if (!hips.length) return {};
  const { center } = skeletonStats(bones, basis);
  return assignSlots(hips.map((hip) => {
    const tip = v3(chainFromRoot(bones, hip.id).at(-1)!.tail);
    const side = tip.clone().sub(center).dot(basis.right) || v3(hip.head).sub(center).dot(basis.right);
    return { hip, side, along: v3(hip.head).dot(basis.forward) };
  }));
}

/** Bones of the given roles with their depth inside the role group. */
export function roleBones(rig: RigData, roles: BoneRole[]) {
  const byId = new Map(rig.bones.map((b) => [b.id, b]));
  return rig.bones.filter((b) => b.role && roles.includes(b.role)).map((bone, index) => {
    let depth = 0;
    for (let p = byId.get(bone.parentId ?? ''); p && p.role === bone.role; p = byId.get(p.parentId ?? '')) depth++;
    return { bone, role: bone.role!, depth, index };
  });
}

/** Small secondary movements of marked body parts: head nod, abdomen sway, tail wag, antenna flick. */
function secondary(rig: RigData, basis: Basis, pose: Pose, phase: number, gain: number) {
  const a = phase * Math.PI * 2;
  for (const { bone, role, depth, index } of roleBones(rig, ['head', 'abdomen', 'tail', 'antenna'])) {
    const q =
      role === 'head' ? turnQ(basis.right, Math.sin(a * 2) * 0.06 * gain)
        : role === 'abdomen' ? turnQ(basis.up, Math.sin(a) * 0.1 * gain * (1 + 0.3 * depth))
          : role === 'tail' ? turnQ(basis.up, Math.sin(a * 2 - depth * 0.8) * 0.18 * gain)
            : turnQ(index % 2 ? basis.up : basis.right, Math.sin(a * 2 + index * 1.7 - depth * 0.6) * 0.12 * gain);
    set(pose, bone.id, q);
  }
}

export type GaitKind = 'walk' | 'run' | 'crawl';

export interface GaitParams {
  kind: GaitKind;
  duration: number;
  cycleTime: number;
  /** Fractions of the average leg length. */
  stepLength: number;
  stepHeight: number;
  /** Fraction of leg length. */
  bodyBob: number;
  amplitude: number;
  /** Degrees; 0 walks forward, 180 backward, 90 to the right. */
  heading: number;
}

export const defaultGait = (kind: GaitKind, duration: number): GaitParams => ({
  kind,
  duration,
  cycleTime: kind === 'run' ? 0.5 : kind === 'crawl' ? 1.6 : 1,
  stepLength: kind === 'run' ? 0.45 : kind === 'crawl' ? 0.22 : 0.3,
  stepHeight: kind === 'run' ? 0.22 : kind === 'crawl' ? 0.08 : 0.15,
  bodyBob: kind === 'run' ? 0.05 : 0.025,
  amplitude: 1,
  heading: 0,
});

export function gaitPhases(slots: LimbSlot[], kind: GaitKind): { offsets: Partial<Record<LimbSlot, number>>; duty: number } {
  const six = slots.some((s) => s.startsWith('middle'));
  const four = !six && slots.some((s) => s.startsWith('rear'));
  if (six) {
    if (kind === 'crawl') {
      return {
        duty: 0.72,
        offsets: { rearLeft: 0, middleLeft: 1 / 3, frontLeft: 2 / 3, rearRight: 0.5, middleRight: 5 / 6, frontRight: 1 / 6 },
      };
    }
    // Alternating tripod.
    return {
      duty: kind === 'run' ? 0.45 : 0.55,
      offsets: { frontLeft: 0, middleRight: 0, rearLeft: 0, frontRight: 0.5, middleLeft: 0.5, rearRight: 0.5 },
    };
  }
  if (four) {
    if (kind === 'run') return { duty: 0.4, offsets: { frontLeft: 0, rearRight: 0, frontRight: 0.5, rearLeft: 0.5 } };
    return { duty: 0.7, offsets: { rearLeft: 0, frontLeft: 0.25, rearRight: 0.5, frontRight: 0.75 } };
  }
  return { duty: kind === 'run' ? 0.4 : 0.6, offsets: { frontLeft: 0, frontRight: 0.5 } };
}

interface Leg {
  slot: LimbSlot;
  chain: BoneData[];
  tip: Vector3;
}

export function legChains(rig: RigData): Leg[] {
  const out: Leg[] = [];
  for (const slot of LIMB_SLOTS) {
    const id = rig.legs[slot];
    if (!id) continue;
    const chain = chainFromRoot(rig.bones, id);
    if (chain.length) out.push({ slot, chain, tip: v3(chain[chain.length - 1].tail) });
  }
  return out;
}

const chainLength = (c: BoneData[]) => c.reduce((a, b) => a + v3(b.head).distanceTo(v3(b.tail)), 0);

/** Swings the hip toward the target about the up axis, then lets IK bend the joints. */
function reach(bones: BoneData[], pose: Pose, leg: Leg, target: Vector3, up: Vector3): Pose {
  const hip = leg.chain[0];
  const origin = v3(hip.head);
  const flat = (v: Vector3) => v.sub(up.clone().multiplyScalar(v.dot(up)));
  const a = flat(leg.tip.clone().sub(origin));
  const b = flat(target.clone().sub(origin));
  const start: Pose = { ...pose };
  if (a.lengthSq() > 1e-10 && b.lengthSq() > 1e-10) {
    const q = new Quaternion().setFromUnitVectors(a.normalize(), b.normalize());
    start[hip.id] = { ...poseOf(pose, hip.id), r: [q.x, q.y, q.z, q.w] };
  }
  return solveIK(bones, start, leg.chain, target, 30, 1e-5);
}

export interface Generated {
  tracks: Record<string, Keyframe[]>;
  duration: number;
  loop: boolean;
  /** Model-space units per second; 0 when the animation stays in place. */
  speed: number;
  heading: number;
}

export class PresetError extends Error {}

const smooth = (x: number) => x * x * (3 - 2 * x);

function bake(duration: number, steps: number, loop: boolean, boneIds: string[], at: (t: number, u: number) => Pose) {
  const tracks: Record<string, Keyframe[]> = {};
  const count = loop ? steps : steps + 1;
  for (let i = 0; i < count; i++) {
    const t = (i / steps) * duration;
    const pose = at(t, i / steps);
    for (const id of boneIds) {
      const p = poseOf(pose, id);
      (tracks[id] ??= []).push({ id: uid('key'), time: t, ease: 'smooth', r: [...p.r], t: [...p.t], s: p.s });
    }
  }
  return tracks;
}

const roots = (bones: BoneData[]) => bones.filter((b) => !b.parentId);

function requireLegs(rig: RigData): Leg[] {
  const legs = legChains(rig);
  if (legs.length < 2) {
    throw new PresetError('Assign at least two legs first (Animate panel → Legs → Auto-detect or choose them manually).');
  }
  return legs;
}

function bodyOffset(bones: BoneData[], offset: Vector3, rotation?: { q: Quaternion }): Pose {
  const pose: Pose = {};
  for (const r of roots(bones)) {
    const q = rotation?.q ?? new Quaternion();
    pose[r.id] = { r: [q.x, q.y, q.z, q.w], t: [offset.x, offset.y, offset.z], s: 1 };
  }
  return pose;
}

function gaitPose(rig: RigData, legs: Leg[], basis: Basis, p: GaitParams, cycle: number): Pose {
  const { offsets, duty } = gaitPhases(legs.map((l) => l.slot), p.kind);
  const length = legs.reduce((a, l) => a + chainLength(l.chain), 0) / legs.length;
  const step = p.stepLength * length * p.amplitude;
  const lift = p.stepHeight * length * p.amplitude;
  const direction = basis.forward.clone().applyAxisAngle(basis.up, (-p.heading * Math.PI) / 180);
  const bob = Math.sin(cycle * Math.PI * 4) * p.bodyBob * length;
  let pose = bodyOffset(rig.bones, basis.up.clone().multiplyScalar(bob));
  for (const leg of legs) {
    const phase = (((cycle + (offsets[leg.slot] ?? 0)) % 1) + 1) % 1;
    let along: number;
    let height = 0;
    if (phase < duty) along = step * (0.5 - phase / duty);
    else {
      const s = (phase - duty) / (1 - duty);
      along = step * (-0.5 + smooth(s));
      height = Math.sin(Math.PI * s) * lift;
    }
    const target = leg.tip.clone().addScaledVector(direction, along).addScaledVector(basis.up, height);
    pose = reach(rig.bones, pose, leg, target, basis.up);
  }
  secondary(rig, basis, pose, cycle, p.kind === 'crawl' ? 0.5 : p.kind === 'run' ? 1.5 : 1);
  return pose;
}

export function generateGait(rig: RigData, basis: Basis, p: GaitParams): Generated {
  const legs = requireLegs(rig);
  const cycles = Math.max(1, Math.round(p.duration / p.cycleTime));
  const steps = Math.min(cycles * 12, 360);
  const ids = new Set(roots(rig.bones).map((b) => b.id));
  legs.forEach((l) => l.chain.forEach((b) => ids.add(b.id)));
  const tracks = bake(p.duration, steps, true, [...ids], (_t, u) => gaitPose(rig, legs, basis, p, u * cycles));
  const length = legs.reduce((a, l) => a + chainLength(l.chain), 0) / legs.length;
  const { duty } = gaitPhases(legs.map((l) => l.slot), p.kind);
  // Matching body speed to foot speed during stance keeps planted feet from sliding.
  const speed = (p.stepLength * length * p.amplitude) / (duty * (p.duration / cycles));
  return { tracks, duration: p.duration, loop: true, speed, heading: p.heading };
}

/** Limbs that are not legs: heads, tails, antennae, wings. */
function freeChains(rig: RigData): BoneData[][] {
  const legIds = new Set(legChains(rig).flatMap((l) => l.chain.map((b) => b.id)));
  return leaves(rig.bones)
    .filter((b) => !legIds.has(b.id) && b.parentId)
    .map((b) => limbChain(rig.bones, b.id))
    .filter((c) => c.every((b) => !legIds.has(b.id)));
}

export function wingChains(rig: RigData, basis: Basis): { chain: BoneData[]; side: number }[] {
  if (!rig.bones.length) return [];
  const marked = roleBones(rig, ['wing']).filter((w) => rig.bones.find((b) => b.id === w.bone.parentId)?.role !== 'wing');
  if (marked.length) {
    const { center } = skeletonStats(rig.bones, basis);
    return marked.map(({ bone }) => {
      const chain = chainFromRoot(rig.bones, bone.id);
      const lateral = v3(chain[chain.length - 1].tail).sub(center).dot(basis.right);
      return { chain, side: Math.sign(lateral) || 1 };
    });
  }
  const { center, size } = skeletonStats(rig.bones, basis);
  return freeChains(rig)
    .map((chain) => {
      const dir = v3(chain[chain.length - 1].tail).sub(v3(chain[0].head));
      const lateral = dir.dot(basis.right);
      const named = chain.some((b) => /wing/i.test(b.name));
      const wide = Math.abs(lateral) > Math.abs(dir.dot(basis.forward)) && Math.abs(lateral) > size * 0.1;
      const side = Math.sign(lateral || v3(chain[0].head).sub(center).dot(basis.right)) || 1;
      return { chain, side, ok: named || wide };
    })
    .filter((w) => w.ok);
}

export type PresetName = 'walk' | 'run' | 'crawl' | 'fly' | 'idle' | 'turn' | 'jump' | 'mechanical';

const turnQ = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
const set = (pose: Pose, id: string, q: Quaternion) => {
  pose[id] = { ...poseOf(pose, id), r: [q.x, q.y, q.z, q.w] };
};

export function generatePreset(
  name: PresetName,
  rig: RigData,
  basis: Basis,
  duration: number,
  selected: string | null,
): Generated {
  if (!rig.bones.length) throw new PresetError('Create a skeleton in Rig mode first.');
  if (name === 'walk' || name === 'run' || name === 'crawl') return generateGait(rig, basis, defaultGait(name, duration));

  const { size } = skeletonStats(rig.bones, basis);
  const legs = legChains(rig);
  const legLength = legs.length ? legs.reduce((a, l) => a + chainLength(l.chain), 0) / legs.length : size * 0.3;
  const all = rig.bones.map((b) => b.id);
  const planted = (pose: Pose, feet: (leg: Leg) => Vector3 = (l) => l.tip) =>
    legs.reduce((p, leg) => reach(rig.bones, p, leg, feet(leg), basis.up), pose);
  const still = { speed: 0, heading: 0 };

  if (name === 'idle') {
    const free = freeChains(rig);
    const cycles = Math.max(1, Math.round(duration / 2.5));
    const tracks = bake(duration, cycles * 12, true, all, (_t, u) => {
      const a = u * cycles * Math.PI * 2;
      const pose = planted(bodyOffset(rig.bones, basis.up.clone().multiplyScalar(Math.sin(a) * legLength * 0.025)));
      free.forEach((chain, i) =>
        chain.forEach((b, j) => {
          const axis = i % 2 ? basis.up : basis.right;
          set(pose, b.id, turnQ(axis, Math.sin(a * (1 + (i % 2)) + i * 1.7 - j * 0.6) * 0.09));
        }),
      );
      secondary(rig, basis, pose, u * cycles, 1.6);
      return pose;
    });
    return { tracks, duration, loop: true, ...still };
  }

  if (name === 'fly') {
    const wings = wingChains(rig, basis);
    if (!wings.length) throw new PresetError('No wings found. Draw bones pointing sideways from the body, or include "wing" in their names.');
    const beats = Math.max(1, Math.round(duration * 3));
    const tracks = bake(duration, Math.min(beats * 8, 480), true, all, (_t, u) => {
      const a = u * beats * Math.PI * 2;
      const pose = bodyOffset(rig.bones, basis.up.clone().multiplyScalar(legLength * (0.6 - Math.cos(a) * 0.08)));
      wings.forEach(({ chain, side }) =>
        chain.forEach((b, j) => set(pose, b.id, turnQ(basis.forward, side * Math.sin(a - j * 0.7) * (j ? 0.25 : 0.8)))),
      );
      return pose;
    });
    return { tracks, duration, loop: true, ...still };
  }

  if (name === 'turn') {
    const total = Math.PI / 2;
    const { offsets } = gaitPhases(legs.map((l) => l.slot), 'walk');
    const pivot = roots(rig.bones)[0];
    const tracks = bake(duration, 36, false, all, (_t, u) => {
      const q = turnQ(basis.up, total * smooth(u));
      const pose = bodyOffset(rig.bones, new Vector3(), { q });
      return planted(pose, (leg) => {
        const s = (u * 4 + (offsets[leg.slot] ?? 0)) % 1;
        const lift = s > 0.5 && u > 0 && u < 1 ? Math.sin((s - 0.5) * 2 * Math.PI) * legLength * 0.12 : 0;
        const o = v3(pivot.head);
        return leg.tip.clone().sub(o).applyQuaternion(q).add(o).addScaledVector(basis.up, lift);
      });
    });
    return { tracks, duration, loop: false, ...still };
  }

  if (name === 'jump') {
    const tracks = bake(duration, 48, false, all, (_t, u) => {
      let h = 0;
      let air = 0;
      if (u < 0.3) h = -Math.sin((u / 0.3) * Math.PI * 0.5) * 0.18;
      else if (u < 0.72) {
        const s = (u - 0.3) / 0.42;
        air = 4 * s * (1 - s) * 0.9;
        h = -0.18 * Math.max(0, 1 - s * 6) + air;
      } else if (u < 0.9) h = -Math.sin(((u - 0.72) / 0.18) * Math.PI) * 0.14;
      const pose = bodyOffset(rig.bones, basis.up.clone().multiplyScalar(h * legLength));
      return planted(pose, (leg) => leg.tip.clone().addScaledVector(basis.up, air * legLength));
    });
    return { tracks, duration, loop: false, ...still };
  }

  // Mechanical movement: spin one bone (and everything attached to it) around the up axis.
  const target = rig.bones.find((b) => b.id === selected) ?? rig.bones.find((b) => b.parentId) ?? rig.bones[0];
  const dir = v3(target.tail).sub(v3(target.head)).normalize();
  const turns = Math.max(1, Math.round(duration / 4));
  const ids = [target.id];
  const tracks = bake(duration, turns * 8, true, ids, (_t, u) => {
    const pose: Pose = {};
    set(pose, target.id, turnQ(dir.lengthSq() ? dir : basis.up, u * turns * Math.PI * 2));
    return pose;
  });
  return { tracks, duration, loop: true, ...still };
}

export type PosePreset = 'walking' | 'running' | 'resting';

export function posePreset(name: PosePreset, rig: RigData, basis: Basis): Pose {
  const legs = requireLegs(rig);
  if (name === 'walking') return gaitPose(rig, legs, basis, defaultGait('walk', 1), 0.2);
  if (name === 'running') return gaitPose(rig, legs, basis, defaultGait('run', 1), 0.7);
  const length = legs.reduce((a, l) => a + chainLength(l.chain), 0) / legs.length;
  return legs.reduce(
    (p, leg) => reach(rig.bones, p, leg, leg.tip, basis.up),
    bodyOffset(rig.bones, basis.up.clone().multiplyScalar(-length * 0.18)),
  );
}
