import type { BoneData, BoneRole, ProjectDoc, Vec3 } from '../core/types';
import { modelBasis } from '../animation/basis';
import { detectLegs, legsFromRoles } from '../animation/gait';
import { guessRoles } from './roles';
import { state } from '../state/store';
import { canSetParent, copyChain, descendantsOf, makeBone, moveJoint, nextBoneName, removeBone, v3 } from './skeleton';
import { chainFromRoot } from './ik';

/** The model's left/right axis and mirror plane, in model space. */
export function mirrorPlane(): { axis: 0 | 2; center: number } {
  const { doc } = state();
  const right = modelBasis(doc.rig.front, doc.model.rotation).right;
  const axis: 0 | 2 = Math.abs(right.x) >= Math.abs(right.z) ? 0 : 2;
  // Imported models are centred on the origin in model space.
  return { axis, center: 0 };
}

const setBones = (bones: BoneData[], extra: Partial<ProjectDoc['rig']> = {}, merge?: string) =>
  state().edit((doc) => ({ rig: { ...doc.rig, ...extra, bones } }), merge);

export function addBone(head: Vec3, tail: Vec3, parentId: string | null): string | null {
  const { doc, ui, setUI } = state();
  if (v3(head).distanceTo(v3(tail)) < 1e-3) return null;
  const bones = doc.rig.bones;
  const side = (() => {
    const b = modelBasis(doc.rig.front, doc.model.rotation);
    const s = v3(tail).add(v3(head)).dot(b.right) / 2;
    return Math.abs(s) < 0.06 ? '' : s > 0 ? ' R' : ' L';
  })();
  let name = nextBoneName(bones);
  if (ui.symmetry && side) name += side;
  const bone = makeBone({ name, parentId, head, tail });
  const added = [bone];
  if (ui.symmetry) {
    const { axis, center } = mirrorPlane();
    if (Math.abs((head[axis] + tail[axis]) / 2 - center) > 0.04) {
      const flip = (p: Vec3) => p.map((v, i) => (i === axis ? 2 * center - v : v)) as Vec3;
      const parent = bones.find((b) => b.id === parentId);
      // Attach the twin to the twin of the parent when one exists, otherwise to the shared body bone.
      const twin = parent && bones.find((b) => v3(b.head).distanceTo(v3(flip(parent.head))) < 0.03 && v3(b.tail).distanceTo(v3(flip(parent.tail))) < 0.03);
      added.push(makeBone({
        name: side ? name.replace(/ (L|R)$/, side === ' L' ? ' R' : ' L') : `${name} (mirror)`,
        parentId: twin?.id ?? parentId,
        head: flip(head),
        tail: flip(tail),
      }));
    }
  }
  setBones([...bones, ...added]);
  setUI({ selectedBone: bone.id });
  return bone.id;
}

export function updateBone(id: string, patch: Partial<BoneData>, merge?: string) {
  const { doc } = state();
  setBones(doc.rig.bones.map((b) => (b.id === id ? { ...b, ...patch } : b)), {}, merge);
}

export function setParent(id: string, parentId: string | null) {
  const { doc, notify } = state();
  if (!canSetParent(doc.rig.bones, id, parentId)) return notify('A bone cannot be attached to itself or to its own child.', 'warn');
  updateBone(id, { parentId });
}

export function dragJoint(id: string, end: 'head' | 'tail', to: Vec3) {
  setBones(moveJoint(state().doc.rig.bones, id, end, to));
}

/** Removes bones together with everything that refers to them. */
export function deleteBones(ids: string[]) {
  const { edit, setUI } = state();
  edit((doc) => {
    const bones = ids.reduce(removeBone, doc.rig.bones);
    const tracks = { ...doc.animation.tracks };
    ids.forEach((id) => delete tracks[id]);
    const legs = Object.fromEntries(Object.entries(doc.rig.legs).filter(([, v]) => !ids.includes(v!)));
    return {
      rig: { ...doc.rig, bones, legs },
      animation: { ...doc.animation, tracks },
      skin: { ...doc.skin, paint: doc.skin.paint.filter((p) => !ids.includes(p.boneId)) },
    };
  });
  setUI({ selectedBone: null, edits: {} });
}

export function mirrorChain(id: string) {
  const { doc, setUI, notify } = state();
  const { axis, center } = mirrorPlane();
  const copy = copyChain(doc.rig.bones, id, { mirrorAxis: axis, center });
  const exists = copy.every((c) => doc.rig.bones.some((b) => v3(b.head).distanceTo(v3(c.head)) < 0.02 && v3(b.tail).distanceTo(v3(c.tail)) < 0.02));
  if (exists) return notify('A matching chain already exists on that side.', 'warn');
  setBones([...doc.rig.bones, ...copy]);
  setUI({ selectedBone: copy[0].id });
}

