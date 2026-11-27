import { Euler, Quaternion } from 'three';
import type { BonePose, BoneRole, Vec3 } from '../core/types';
import { applyPose, currentPose } from '../animation/actions';
import { addBone, deleteBones, duplicateChain, mirrorChain, nameAsInsectLeg, setParent, setRole, autoDetectRoles, updateBone } from '../rig/actions';
import { ROLES, ROLE_COLORS } from '../rig/roles';
import { arr, canSetParent, descendantsOf, restPose, v3 } from '../rig/skeleton';
import { state, useStore } from '../state/store';
import { Section, Select, Slider, TextField } from './controls';

export function BoneList() {
  const bones = useStore((s) => s.doc.rig.bones);
  const selected = useStore((s) => s.ui.selectedBone);
  const rows: { id: string; name: string; depth: number; role?: BoneRole }[] = [];
  const visit = (parent: string | null, depth: number) => {
    for (const b of bones.filter((x) => x.parentId === parent)) {
      rows.push({ id: b.id, name: b.name, depth, role: b.role });
      visit(b.id, depth + 1);
    }
  };
  visit(null, 0);
  return (
    <Section title={`Bones (${bones.length})`}>
      {!bones.length && <p className="hint">No bones yet.</p>}
      <div className="bone-list">
        {rows.map((r) => (
          <button key={r.id} className={r.id === selected ? 'on' : ''} style={{ paddingLeft: 8 + r.depth * 12 }} onClick={() => state().setUI({ selectedBone: r.id })}>
            {r.role && <i className="dot" style={{ background: ROLE_COLORS[r.role] }} />}{r.name}{r.role ? <small> · {r.role}</small> : null}
          </button>
        ))}
      </div>
    </Section>
  );
}

export function RoleButtons({ id, role }: { id: string; role?: BoneRole }) {
  const chain = useStore((s) => s.ui.roleChain ?? true);
  return (
    <div className="roles">
      <span className="hint">Body part</span>
      <div className="row">
        {ROLES.map(([r, label]) => (
          <button key={r} className={role === r ? 'on' : ''} style={{ borderColor: ROLE_COLORS[r] }} onClick={() => setRole(id, r, chain)}>{label}</button>
        ))}
      </div>
      <label className="check"><input type="checkbox" checked={chain} onChange={(e) => state().setUI({ roleChain: e.target.checked })} /> Apply to the whole chain below</label>
      <button className="wide" onClick={autoDetectRoles}>Auto-detect body parts</button>
    </div>
  );
}

export function BoneRigSettings() {
  const bones = useStore((s) => s.doc.rig.bones);
  const id = useStore((s) => s.ui.selectedBone);
  const bone = bones.find((b) => b.id === id);
  if (!bone) return null;
  const parents: [string, string][] = [['', '— none —'], ...bones.filter((b) => canSetParent(bones, bone.id, b.id)).map((b) => [b.id, b.name] as [string, string])];
  return (
    <Section title="Selected bone">
      <RoleButtons id={bone.id} role={bone.role} />
      <TextField label="Name" value={bone.name} onCommit={(name) => updateBone(bone.id, { name })} />
      <Select label="Parent" value={bone.parentId ?? ''} options={parents} onChange={(p) => setParent(bone.id, p || null)} />
      <Slider label="Influence radius" min={0.2} max={5} value={bone.radius} onChange={(radius) => updateBone(bone.id, { radius }, 'radius')} title="How far from the bone the mesh follows it" />
      <Slider label="Weight strength" min={0.1} max={3} value={bone.strength} onChange={(strength) => updateBone(bone.id, { strength }, 'strength')} />
      <div className="row">
        <button
          title="Add a bone continuing from the end of this one"
          onClick={() => {
            const tail = v3(bone.tail);
            addBone(bone.tail, arr(tail.clone().add(tail.clone().sub(v3(bone.head)).multiplyScalar(0.7))), bone.id);
          }}
        >Add child</button>
        <button onClick={() => mirrorChain(bone.id)} title="Copy this bone and its children to the other side">Mirror chain</button>
        <button onClick={() => duplicateChain(bone.id)} title="Copy this chain further back, for rows of similar limbs">Duplicate chain</button>
        <button onClick={() => nameAsInsectLeg(bone.id)} title="Name this chain Coxa, Femur, Tibia, Tarsus">Name as leg</button>
        <button className="danger" onClick={() => deleteBones([bone.id])}>Delete bone</button>
        <button className="danger" onClick={() => deleteBones([bone.id, ...descendantsOf(bones, bone.id).map((b) => b.id)])}>Delete chain</button>
      </div>
    </Section>
  );
}

export function BonePoseSettings() {
  const bones = useStore((s) => s.doc.rig.bones);
  const id = useStore((s) => s.ui.selectedBone);
  // Re-render whenever the displayed pose can have changed.
  useStore((s) => s.ui.time);
  useStore((s) => s.ui.edits);
  useStore((s) => s.doc.animation);
  const bone = bones.find((b) => b.id === id);
  if (!bone) return <p className="hint pad">Click a bone in the viewport to pose it.</p>;
  const pose: BonePose = currentPose()[bone.id] ?? restPose();
  const e = new Euler().setFromQuaternion(new Quaternion(...pose.r));
  const degrees = [e.x, e.y, e.z].map((v) => (v * 180) / Math.PI);
  const rotate = (i: number, v: number) => {
    const next = [...degrees];
    next[i] = v;
    const q = new Quaternion().setFromEuler(new Euler(...(next.map((d) => (d * Math.PI) / 180) as Vec3)));
    applyPose({ [bone.id]: { ...pose, r: [q.x, q.y, q.z, q.w] } });
  };
  const move = (i: number, v: number) => {
    const t = [...pose.t] as Vec3;
    t[i] = v;
    applyPose({ [bone.id]: { ...pose, t } });
  };
  return (
    <Section title={`Pose: ${bone.name}`}>
      {['X', 'Y', 'Z'].map((n, i) => (
        <Slider key={n} label={`Rotate ${n}`} min={-180} max={180} step={1} digits={0} value={degrees[i]} onChange={(v) => rotate(i, v)} />
      ))}
      {['X', 'Y', 'Z'].map((n, i) => (
        <Slider key={n} label={`Move ${n}`} min={-1} max={1} value={pose.t[i]} onChange={(v) => move(i, v)} />
      ))}
      <Slider label="Scale" min={0.2} max={3} value={pose.s} onChange={(s) => applyPose({ [bone.id]: { ...pose, s } })} />
      <button className="wide" onClick={() => applyPose({ [bone.id]: restPose() })}>Reset this bone</button>
    </Section>
  );
}
