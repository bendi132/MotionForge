import { useEffect, useRef, useState } from 'react';
import { Microscope } from 'lucide-react';
import { DIATOM_PRESETS, defaultDiatom, type DiatomParams } from '../model/diatom';
import { createDiatom, updateDiatom } from '../project/actions';
import { state, useStore } from '../state/store';
import { uid } from '../core/util';
import { QuickColor } from './MaterialsPanel';
import { Section, Segmented, Select, Slider } from './controls';

type Key = { [K in keyof DiatomParams]: DiatomParams[K] extends number ? K : never }[keyof DiatomParams];

export function DiatomPanel() {
  const current = useStore((s) => s.model?.diatom);
  const hasModel = useStore((s) => !!s.model);
  const [draft, setDraft] = useState<DiatomParams>(current ?? defaultDiatom());
  const timer = useRef<number | undefined>(undefined);
  // Edit the diatom that is loaded, otherwise prepare a new one.
  useEffect(() => { if (current) setDraft(current); }, [current]);
  const change = (patch: Partial<DiatomParams>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    if (!current) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => updateDiatom(next), 220);
  };
  const num = (label: string, key: Key, min: number, max: number, step = 0.01, title?: string) => (
    <Slider label={label} min={min} max={max} step={step} digits={step >= 1 ? 0 : 2} value={draft[key] as number} onChange={(v) => change({ [key]: v })} title={title} />
  );
  const pennate = draft.kind === 'pennate';
  const view = (rotation: [number, number, number]) => state().edit((d) => ({ model: { ...d.model, rotation } }));
  return (
    <>
      <Section title="Diatom">
        <Select
          label="Preset" value="" options={[['', '— choose —'], ...Object.entries(DIATOM_PRESETS).map(([id, p]) => [id, p.label] as [string, string])]}
          onChange={(id) => id && change({ ...DIATOM_PRESETS[id].params })}
        />
        <Segmented<DiatomParams['kind']> value={draft.kind} onChange={(kind) => change({ kind })} options={[['pennate', 'Pennate'], ['centric', 'Centric']]} />
        {!current && hasModel && <p className="hint">You already have a main model. <b>Add as extra object</b> keeps it and puts the diatom next to it; <b>Create this diatom</b> replaces it.</p>}
        {!current && (
          <button className="primary wide" onClick={() => createDiatom(draft)}><Microscope size={15} /> Create this diatom (replaces main model)</button>
        )}
        <button className="wide" title="Adds this diatom to the scene as an extra object, next to the main model" onClick={() => {
          state().edit((d) => ({ props: [...d.props, { id: uid('prop'), assetId: '', diatom: { ...draft }, position: [0, 0, 1.5 + d.props.length * 0.5], rotationY: 0, scale: 1 }] }));
          state().notify('Diatom added as an extra object. Move it in the Motion tab or in the viewport.');
        }}>Add as extra object</button>
        {current && <p className="hint">Changes are applied to the model on the screen. Rotation, motion and scene are kept.</p>}
        {current && (
          <div className="row">
            <button onClick={() => view([0, 0, 0])} title="Look at the valve (top face)">Valve view</button>
            <button onClick={() => view([90, 0, 0])} title="Roll onto the side to see the girdle band">Girdle view</button>
          </div>
        )}
      </Section>
      <QuickColor />
      <Section title="Shape">
        {pennate ? (
          <>
            {num('Width / length', 'width', 0.05, 0.6)}
            {num('Side shape', 'sideShape', 1.5, 12, 0.1, 'About 2 is elliptic, higher is linear')}
            {num('Tip sharpness', 'tipSharpness', 0.4, 1)}
            {num('Neck before tips', 'apexNeck', 0, 0.5)}
            {num('Capitate head', 'apexHead', 0, 0.5)}
            {num('Banana bend', 'bend', -0.3, 0.3)}
            {num('S-curve (sigmoid)', 'sigmoid', 0, 1)}
          </>
        ) : (
          <>
            {num('Dome', 'dome', 0, 1)}
          </>
        )}
        {num('Thickness', 'thickness', 0.2, 1.5)}
        {num('Girdle height', 'girdle', 0, 1)}
        {num('Box-likeness', 'roundness', 2, 8, 0.1)}
      </Section>
      <Section title="Chloroplasts (fucoxanthin)">
        <p className="hint">Golden-brown chloroplasts seen through the glassy shell. 0 hides them.</p>
        {num('Chloroplast amount', 'chloroplast', 0, 1)}
        {draft.chloroplast ? num('Tone (golden → brown)', 'chloroTone', 0, 1) : null}
      </Section>
      <Section title={pennate ? 'Striae' : 'Ribs and pores'}>
        {pennate ? (
          <>
            {num('Striae count', 'striae', 0, 90, 1)}
            {num('Groove depth', 'striaDepth', 0, 1)}
            {num('Groove width', 'striaDuty', 0.1, 0.9)}
            {num('Radiate / convergent', 'radiate', -0.5, 0.5, 0.01, 'Positive: striae fan out. Negative: lean toward the centre')}
            <Segmented<DiatomParams['poreStyle']> value={draft.poreStyle} onChange={(poreStyle) => change({ poreStyle })} options={[['lines', 'Lines'], ['pores', 'Pores']]} />
            {draft.poreStyle === 'pores' && num('Pores per stria', 'poreRows', 2, 12, 1)}
            {num('Axial area width', 'axialWidth', 0, 0.4)}
            {num('Central area', 'centralArea', 0, 0.6)}
          </>
        ) : (
          <>
            {num('Radial ribs', 'ribs', 0, 120, 1)}
            {num('Pore rows', 'rows', 0, 24, 1)}
            {num('Smooth centre', 'annulus', 0, 0.8)}
          </>
        )}
      </Section>
      {pennate && (
        <Section title="Raphe">
          <Segmented<DiatomParams['raphe']> value={draft.raphe} onChange={(raphe) => change({ raphe })} options={[['none', 'None'], ['both', 'Both valves'], ['top', 'Top only']]} />
          {draft.raphe !== 'none' && (
            <>
              {num('Slit width', 'rapheWidth', 0.003, 0.03, 0.001)}
              {num('Slit depth', 'rapheDepth', 0.1, 1)}
              {num('Offset from centre', 'rapheShift', -0.95, 0.95, 0.01, 'About 0.9 puts the raphe on the keel at the margin, as in Nitzschia')}
              {num('Central nodule', 'nodule', 0, 2)}
              {num('Polar nodules', 'polarNodule', 0, 2)}
              {num('Fibulae (keel dots)', 'fibulae', 0, 80, 1, 'Dots along the keel next to the raphe, as in Nitzschia')}
            </>
          )}
        </Section>
      )}
      <p className="hint pad">Tip: use the Motion tab to rotate or glide the diatom without any bones. Material colour is in Materials.</p>
    </>
  );
}
