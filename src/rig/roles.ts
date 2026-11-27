import type { BoneData, BoneRole } from '../core/types';
import { detectLegs, skeletonStats, wingChains } from '../animation/gait';
import type { Basis } from '../animation/basis';
import { chainFromRoot } from './ik';
import { v3 } from './skeleton';

export const ROLES: [BoneRole, string][] = [
  ['body', 'Body'], ['head', 'Head'], ['abdomen', 'Abdomen'], ['tail', 'Tail'],
  ['antenna', 'Antenna'], ['wing', 'Wing'], ['leg', 'Leg'], ['other', 'Other'],
];
export const ROLE_COLORS: Record<BoneRole, string> = {
  body: '#4fd1c5', head: '#f6ad55', abdomen: '#f687b3', tail: '#d6bcfa',
  antenna: '#faf089', wing: '#90cdf4', leg: '#8b9dff', other: '#a0aec0',
};

const NAMES: [BoneRole, RegExp][] = [
  ['antenna', /antenn|scape|funicul|feeler/i],
  ['wing', /wing|szárny|elytra/i],
  ['leg', /leg|coxa|femur|tibia|tarsus|claw|láb/i],
  ['head', /head|skull|fej|mandible|neck/i],
  ['abdomen', /abdomen|gaster|potroh|petiole/i],
  ['tail', /tail|farok|stinger|cercus/i],
  ['body', /thorax|torso|body|spine|chest|törzs|root|pelvis/i],
];

/** Best-effort guess of every bone's body part from its name, shape and position. */
export function guessRoles(bones: BoneData[], basis: Basis): Map<string, BoneRole> {
  const out = new Map<string, BoneRole>();
  const byId = new Map(bones.map((b) => [b.id, b]));
  const legHips = new Set(Object.values(detectLegs(bones, basis)));
  const wings = new Set(wingChains({ bones, front: '+z', legs: {} }, basis).flatMap((w) => w.chain.map((b) => b.id)));
  const { center } = skeletonStats(bones, basis);
  const inherit = (b: BoneData): BoneRole | undefined => {
    for (let p = byId.get(b.parentId ?? ''); p; p = byId.get(p.parentId ?? '')) {
      const r = out.get(p.id);
      if (r === 'leg' || r === 'antenna' || r === 'wing' || r === 'head' || r === 'abdomen' || r === 'tail') return r === 'head' ? undefined : r;
    }
  };
  for (const bone of bones) {
    const hit = NAMES.find(([, re]) => re.test(bone.name));
    if (hit) { out.set(bone.id, hit[0]); continue; }
    if (wings.has(bone.id)) { out.set(bone.id, 'wing'); continue; }
    if (legHips.has(bone.id)) { out.set(bone.id, 'leg'); continue; }
    const parentRole = out.get(bone.parentId ?? '');
    const kept = parentRole && ['leg', 'antenna', 'wing', 'tail', 'abdomen'].includes(parentRole) ? parentRole : inherit(bone);
    if (kept) { out.set(bone.id, kept); continue; }
    const along = v3(bone.head).sub(center).dot(basis.forward);
    out.set(bone.id, bone.parentId ? (along > 0 ? 'head' : along < -0.15 ? 'abdomen' : 'body') : 'body');
  }
  // Chains that start under a head bone are antennae.
  for (const bone of bones) {
    if (out.get(bone.id) === 'head' && byId.get(bone.parentId ?? '') && out.get(bone.parentId!) === 'head' && v3(bone.tail).sub(v3(bone.head)).length() > 0) {
      const tip = chainFromRoot(bones, bone.id).length;
      if (tip >= 2 && Math.abs(v3(bone.head).sub(center).dot(basis.right)) > 0.03) out.set(bone.id, 'antenna');
    }
  }
  return out;
}
