import { Upload } from 'lucide-react';
import type { FrontAxis, ModelTransform, Vec3 } from '../core/types';
import { useStore, state } from '../state/store';
import { openFiles, openSample } from '../project/actions';
import { QuickColor } from './MaterialsPanel';
import { NORMAL_SIZE } from '../model/loaders';
import { FileButton, MODEL_ACCEPT, Section, Select, Slider, TextField, Toggle } from './controls';

export function ModelPanel() {
  const model = useStore((s) => s.model);
  const doc = useStore((s) => s.doc);
  const t = doc.model;
  const set = (patch: Partial<ModelTransform>, merge?: string) =>
    state().edit((d) => ({ model: { ...d.model, ...patch } }), merge);
  const axis = (key: 'position' | 'rotation', i: number, v: number) => {
    const next = [...t[key]] as Vec3;
    next[i] = v;
    set({ [key]: next }, `${key}${i}`);
  };
  const mpu = doc.environment.micronsPerUnit ?? 10;
  const realSize = NORMAL_SIZE * t.scale * mpu;
  const resize = (factor: number) => set({ scale: Math.min(40, Math.max(0.02, t.scale * factor)) });
  const clips = model?.data.skeleton?.clips ?? [];
  const info = model?.data.info;
  return (
    <>
      <Section title="Import">
        <FileButton accept={MODEL_ACCEPT} onFiles={openFiles} className="primary wide">
          <Upload size={15} /> {model ? 'Replace model' : 'Import 3D Model'}
        </FileButton>
        <p className="hint">STL, OBJ, GLB or GLTF. For OBJ or GLTF, select the material, texture and .bin files together. Files stay on your computer.</p>
        <div className="row">
          <button onClick={() => openSample(true)} title="A built-in ant with a ready skeleton">Sample ant (rigged)</button>
          <button onClick={() => openSample(false)} title="The ant without bones, to practise rigging">Without bones</button>
        </div>
      </Section>
      {info && (
        <>
          <Section title="Model information">
            <dl className="info">
              <dt>Name</dt><dd>{info.name}</dd>
              <dt>Vertices</dt><dd>{info.vertices.toLocaleString()}</dd>
              <dt>Triangles</dt><dd>{info.triangles.toLocaleString()}</dd>
              <dt>Size (file units)</dt><dd>{info.dimensions.map((d) => +d.toPrecision(3)).join(' × ')}</dd>
              <dt>Meshes</dt><dd>{info.meshes}</dd>
              <dt>Skeleton in file</dt><dd>{info.hasSkeleton ? 'Yes' : 'No'}</dd>
            </dl>
          </Section>
          <QuickColor />
          <Section title="Placement">
            <Slider label="Scale" min={0.05} max={10} value={t.scale} onChange={(v) => set({ scale: v }, 'scale')} />
            <div className="row">
              <button onClick={() => resize(0.5)} title="Half the size">÷ 2</button>
              <button onClick={() => resize(0.8)}>−20%</button>
              <button onClick={() => resize(1.25)}>+25%</button>
              <button onClick={() => resize(2)} title="Double the size">× 2</button>
            </div>
            <TextField
              label="Real length (µm)" type="number" value={String(+realSize.toPrecision(4))}
              onCommit={(v) => { const n = parseFloat(v); if (n > 0) set({ scale: n / (NORMAL_SIZE * mpu) }); }}
            />
            <p className="hint">The longest side of the model. In the microscope scene 1 unit = {mpu} µm, so a 60 µm Pediastrum is {+(60 / mpu).toPrecision(3)} units wide.</p>
            {(['X', 'Y', 'Z'] as const).map((n, i) => (
              <Slider key={n} label={`Rotate ${n}`} min={-180} max={180} step={1} digits={0} value={t.rotation[i]} onChange={(v) => axis('rotation', i, v)} />
            ))}
            {(['X', 'Y', 'Z'] as const).map((n, i) => (
              <Slider key={n} label={`Move ${n}`} min={-5} max={5} value={t.position[i]} onChange={(v) => axis('position', i, v)} />
            ))}
            <Toggle label="Keep on the ground" checked={t.autoGround} onChange={(v) => set({ autoGround: v })} />
            <div className="row">
              <button onClick={() => set({ rotation: [t.rotation[0] === -90 ? 0 : -90, t.rotation[1], t.rotation[2]] })} title="For models that were made with Z pointing up">Stand up (Z-up)</button>
              <button onClick={() => set({ position: [0, 0, 0] })}>Center</button>
              <button onClick={() => set({ position: [t.position[0], 0, t.position[2]], autoGround: true })}>Align to ground</button>
              <button onClick={() => set({ position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, autoGround: true })}>Reset</button>
            </div>
            <Select<FrontAxis>
              label="Model faces" value={doc.rig.front} title="Used by walking, mirroring and camera views"
              options={[['+z', '+Z'], ['-z', '−Z'], ['+x', '+X'], ['-x', '−X']]}
              onChange={(front) => state().edit((d) => ({ rig: { ...d.rig, front, legs: {} } }))}
            />
          </Section>
        </>
      )}
      {clips.length > 0 && (
        <Section title="Animations in file">
          {clips.map((clip) => (
            <button
              key={clip.name} className="wide"
              onClick={() => {
                state().edit((d) => ({
                  animation: { ...d.animation, tracks: clip.tracks, duration: Math.max(0.5, clip.duration), travel: { ...d.animation.travel, enabled: false } },
                  render: { ...d.render, duration: Math.max(0.5, clip.duration) },
                }));
                state().setTime(0);
                state().setMode('animate');
                state().setUI({ playing: true, edits: {} });
              }}
            >
              Use “{clip.name}” ({clip.duration.toFixed(1)} s)
            </button>
          ))}
        </Section>
      )}
    </>
  );
}
