import { useState } from 'react';
import { Route } from 'lucide-react';
import { addModelKey, applyMotion, clearModelKeys, defaultMotion, eulerDegrees, motionTarget, patchPlacement, placementNow, targetKeys, type MotionParams } from '../animation/motion';
import type { Quat } from '../core/types';
import { Quaternion, Euler } from 'three';
import { propName, state, useStore } from '../state/store';
import { Section, Select, Slider, Toggle } from './controls';
import { SelectedKey, TravelSection } from './AnimatePanel';

const rad = Math.PI / 180;

/** Show the chosen object only between two times; it disappears (or appears) at the set second. */
function VisibilitySection() {
  useStore((s) => s.ui.motionTarget);
  const target = motionTarget();
  const duration = useStore((s) => s.doc.animation.duration);
  const vis = useStore((s) => (target === 'model' ? s.doc.model.visible : s.doc.props.find((p) => p.id === target)?.visible));
  const set = (v: { from: number; until: number } | undefined) => state().edit((d) => (target === 'model'
    ? { model: { ...d.model, visible: v } }
    : { props: d.props.map((p) => (p.id === target ? { ...p, visible: v } : p)) }), 'visible');
  const v = vis ?? { from: 0, until: duration };
  return (
    <Section title="Show only for a time (appear / disappear)">
      <p className="hint">The chosen object is visible only between these seconds (in playback and export). Works for the main model and for added objects.</p>
      <Slider label="Appears at (s)" min={0} max={duration} step={0.1} digits={1} value={v.from} onChange={(from) => set({ ...v, from })} />
      <Slider label="Disappears at (s)" min={0} max={duration} step={0.1} digits={1} value={v.until} onChange={(until) => set({ ...v, until })} />
      {vis && <button className="danger" onClick={() => set(undefined)}>Always show</button>}
    </Section>
  );
}

/** Limit how long an added object (for example a diatom) moves: it waits at the start and stops after the end time. */
function MovingSection() {
  useStore((s) => s.ui.motionTarget);
  const target = motionTarget();
  const duration = useStore((s) => s.doc.animation.duration);
  const moving = useStore((s) => s.doc.props.find((p) => p.id === target)?.moving);
  if (target === 'model') return null;
  const set = (v: { from: number; until: number } | undefined) => state().edit((d) => ({ props: d.props.map((p) => (p.id === target ? { ...p, moving: v } : p)) }), 'moving');
  const v = moving ?? { from: 0, until: duration };
  return (
    <Section title="Move only for a time (start / stop)">
      <p className="hint">The chosen object follows its motion only between these seconds. Before the start it waits in its first pose; after the end it stays where it stopped (it keeps its cilia and other body movement only while moving). The object stays visible.</p>
      <Slider label="Starts moving (s)" min={0} max={duration} step={0.1} digits={1} value={v.from} onChange={(from) => set({ ...v, from: Math.min(from, v.until) })} />
      <Slider label="Stops moving (s)" min={0} max={duration} step={0.1} digits={1} value={v.until} onChange={(until) => set({ ...v, until: Math.max(until, v.from) })} />
      {moving && <button className="danger" onClick={() => set(undefined)}>Move the whole time</button>}
    </Section>
  );
}

function FadeSection() {
  const fade = useStore((s) => s.doc.animation.fade);
  const materials = useStore((s) => s.model?.data.materials);
  const count = materials?.length ?? 0;
  const names = (materials ?? []).map((m) => m.name || '');
  const duration = useStore((s) => s.doc.animation.duration);
  if (!count) return null;
  const f = fade ?? { material: 0, start: 0, end: Math.min(2, duration), from: 1, to: 0 };
  const set = (patch: Partial<typeof f>) => state().edit((d) => ({ animation: { ...d.animation, fade: { ...f, ...patch } } }), 'fade');
  return (
    <Section title="Fade a material (peel the coating)">
      <p className="hint">Make one material, for example the coating on a stone, fade out while the animation plays. Use it with the toothbrush motion.</p>
      <Select<string> label="Material" value={String(f.material)} options={names.map((n, i) => [String(i), n || `Material ${i + 1}`] as [string, string])} onChange={(v) => set({ material: Number(v) })} />
      <Slider label="Start (s)" min={0} max={duration} value={f.start} onChange={(start) => set({ start })} />
      <Slider label="End (s)" min={0} max={duration} value={f.end} onChange={(end) => set({ end })} />
      <Slider label="Opacity at start" min={0} max={1} value={f.from} onChange={(from) => set({ from })} />
      <Slider label="Opacity at end" min={0} max={1} value={f.to} onChange={(to) => set({ to })} />
      {fade && <button className="danger" onClick={() => state().edit((d) => ({ animation: { ...d.animation, fade: undefined } }))}>Remove fade</button>}
    </Section>
  );
}

