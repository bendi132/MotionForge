import { WaterPanel } from './WaterPanel';
import { ShotsPanel } from './ShotsPanel';
import type { EffectSettings, EnvironmentSettings, LightingSettings } from '../core/types';
import { BACKDROPS, ENVIRONMENTS, LIGHTING, lightingFor } from '../scene/presets';
import { applyEnvironment } from '../scene/actions';
import { state, useStore } from '../state/store';
import { ColorField, Section, Select, Slider, Toggle } from './controls';

export function ScenePanel() {
  const e = useStore((s) => s.doc.environment);
  const l = useStore((s) => s.doc.lighting);
  const fx = useStore((s) => s.doc.effects);
  const env = (patch: Partial<EnvironmentSettings>, merge?: string) => state().edit((d) => ({ environment: { ...d.environment, ...patch } }), merge);
  const light = (patch: Partial<LightingSettings>, merge?: string) => state().edit((d) => ({ lighting: { ...d.lighting, ...patch } }), merge);
  const effect = (patch: Partial<EffectSettings>, merge?: string) => state().edit((d) => ({ effects: { ...d.effects, ...patch } }), merge);
  const envSlider = (label: string, key: 'scale' | 'density' | 'roughness' | 'fog' | 'particles' | 'rain' | 'rainStart' | 'rainRamp', min: number, max: number, step = 0.01) => (
    <Slider label={label} min={min} max={max} step={step} digits={step < 0.01 ? 3 : 2} value={e[key] ?? (key === 'rainRamp' ? 4 : 0)} onChange={(v) => env({ [key]: v }, key)} />
  );
  const lightSlider = (label: string, key: 'sunIntensity' | 'sunAzimuth' | 'sunElevation' | 'ambient' | 'envIntensity' | 'rim' | 'point' | 'spot' | 'exposure' | 'shadowSoftness', min: number, max: number, step = 0.05) => (
    <Slider label={label} min={min} max={max} step={step} digits={step >= 1 ? 0 : 2} value={l[key]} onChange={(v) => light({ [key]: v }, key)} />
  );
  return (
    <>
      <Section title="Environment">
        <div className="swatches">
          {Object.entries(ENVIRONMENTS).map(([id, p]) => (
            <button key={id} className={e.preset === id ? 'on' : ''} onClick={() => applyEnvironment(id)}>
              <i style={{ background: `linear-gradient(${p.look.skyTop}, ${p.look.skyBottom} 55%, ${p.look.groundColor} 56%)` }} />
              {p.label}
            </button>
          ))}
        </div>
      </Section>
      <ShotsPanel />
      <WaterPanel />
      <Section title="Backdrop">
        <div className="swatches">
          {Object.entries(BACKDROPS).map(([id, b]) => (
            <button key={id} onClick={() => env({ groundColor: b.groundColor, skyTop: b.skyTop, skyBottom: b.skyBottom, sky: b.sky })}>
              <i style={{ background: `linear-gradient(${b.skyTop}, ${b.skyBottom} 55%, ${b.groundColor} 56%)` }} />
              {b.label}
            </button>
          ))}
        </div>
        <Select<NonNullable<EnvironmentSettings['sky']>>
          label="Shape" value={e.sky ?? 'gradient'}
          options={[['gradient', 'Gradient'], ['glow', 'Soft glow'], ['solid', 'Flat colour']]}
          onChange={(sky) => env({ sky })}
        />
        <p className="hint">Pick a palette, then tune the colours below. Fog and blur also change the backdrop.</p>
      </Section>
      <Section title="Adjust environment" open={false}>
        <ColorField label="Ground" value={e.groundColor} onChange={(groundColor) => env({ groundColor }, 'ground')} />
        <ColorField label="Sky" value={e.skyTop} onChange={(skyTop) => env({ skyTop }, 'skyTop')} />
        <ColorField label="Horizon & fog" value={e.skyBottom} onChange={(skyBottom) => env({ skyBottom }, 'skyBottom')} />
        {envSlider('Scale', 'scale', 0.4, 3)}
        {e.preset === 'microscope' && <Slider label="µm per unit" min={2} max={40} step={1} digits={0} value={e.micronsPerUnit ?? 10} onChange={(v) => env({ micronsPerUnit: v }, 'mpu')} title="Real size of one scene unit. Changes the size of the algae around the subject" />}
        {envSlider('Object density', 'density', 0, 2)}
        {envSlider('Terrain roughness', 'roughness', 0, 2)}
        {envSlider('Fog', 'fog', 0, 0.2, 0.001)}
        {envSlider('Particles', 'particles', 0, 1)}
        {envSlider('Rain', 'rain', 0, 1)}
        {(e.rain ?? 0) > 0 && envSlider('Rain starts at (s)', 'rainStart', 0, 120, 0.5)}
        {(e.rain ?? 0) > 0 && envSlider('Rain builds up over (s)', 'rainRamp', 0.5, 30, 0.5)}
        <button className="wide" onClick={() => env({ seed: Math.floor(Math.random() * 10000) })}>New random layout</button>
      </Section>
      <Section title="Lighting">
        <Select label="Preset" value={l.preset} options={Object.entries(LIGHTING).map(([id, p]) => [id, p.label] as [string, string])}
          onChange={(id) => state().edit(() => ({ lighting: lightingFor(id) }))} />
        {lightSlider('Exposure', 'exposure', 0.3, 2)}
        {lightSlider('Sun strength', 'sunIntensity', 0, 8)}
        {lightSlider('Sun direction °', 'sunAzimuth', -180, 180, 1)}
        {lightSlider('Sun height °', 'sunElevation', 3, 89, 1)}
        <Toggle label="Soft shadows" checked={l.shadows} onChange={(shadows) => light({ shadows })} />
        <details className="advanced">
          <summary>Advanced lights</summary>
          <ColorField label="Sun color" value={l.sunColor} onChange={(sunColor) => light({ sunColor }, 'sunColor')} />
          {lightSlider('Shadow softness', 'shadowSoftness', 0, 10)}
          {lightSlider('Ambient', 'ambient', 0, 3)}
          {lightSlider('Reflections', 'envIntensity', 0, 2)}
          {lightSlider('Rim light', 'rim', 0, 6)}
          {lightSlider('Point light', 'point', 0, 20)}
          <ColorField label="Point color" value={l.pointColor} onChange={(pointColor) => light({ pointColor }, 'pointColor')} />
          {lightSlider('Spotlight', 'spot', 0, 80, 1)}
        </details>
      </Section>
      <Section title="Effects">
        <Toggle label="Ambient occlusion" checked={fx.ao} onChange={(ao) => effect({ ao })} />
        <Toggle label="Depth of field" checked={fx.dof} onChange={(dof) => effect({ dof })} />
        {fx.dof && <Slider label="Blur amount" min={0.05} max={1} value={fx.aperture} onChange={(aperture) => effect({ aperture }, 'aperture')} />}
        <Slider label="Bloom" min={0} max={1.5} value={fx.bloom} onChange={(bloom) => effect({ bloom }, 'bloom')} />
        <Slider label="Vignette" min={0} max={1} value={fx.vignette ?? 0} onChange={(vignette) => effect({ vignette }, 'vignette')} title="Darkens the edges like a camera lens" />
      </Section>
    </>
  );
}
