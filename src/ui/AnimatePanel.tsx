import { useState } from 'react';
import { Footprints } from 'lucide-react';
import { LIMB_SLOTS, type Ease, type LimbSlot } from '../core/types';
import { runGait, runPosePreset, runPreset, setKeyEase } from '../animation/actions';
import { defaultGait, type GaitKind, type PresetName } from '../animation/gait';
import { autoDetectLegs } from '../rig/actions';
import { state, useStore } from '../state/store';
import { Section, Segmented, Select, Slider, TextField, Toggle } from './controls';
import { BoneList, BonePoseSettings } from './BoneInspector';

const LABELS: Record<LimbSlot, string> = {
  frontLeft: 'Front left', middleLeft: 'Middle left', rearLeft: 'Rear left',
  frontRight: 'Front right', middleRight: 'Middle right', rearRight: 'Rear right',
};
const PRESETS: [PresetName, string][] = [
  ['walk', 'Walk'], ['run', 'Run'], ['crawl', 'Crawl'], ['fly', 'Fly'],
  ['idle', 'Idle'], ['turn', 'Turn'], ['jump', 'Jump'], ['mechanical', 'Mechanical'],
];

function Walking() {
  const bones = useStore((s) => s.doc.rig.bones);
  const legs = useStore((s) => s.doc.rig.legs);
  const duration = useStore((s) => s.doc.animation.duration);
  const [kind, setKind] = useState<GaitKind>('walk');
  const [params, setParams] = useState(defaultGait('walk', 4));
  const set = (patch: Partial<typeof params>) => setParams({ ...params, ...patch });
  const options: [string, string][] = [['', '—'], ...bones.filter((b) => b.parentId).map((b) => [b.id, b.name] as [string, string])];
  return (
    <Section title="Walking assistant" open={false}>
      <p className="hint">Six legs walk with an alternating tripod gait. Four or two legs work too.</p>
      <button className="wide" disabled={!bones.length} onClick={autoDetectLegs}>Auto-detect legs</button>
      {LIMB_SLOTS.map((slot) => (
        <Select
          key={slot} label={LABELS[slot]} value={legs[slot] ?? ''} options={options} title="Choose the first (hip) bone of this leg"
          onChange={(v) => state().edit((d) => ({ rig: { ...d.rig, legs: { ...d.rig.legs, [slot]: v || undefined } } }))}
        />
      ))}
      <Select<GaitKind> label="Style" value={kind} options={[['walk', 'Walk'], ['run', 'Run'], ['crawl', 'Crawl']]}
        onChange={(k) => { setKind(k); setParams({ ...defaultGait(k, duration), heading: params.heading }); }} />
      <Slider label="Seconds per step" min={0.25} max={3} value={params.cycleTime} onChange={(cycleTime) => set({ cycleTime })} title="Lower is faster" />
      <Slider label="Step length" min={0.05} max={0.7} value={params.stepLength} onChange={(stepLength) => set({ stepLength })} />
      <Slider label="Step height" min={0} max={0.5} value={params.stepHeight} onChange={(stepHeight) => set({ stepHeight })} />
      <Slider label="Body bob" min={0} max={0.15} step={0.005} digits={3} value={params.bodyBob} onChange={(bodyBob) => set({ bodyBob })} />
      <Slider label="Leg amplitude" min={0.2} max={2} value={params.amplitude} onChange={(amplitude) => set({ amplitude })} />
      <Slider label="Direction °" min={-180} max={180} step={5} digits={0} value={params.heading} onChange={(heading) => set({ heading })} />
      <button className="wide primary" onClick={() => runGait({ ...params, kind, duration })}>
        <Footprints size={15} /> Generate walking animation
      </button>
      <p className="hint">The result is ordinary keyframes that you can edit. It replaces the current bone keyframes (Undo restores them).</p>
    </Section>
  );
}

