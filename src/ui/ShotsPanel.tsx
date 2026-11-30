import { Trash2 } from 'lucide-react';
import { ENVIRONMENTS, environmentFor, lightingFor } from '../scene/presets';
import { makeShot } from '../scene/shots';
import { state, useStore } from '../state/store';
import { addAssets } from '../project/actions';
import { FileButton, Section, Select, TextField } from './controls';

const options = Object.entries(ENVIRONMENTS).map(([id, p]) => [id, p.label] as [string, string]);

/** Scene changes: from a chosen second on, the video continues in another location. */
export function ShotsPanel() {
  const shots = useStore((s) => s.doc.shots ?? []);
  const assets = useStore((s) => s.assets);
  const images = assets.filter((a) => a.kind === 'image');
  const base = useStore((s) => s.doc.environment.preset);
  const sorted = [...shots].sort((a, b) => a.start - b.start);
  const patch = (id: string, change: Partial<(typeof shots)[number]>) => state().edit((d) => ({ shots: d.shots.map((x) => (x.id === id ? { ...x, ...change } : x)) }));
  const setPreset = (id: string, preset: string) => {
    const p = ENVIRONMENTS[preset];
    if (p) patch(id, { name: p.label, environment: { ...environmentFor(preset), seed: Math.floor(Math.random() * 10000), backgroundImage: state().doc.shots.find((x) => x.id === id)?.environment.backgroundImage ?? null }, lighting: lightingFor(p.lighting), effects: { ...p.effects } });
  };
  return (
    <Section title="Locations (scene changes)">
      <p className="hint">Opening location: <b>{ENVIRONMENTS[base]?.label ?? base}</b> (set it under Environment). Press the button to add a change; its <b>Place</b> list and background image appear below it.</p>
      <button className="primary wide" onClick={() => {
        const { ui, doc } = state();
        const t = +Math.min(ui.time, doc.animation.duration).toFixed(2);
        const next = Object.keys(ENVIRONMENTS).find((k) => k !== (sorted.at(-1)?.environment.preset ?? base)) ?? 'forest';
        state().edit((d) => ({ shots: [...d.shots, makeShot(next, t, Math.floor(Math.random() * 10000))] }));
      }}>Add location change at playhead</button>
      <FileButton accept=".png,.jpg,.jpeg,.webp,image/*" onFiles={(f) => addAssets(f)} title="Add your own picture, then choose it as the background of a location below">Upload background image</FileButton>
      {sorted.map((s) => (
        <div key={s.id} className="shot">
          <Select label="Place" value={s.environment.preset} options={options} onChange={(p) => setPreset(s.id, p)} />
          <Select label="Background image" value={s.environment.backgroundImage ?? ''} options={[['', '(none, use the place)'], ...images.map((a) => [a.id, a.name] as [string, string])]}
            onChange={(id) => patch(s.id, { environment: { ...s.environment, backgroundImage: id || null } })} />
          <label className="field"><span>Starts at (s)</span><TextField type="number" value={String(+s.start.toFixed(2))} onCommit={(v) => patch(s.id, { start: Math.max(0, Number(v) || 0) })} /></label>
          <button className="wide danger" onClick={() => state().edit((d) => ({ shots: d.shots.filter((x) => x.id !== s.id) }))}><Trash2 size={14} /> Remove</button>
        </div>
      ))}
    </Section>
  );
}
