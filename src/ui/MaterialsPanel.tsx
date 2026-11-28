import { useMemo, useState } from 'react';
import type { MaterialSettings } from '../core/types';
import { materialSettings } from '../engine/ModelView';
import { state, useStore } from '../state/store';
import { ColorField, Section, Select, Slider, TextField } from './controls';

export function MaterialsPanel() {
  const model = useStore((s) => s.model);
  const overrides = useStore((s) => s.doc.materials);
  const saved = useStore((s) => s.doc.savedMaterials);
  const [picked, setPicked] = useState('0');
  const originals = useMemo(() => model?.data.materials.map(materialSettings) ?? [], [model]);
  if (!model) return <p className="hint pad">Import a model to edit its materials.</p>;
  const assets = useStore((s) => s.assets);
  const index = originals[Number(picked)] ? picked : '0';
  const m: MaterialSettings = overrides[index] ?? originals[Number(index)];
  const set = (patch: Partial<MaterialSettings>, merge?: string) =>
    state().edit((d) => ({ materials: { ...d.materials, [index]: { ...(d.materials[index] ?? originals[Number(index)]), ...patch } } }), merge && `${index}${merge}`);
  return (
    <>
      <Section title="Material">
        <Select label="Part" value={index} options={model.data.materials.map((x, i) => [String(i), x.name] as [string, string])} onChange={setPicked} />
        <ColorField label="Base color" value={m.color} onChange={(color) => set({ color }, 'color')} />
        <Select
          label="Image" value={m.textureId ?? ''}
          options={[['', 'None'], ...assets.filter((x) => x.kind === 'image').map((x) => [x.id, x.name] as [string, string])]}
          onChange={(textureId) => set({ textureId: textureId || null })}
        />
        {!assets.some((x) => x.kind === 'image') && <p className="hint">Upload a PNG or JPG in the Assets tab first, then choose it here.</p>}
        <Slider label="Roughness" min={0} max={1} value={m.roughness} onChange={(roughness) => set({ roughness }, 'rough')} />
        <Slider label="Metallic" min={0} max={1} value={m.metalness} onChange={(metalness) => set({ metalness }, 'metal')} />
        <Slider label="Opacity" min={0.05} max={1} value={m.opacity} onChange={(opacity) => set({ opacity }, 'opacity')} />
        <ColorField label="Glow color" value={m.emissive} onChange={(emissive) => set({ emissive }, 'emissive')} />
        <Slider label="Glow strength" min={0} max={4} value={m.emissiveIntensity} onChange={(emissiveIntensity) => set({ emissiveIntensity }, 'glow')} />
        <div className="row">
          <button onClick={() => state().edit((d) => { const next = { ...d.materials }; delete next[index]; return { materials: next }; })}>Reset to original</button>
          <button onClick={() => state().edit(() => ({ materials: Object.fromEntries(originals.map((_, i) => [String(i), m])) }))}>Apply to all parts</button>
        </div>
      </Section>
      <Section title="My materials">
        <button className="wide" onClick={() => state().edit((d) => ({ savedMaterials: [...d.savedMaterials, { name: `Material preset ${d.savedMaterials.length + 1}`, settings: m }] }))}>
          Save current as preset
        </button>
        {saved.map((p, i) => (
          <div className="row item" key={i}>
            <i className="chip" style={{ background: p.settings.color }} />
            <TextField value={p.name} onCommit={(name) => state().edit((d) => ({ savedMaterials: d.savedMaterials.map((x, j) => (j === i ? { ...x, name } : x)) }))} />
            <button onClick={() => set(p.settings)}>Apply</button>
            <button className="danger" onClick={() => state().edit((d) => ({ savedMaterials: d.savedMaterials.filter((_, j) => j !== i) }))}>✕</button>
          </div>
        ))}
      </Section>
    </>
  );
}

/** One colour for the whole model, shown in the Model, Diatom and Motion tabs. */
export function QuickColor() {
  const model = useStore((s) => s.model);
  const overrides = useStore((s) => s.doc.materials);
  const originals = useMemo(() => model?.data.materials.map(materialSettings) ?? [], [model]);
  if (!model || !originals.length) return null;
  const current = (overrides['0'] ?? originals[0]).color;
  const paint = (color: string) =>
    state().edit((d) => ({
      materials: Object.fromEntries(originals.map((o, i) => [String(i), { ...(d.materials[String(i)] ?? o), color }])),
    }), 'quick-color');
  return (
    <Section title="Color">
      <ColorField label="Model color" value={current} onChange={paint} />
      <p className="hint">Colors every part. Use the Materials tab for single parts, glow or transparency.</p>
    </Section>
  );
}