export function SelectedKey() {
  const key = useStore((s) => s.ui.selectedKey);
  const anim = useStore((s) => s.doc.animation);
  const props = useStore((s) => s.doc.props);
  if (!key) return null;
  const list = key.track.startsWith('prop:') ? props.find((p) => p.id === key.track.slice(5))?.keys ?? [] : key.track === 'model' ? anim.modelKeys : key.track === 'camera' ? anim.cameraKeys : key.track === 'all' ? Object.values(anim.tracks).flat() : anim.tracks[key.track] ?? [];
  const hit = list.find((k) => Math.abs(k.time - key.time) < 1 / 120);
  if (!hit) return null;
  const bezier = hit.bezier ?? [0.42, 0, 0.58, 1];
  return (
    <Section title={`Keyframe at ${key.time.toFixed(2)} s`}>
      <Select<Ease>
        label="Motion to next key" value={hit.ease}
        options={[['smooth', 'Smooth'], ['linear', 'Linear'], ['easeIn', 'Ease in'], ['easeOut', 'Ease out'], ['bezier', 'Bezier curve']]}
        onChange={(ease) => setKeyEase(key.track, key.time, ease)}
      />
      {hit.ease === 'bezier' && ['X1', 'Y1', 'X2', 'Y2'].map((n, i) => (
        <Slider key={n} label={n} min={i % 2 ? -0.5 : 0} max={i % 2 ? 1.5 : 1} value={bezier[i]}
          onChange={(v) => {
            const next = [...bezier] as [number, number, number, number];
            next[i] = v;
            setKeyEase(key.track, key.time, 'bezier', next);
          }} />
      ))}
    </Section>
  );
}

export function TravelSection() {
  const anim = useStore((s) => s.doc.animation);
  const travel = (patch: Partial<typeof anim.travel>) =>
    state().edit((d) => ({ animation: { ...d.animation, travel: { ...d.animation.travel, ...patch } } }), 'travel');
  return (
    <Section title="Travel across the ground" open={false}>
      <Toggle label="Move the model forward" checked={anim.travel.enabled} onChange={(enabled) => travel({ enabled })} />
      <TextField label="Speed (units/s)" type="number" value={String(anim.travel.speed)} onCommit={(v) => Number.isFinite(Number(v)) && travel({ speed: Number(v) })} />
      <Slider label="Direction °" min={-180} max={180} step={5} digits={0} value={anim.travel.heading} onChange={(heading) => travel({ heading })} />
    </Section>
  );
}

export function AnimatePanel() {
  const ui = useStore((s) => s.ui);
  const bones = useStore((s) => s.doc.rig.bones.length);
  const set = state().setUI;
  if (!bones) {
    return (
      <div className="pad">
        <p>This model has no bones yet.</p>
        <button className="primary wide" onClick={() => state().setMode('rig')}>Open Rig mode</button>
      </div>
    );
  }
  return (
    <>
      <Section title="Pose">
        <p className="hint">1. Pose the bones. 2. Add keyframe. 3. Move the playhead. 4. Pose again and add another. 5. Play.</p>
        <Segmented value={ui.drag} onChange={(drag) => set({ drag })}
          options={[['ik', 'Reach (IK)', 'Drag a bone end and the whole limb follows'], ['fk', 'Rotate (FK)', 'Drag a bone to turn only that joint']]} />
        <Segmented value={ui.gizmo} onChange={(gizmo) => set({ gizmo })}
          options={[['rotate', 'Rotate rings'], ['translate', 'Move arrows'], ['none', 'No gizmo']]} />
        <Toggle label="Auto-key: save every change" checked={ui.autoKey} onChange={(autoKey) => set({ autoKey })} />
        <Select label="Add keyframe saves" value={ui.keyScope} options={[['all', 'Whole skeleton'], ['selected', 'Selected bone only']]} onChange={(keyScope) => set({ keyScope })} />
      </Section>
      <BonePoseSettings />
      <SelectedKey />
      <Section title="Pose presets" open={false}>
        <div className="grid">
          <button onClick={() => runPosePreset('neutral')}>Neutral</button>
          <button onClick={() => runPosePreset('walking')}>Walking</button>
          <button onClick={() => runPosePreset('running')}>Running</button>
          <button onClick={() => runPosePreset('resting')}>Resting</button>
        </div>
        <p className="hint">Any pose you make yourself is a custom pose: add a keyframe to keep it.</p>
      </Section>
      <Section title="Animation presets">
        <div className="grid">
          {PRESETS.map(([id, label]) => <button key={id} onClick={() => runPreset(id)}>{label}</button>)}
        </div>
        <p className="hint">Replaces bone keyframes. “Mechanical” spins the selected bone.</p>
      </Section>
      <Walking />
      <TravelSection />
      <BoneList />
    </>
  );
}