/** Mirrors every chain that lies on one side and has no counterpart. */
export function mirrorSkeleton() {
  const { doc, notify } = state();
  const { axis, center } = mirrorPlane();
  let bones = doc.rig.bones;
  const offAxis = (b: BoneData) => Math.abs(b.tail[axis] - center) > 0.04;
  const flip = (p: Vec3) => p.map((v, i) => (i === axis ? 2 * center - v : v)) as Vec3;
  const twinOf = (b: BoneData) => bones.find((o) => o.id !== b.id && v3(o.head).distanceTo(v3(flip(b.head))) < 0.03 && v3(o.tail).distanceTo(v3(flip(b.tail))) < 0.03);
  const starts = doc.rig.bones.filter((b) => {
    const parent = doc.rig.bones.find((p) => p.id === b.parentId);
    return offAxis(b) && (!parent || !offAxis(parent));
  });
  let added = 0;
  for (const start of starts) {
    if (twinOf(start)) continue;
    const copy = copyChain(bones, start.id, { mirrorAxis: axis, center });
    bones = [...bones, ...copy];
    added += copy.length;
  }
  if (!added) return notify('Nothing to mirror: draw bones on one side first.', 'warn');
  setBones(bones);
  notify(`Mirrored ${added} bone(s).`);
}

/** Copies a chain, shifted toward the back of the model, to build rows of similar limbs. */
export function duplicateChain(id: string) {
  const { doc, setUI } = state();
  const back = modelBasis(doc.rig.front, doc.model.rotation).forward.multiplyScalar(-0.25);
  const copy = copyChain(doc.rig.bones, id, { offset: [back.x, back.y, back.z] });
  setBones([...doc.rig.bones, ...copy]);
  setUI({ selectedBone: copy[0]?.id ?? null });
}

export function nameAsInsectLeg(id: string) {
  const { doc, notify } = state();
  const chain = chainFromRoot(doc.rig.bones, id);
  const names = ['Coxa', 'Femur', 'Tibia', 'Tarsus'];
  const offset = chain.length === 3 ? 1 : 0;
  const suffix = doc.rig.bones.find((b) => b.id === id)!.name.match(/ (L|R)$/)?.[0] ?? '';
  const used = (n: string) => doc.rig.bones.some((b) => b.name === n && !chain.includes(b));
  let k = 1;
  const tag = () => (k > 1 ? ` ${k}` : '');
  while (names.some((n) => used(n + tag() + suffix))) k++;
  setBones(doc.rig.bones.map((b) => {
    const i = chain.findIndex((c) => c.id === b.id);
    return i >= 0 && i + offset < names.length ? { ...b, name: names[i + offset] + tag() + suffix } : b;
  }));
  notify('Named the chain as an insect leg.');
}

export function autoDetectLegs() {
  const { doc, edit, notify } = state();
  const legs = detectLegs(doc.rig.bones, modelBasis(doc.rig.front, doc.model.rotation));
  const n = Object.keys(legs).length;
  if (!n) return notify('No legs found. Check the front direction, or assign the legs manually.', 'warn');
  edit((d) => ({ rig: { ...d.rig, legs } }));
  notify(`Found ${n} leg(s). Check the assignments below.`);
}

/** Marks a bone (and optionally everything below it) as a body part and refreshes the leg slots. */
export function setRole(id: string, role: BoneRole | undefined, wholeChain = true) {
  const { doc, edit } = state();
  const ids = new Set([id, ...(wholeChain ? descendantsOf(doc.rig.bones, id).map((b) => b.id) : [])]);
  const bones = doc.rig.bones.map((b) => (ids.has(b.id) ? { ...b, role } : b));
  const basis = modelBasis(doc.rig.front, doc.model.rotation);
  const found = legsFromRoles(bones, basis);
  edit((d) => ({ rig: { ...d.rig, bones, legs: Object.keys(found).length ? found : d.rig.legs } }));
}

export function autoDetectRoles() {
  const { doc, edit, notify } = state();
  if (!doc.rig.bones.length) return notify('Draw some bones first.', 'warn');
  const basis = modelBasis(doc.rig.front, doc.model.rotation);
  const guess = guessRoles(doc.rig.bones, basis);
  const bones = doc.rig.bones.map((b) => ({ ...b, role: guess.get(b.id) ?? b.role }));
  const found = legsFromRoles(bones, basis);
  edit((d) => ({ rig: { ...d.rig, bones, legs: Object.keys(found).length ? found : d.rig.legs } }));
  const count = (r: BoneRole) => bones.filter((b) => b.role === r).length;
  notify(`Marked ${count('leg')} leg, ${count('wing')} wing, ${count('antenna')} antenna, ${count('head')} head bones. Check the colours and fix any mistakes.`);
}