export function MotionPanel() {
  useStore((s) => s.ui.time);
  useStore((s) => s.doc.animation.modelKeys);
  useStore((s) => s.doc.model);
  const props = useStore((s) => s.doc.props);
  const assets = useStore((s) => s.assets);
  useStore((s) => s.ui.motionTarget);
  const target = motionTarget();
  const keys = targetKeys(target).length;
  const targets: [string, string][] = [
    ['model', 'Main model'],
    ...props.map((p, i) => [p.id, `${i + 1}. ${propName(p, assets)}`] as [string, string]),
  ];
  const autoGround = useStore((s) => s.doc.model.autoGround);
  const [m, setM] = useState<MotionParams>(defaultMotion());
  const set = (patch: Partial<MotionParams>) => setM({ ...m, ...patch });
  const p = placementNow();
  const deg = eulerDegrees(p.rotation);
  const rotate = (i: number, v: number) => {
    const d = [...deg];
    d[i] = v;
    const q = new Quaternion().setFromEuler(new Euler(d[0] * rad, d[1] * rad, d[2] * rad, 'XYZ'));
    patchPlacement({ rotation: [q.x, q.y, q.z, q.w] as Quat }, true);
  };
  const move = (i: number, v: number) => {
    const next = [...p.position] as [number, number, number];
    next[i] = v;
    patchPlacement({ position: next }, true);
  };
  return (
    <>
      <Section title="What to move">
        <Select label="Object" value={target} options={targets} onChange={(motionTarget) => state().setUI({ motionTarget, selectedKey: null })} />
        {!props.length && <p className="hint">To move a second object (for example a toothbrush), add it in the Assets tab with “Add to scene”. It will appear in this list.</p>}
      </Section>
      <Section title={target === 'model' ? 'Move and rotate the whole model' : 'Move and rotate this object'}>
        <p className="hint">No bones needed. Each change at the playhead becomes a keyframe, and the model glides smoothly between them. You can also drag the model in the viewport to turn it.</p>
        {(['X', 'Y', 'Z'] as const).map((n, i) => (
          <Slider key={n} label={`Rotate ${n}`} min={-180} max={180} step={1} digits={0} value={deg[i]} onChange={(v) => rotate(i, v)} />
        ))}
        {(['X', 'Y', 'Z'] as const).map((n, i) => (
          <Slider key={n} label={`Move ${n}`} min={-30} max={30} value={p.position[i]} onChange={(v) => move(i, v)} />
        ))}
        <Slider label="Scale" min={0.05} max={10} value={p.scale} onChange={(scale) => patchPlacement({ scale }, true)} />
        {target === 'model' && <Toggle label="Keep on the ground" checked={autoGround} onChange={(v) => state().edit((d) => ({ model: { ...d.model, autoGround: v } }))} />}
        <div className="row">
          <button onClick={addModelKey}>Add keyframe here</button>
          <button className="danger" disabled={!keys} onClick={clearModelKeys}>Clear motion ({keys})</button>
        </div>
      </Section>
      <SelectedKey />
      <Section title="Glide and spin generator">
        <Select<MotionParams['pattern']>
          label="Movement" value={m.pattern}
          options={[['none', 'None (spin only)'], ['steady', 'Steady glide'], ['stopgo', 'Stop and go (diatom-like)'], ['backforth', 'Back and forth']]}
          onChange={(pattern) => set({ pattern })}
        />
        {m.pattern !== 'none' && (
          <>
            <Slider label="Speed (units/s)" min={0.02} max={2} value={m.speed} onChange={(speed) => set({ speed })} title="In the microscope scene 1 unit is 10 µm" />
            <Slider label="Direction °" min={-180} max={180} step={5} digits={0} value={m.heading} onChange={(heading) => set({ heading })} />
            <Slider label="Turning °/s" min={-45} max={45} step={1} digits={0} value={m.curve} onChange={(curve) => set({ curve })} />
            <Slider label="Wobble °" min={0} max={30} step={1} digits={0} value={m.wobble} onChange={(wobble) => set({ wobble })} />
            <Slider label="Cycle seconds" min={0.5} max={10} value={m.period} onChange={(period) => set({ period })} />
            <Toggle label="Face the direction of travel" checked={m.follow} onChange={(follow) => set({ follow })} />
          </>
        )}
        <Slider label="Spin about vertical (turns)" min={-4} max={4} step={0.25} value={m.spinY} onChange={(spinY) => set({ spinY })} />
        <Slider label="Roll over front-back (turns)" min={-4} max={4} step={0.25} value={m.spinX} onChange={(spinX) => set({ spinX })} />
        <Slider label="Tumble sideways (turns)" min={-4} max={4} step={0.25} value={m.spinZ} onChange={(spinZ) => set({ spinZ })} />
        <button className="wide primary" onClick={() => applyMotion(m)}><Route size={15} /> Generate motion</button>
        <p className="hint">Creates ordinary model keyframes over the whole animation length. Undo restores the previous motion.</p>
      </Section>
      <VisibilitySection />
      <MovingSection />
      <FadeSection />
      <TravelSection />
    </>
  );
}
