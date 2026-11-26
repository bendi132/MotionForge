import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BoneData, BonePose, Pose, Vec3 } from '../core/types';
import { uid } from '../core/util';

export const restPose = (): BonePose => ({ r: [0, 0, 0, 1], t: [0, 0, 0], s: 1 });
export const poseOf = (pose: Pose, id: string): BonePose => pose[id] ?? restPose();
export const v3 = (a: Vec3) => new Vector3(a[0], a[1], a[2]);
export const arr = (v: Vector3): Vec3 => [v.x, v.y, v.z];

/** Bones ordered so that every parent precedes its children. Cycles are broken safely. */
export function sortBones(bones: BoneData[]): BoneData[] {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const done = new Set<string>();
  const out: BoneData[] = [];
  const visit = (b: BoneData, seen: Set<string>) => {
    if (done.has(b.id) || seen.has(b.id)) return;
    seen.add(b.id);
    const p = b.parentId ? byId.get(b.parentId) : undefined;
    if (p) visit(p, seen);
    done.add(b.id);
    out.push(b);
  };
  bones.forEach((b) => visit(b, new Set()));
  return out;
}

export const childrenOf = (bones: BoneData[], id: string) => bones.filter((b) => b.parentId === id);

export function descendantsOf(bones: BoneData[], id: string): BoneData[] {
  const out: BoneData[] = [];
  const queue = [id];
  const seen = new Set([id]);
  while (queue.length) {
    const next = queue.shift()!;
    for (const c of childrenOf(bones, next)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push(c);
      queue.push(c.id);
    }
  }
  return out;
}

export function canSetParent(bones: BoneData[], boneId: string, parentId: string | null): boolean {
  if (parentId === null) return true;
  return parentId !== boneId && !descendantsOf(bones, boneId).some((b) => b.id === parentId);
}

/** Local matrix: T(head + t) * R * S * T(-head). */
export function localMatrix(bone: BoneData, pose: BonePose, out = new Matrix4()): Matrix4 {
  const h = v3(bone.head);
  const q = new Quaternion(...pose.r).normalize();
  out.compose(h.clone().add(v3(pose.t)), q, new Vector3(pose.s, pose.s, pose.s));
  return out.multiply(new Matrix4().makeTranslation(-h.x, -h.y, -h.z));
}

/** Skinning matrices (rest -> posed, in model space) for every bone. */
export function computeDeltas(bones: BoneData[], pose: Pose): Map<string, Matrix4> {
  const out = new Map<string, Matrix4>();
  for (const b of sortBones(bones)) {
    const m = localMatrix(b, poseOf(pose, b.id));
    const parent = b.parentId ? out.get(b.parentId) : undefined;
    if (parent) m.premultiply(parent);
    out.set(b.id, m);
  }
  return out;
}

export function posedEnds(bone: BoneData, delta: Matrix4): { head: Vector3; tail: Vector3 } {
  return { head: v3(bone.head).applyMatrix4(delta), tail: v3(bone.tail).applyMatrix4(delta) };
}

export const rotationOf = (m: Matrix4): Quaternion => {
  const q = new Quaternion();
  m.decompose(new Vector3(), q, new Vector3());
  return q;
};

/** Convert a desired skinning matrix back into a local bone pose. */
export function poseFromDelta(bone: BoneData, delta: Matrix4, parentDelta?: Matrix4): BonePose {
  const local = delta.clone();
  if (parentDelta) local.premultiply(parentDelta.clone().invert());
  const p = new Vector3();
  const q = new Quaternion();
  const s = new Vector3();
  local.decompose(p, q, s);
  const scale = (s.x + s.y + s.z) / 3;
  const h = v3(bone.head);
  const t = p.sub(h).add(h.clone().multiplyScalar(scale).applyQuaternion(q));
  return { r: [q.x, q.y, q.z, q.w], t: arr(t), s: scale };
}

export function nextBoneName(bones: BoneData[]): string {
  let i = bones.length + 1;
  while (bones.some((b) => b.name === `Bone ${i}`)) i++;
  return `Bone ${i}`;
}

export function makeBone(partial: Partial<BoneData> & { head: Vec3; tail: Vec3; name: string }): BoneData {
  return { id: uid('bone'), parentId: null, radius: 1, strength: 1, ...partial };
}

export function mirrorName(name: string): string {
  const pairs: [RegExp, string][] = [
    [/\bLeft\b/, 'Right'], [/\bRight\b/, 'Left'], [/\bleft\b/, 'right'], [/\bright\b/, 'left'],
    [/\bL\b/, 'R'], [/\bR\b/, 'L'],
  ];
  for (const [re, to] of pairs) if (re.test(name)) return name.replace(re, to);
  return `${name} (mirror)`;
}

/**
 * Copies a bone and its descendants, optionally mirrored across a plane through `center`
 * on the given axis (0 = X, 2 = Z) or shifted by `offset`.
 */
export function copyChain(
  bones: BoneData[],
  rootId: string,
  opts: { mirrorAxis?: 0 | 2; center?: number; offset?: Vec3 },
): BoneData[] {
  const root = bones.find((b) => b.id === rootId);
  if (!root) return [];
  const source = [root, ...descendantsOf(bones, rootId)];
  const ids = new Map(source.map((b) => [b.id, uid('bone')]));
  const map = (p: Vec3): Vec3 => {
    const o: Vec3 = [...p];
    if (opts.mirrorAxis !== undefined) o[opts.mirrorAxis] = 2 * (opts.center ?? 0) - o[opts.mirrorAxis];
    if (opts.offset) return [o[0] + opts.offset[0], o[1] + opts.offset[1], o[2] + opts.offset[2]];
    return o;
  };
  const taken = new Set(bones.map((b) => b.name));
  return source.map((b) => {
    let name = opts.mirrorAxis !== undefined ? mirrorName(b.name) : `${b.name} copy`;
    let n = 2;
    const base = name;
    while (taken.has(name)) name = `${base} ${n++}`;
    taken.add(name);
    return {
      ...b,
      id: ids.get(b.id)!,
      name,
      parentId: b.id === rootId ? b.parentId : ids.get(b.parentId!)!,
      head: map(b.head),
      tail: map(b.tail),
    };
  });
}

/** Removes a bone; its children are re-attached to its parent. */
export function removeBone(bones: BoneData[], id: string): BoneData[] {
  const target = bones.find((b) => b.id === id);
  if (!target) return bones;
  return bones.filter((b) => b.id !== id).map((b) => (b.parentId === id ? { ...b, parentId: target.parentId } : b));
}

/** Moves a joint and keeps joints that were connected to it together. */
export function moveJoint(bones: BoneData[], boneId: string, end: 'head' | 'tail', to: Vec3): BoneData[] {
  const bone = bones.find((b) => b.id === boneId);
  if (!bone) return bones;
  const from = bone[end];
  const same = (a: Vec3) => v3(a).distanceTo(v3(from)) < 1e-5;
  return bones.map((b) => {
    const connected =
      b.id === boneId ||
      (end === 'tail' && b.parentId === boneId) ||
      (end === 'head' && (b.id === bone.parentId || b.parentId === bone.parentId));
    if (!connected) return b;
    const head = same(b.head) && (b.id !== boneId || end === 'head') ? to : b.head;
    const tail = same(b.tail) && (b.id !== boneId || end === 'tail') ? to : b.tail;
    return head === b.head && tail === b.tail ? b : { ...b, head, tail };
  });
}
