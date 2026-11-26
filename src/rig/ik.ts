import { Matrix4, Quaternion, Vector3 } from 'three';
import type { BoneData, Pose } from '../core/types';
import { childrenOf, computeDeltas, localMatrix, poseOf, rotationOf, v3 } from './skeleton';

/** The limb a bone belongs to: walk up while the parent has a single child and is not a root. */
export function limbChain(bones: BoneData[], tipId: string): BoneData[] {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const chain: BoneData[] = [];
  let b = byId.get(tipId);
  while (b) {
    chain.unshift(b);
    const parent = b.parentId ? byId.get(b.parentId) : undefined;
    if (!parent || !parent.parentId || childrenOf(bones, parent.id).length > 1) break;
    if (chain.length >= 8) break;
    b = parent;
  }
  return chain;
}

/** Follows the longest line of descendants from a bone down to the limb tip. */
export function chainFromRoot(bones: BoneData[], rootId: string): BoneData[] {
  const root = bones.find((b) => b.id === rootId);
  if (!root) return [];
  const longest = (b: BoneData, seen: Set<string>): BoneData[] => {
    let best: BoneData[] = [];
    for (const c of childrenOf(bones, b.id)) {
      if (seen.has(c.id)) continue;
      const path = longest(c, new Set([...seen, c.id]));
      if (path.length > best.length) best = path;
    }
    return [b, ...best];
  };
  return longest(root, new Set([root.id]));
}

/**
 * Cyclic coordinate descent: rotates the bones in `chain` (root first) so that the tail of the
 * last bone reaches `target` (model space). Returns a new pose.
 */
export function solveIK(
  bones: BoneData[],
  pose: Pose,
  chain: BoneData[],
  target: Vector3,
  iterations = 24,
  tolerance = 1e-4,
): Pose {
  if (!chain.length) return pose;
  const next: Pose = { ...pose };
  for (const b of chain) next[b.id] = { ...poseOf(pose, b.id) };
  const deltas = computeDeltas(bones, next);
  const base = chain[0].parentId ? (deltas.get(chain[0].parentId)?.clone() ?? new Matrix4()) : new Matrix4();
  const tip = chain[chain.length - 1];
  const world: Matrix4[] = chain.map(() => new Matrix4());

  const update = (from: number) => {
    for (let i = from; i < chain.length; i++) {
      localMatrix(chain[i], next[chain[i].id], world[i]).premultiply(i === 0 ? base : world[i - 1]);
    }
  };
  update(0);

  for (let it = 0; it < iterations; it++) {
    for (let i = chain.length - 1; i >= 0; i--) {
      const effector = v3(tip.tail).applyMatrix4(world[chain.length - 1]);
      if (effector.distanceTo(target) < tolerance) return next;
      const joint = v3(chain[i].head).applyMatrix4(world[i]);
      const a = effector.sub(joint);
      const b = target.clone().sub(joint);
      if (a.lengthSq() < 1e-12 || b.lengthSq() < 1e-12) continue;
      const turn = new Quaternion().setFromUnitVectors(a.normalize(), b.normalize());
      const parentRot = rotationOf(i === 0 ? base : world[i - 1]);
      const local = parentRot.clone().invert().multiply(turn).multiply(parentRot);
      const r = local.multiply(new Quaternion(...next[chain[i].id].r)).normalize();
      next[chain[i].id] = { ...next[chain[i].id], r: [r.x, r.y, r.z, r.w] };
      update(i);
    }
  }
  return next;
}
