import type { Vec3, WaterContainer, WaterSettings } from '../core/types';
import { uid } from '../core/util';
import { state, useStore } from '../state/store';
import { Section, Select, Slider, Toggle } from './controls';

const DEFAULT: WaterSettings = {
  enabled: false, source: { kind: 'point', position: [0.8, 1.6, 0] }, rate: 12, gravity: 4, floor: 0, dropRise: 0.02, seed: 7, containers: [],
};

export function WaterPanel() {
  const stored = useStore((s) => s.doc.water);
  const props = useStore((s) => s.doc.props);
  const assets = useStore((s) => s.assets);
  const cur: WaterSettings = { ...DEFAULT, ...stored };
  const set = (patch: Partial<WaterSettings>) =>
    state().edit((d) => ({ water: { ...DEFAULT, ...d.water, ...patch } }), 'water');
  const setTube = (id: string, patch: Partial<WaterContainer>) =>
    set({ containers: cur.containers.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const addTube = () =>
    set({ enabled: true, containers: [...cur.containers, { id: uid('tube'), position: [1.6, 0, 0.2], radius: 0.22, height: 1.4, level: 0 }] });
  const src = cur.source;

  return (
    <Section title="Water" open={false}>
      <Toggle label="Water on" checked={cur.enabled} onChange={(enabled) => set({ enabled })} />
      <Select<string>
        label="Drips from"
        value={src.kind === 'prop' ? src.id : 'point'}
        options={[['point', 'A fixed point'], ...props.map((p) => [p.id, assets.find((a) => a.id === p.assetId)?.name ?? 'Object'] as [string, string])]}
        onChange={(v) => set({ source: v === 'point' ? { kind: 'point', position: [0.8, 1.6, 0] } : { kind: 'prop', id: v } })}
      />
      {src.kind === 'point' && (['X', 'Y', 'Z'] as const).map((n, i) => (
        <Slider key={n} label={`Point ${n}`} min={-3} max={3} step={0.05} digits={2} value={src.position[i]}
          onChange={(v) => {
            const p = [...src.position] as Vec3;
            p[i] = v;
            set({ source: { kind: 'point', position: p } });
          }} />
      ))}
      <Slider label="Drops per second" min={0} max={40} step={1} digits={0} value={cur.rate} onChange={(rate) => set({ rate })} />
      <Slider label="Gravity" min={0} max={12} step={0.5} digits={1} value={cur.gravity} onChange={(gravity) => set({ gravity })} />
      <Slider label="Liquid per drop" min={0} max={0.1} step={0.005} digits={3} value={cur.dropRise} onChange={(dropRise) => set({ dropRise })} />
      <Toggle label="Water runs over the main model (stone)" checked={cur.flowOnModel !== false} onChange={(flowOnModel) => set({ flowOnModel })} />
      <button className="wide" onClick={() => set({ scan: (cur.scan ?? 0) + 1 })} title="Use this after you moved or resized the stone">Scan the model's shape again</button>
      <button className="wide" onClick={addTube}>Add test tube</button>
      {cur.containers.map((c) => (
        <div key={c.id} className="tube">
          <Slider label="Tube X" min={-4} max={4} step={0.05} digits={2} value={c.position[0]} onChange={(v) => setTube(c.id, { position: [v, c.position[1], c.position[2]] })} />
          <Slider label="Tube Z" min={-4} max={4} step={0.05} digits={2} value={c.position[2]} onChange={(v) => setTube(c.id, { position: [c.position[0], c.position[1], v] })} />
          <Slider label="Radius" min={0.05} max={0.6} step={0.01} digits={2} value={c.radius} onChange={(radius) => setTube(c.id, { radius })} />
          <Slider label="Height" min={0.2} max={3} step={0.05} digits={2} value={c.height} onChange={(height) => setTube(c.id, { height, level: Math.min(c.level, height) })} />
          <Slider label="Liquid level" min={0} max={c.height} step={0.01} digits={2} value={c.level} onChange={(level) => setTube(c.id, { level })} />
          <button className="danger" onClick={() => set({ containers: cur.containers.filter((x) => x.id !== c.id) })}>Remove tube</button>
        </div>
      ))}
      <p className="hint">Drops land on the stone, run downhill along it and drip off its lowest edge. Put a tube under that edge. Drops also fill tubes and make ripples. Tubes reset to their starting level when you scrub back.</p>
    </Section>
  );
}
