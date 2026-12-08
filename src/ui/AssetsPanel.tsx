import { Box, Image, Plus } from 'lucide-react';
import { uid } from '../core/util';
import type { BioSpec, SceneProp } from '../core/types';
import { addAssets } from '../project/actions';
import { BUILTIN_PICTURES, builtinAsset } from '../model/pictures';
import { propName, state, useStore } from '../state/store';
import { FileButton, Section, Slider } from './controls';

export function AssetsPanel() {
  const assets = useStore((s) => s.assets);
  const props = useStore((s) => s.doc.props);
  const env = useStore((s) => s.doc.environment);
  const setEnv = (patch: Partial<typeof env>) => state().edit((d) => ({ environment: { ...d.environment, ...patch } }));
  const setProp = (id: string, patch: Partial<SceneProp>, merge: string) =>
    state().edit((d) => ({ props: d.props.map((p) => (p.id === id ? { ...p, ...patch } : p)) }), id + merge);
  const group = (kind: 'model' | 'image') => assets.filter((a) => a.kind === kind);
  return (
    <>
      <Section title="My library">
        <FileButton accept=".stl,.obj,.mtl,.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.svg" onFiles={addAssets} className="wide primary">
          <Plus size={15} /> Add objects or images
        </FileButton>
        <p className="hint">Use your own 3D objects as props, and images as ground textures or backgrounds. Materials are saved in the Materials tab.</p>
      </Section>
      <Section title="Built-in organisms">
        <p className="hint">Always available. Sized for the microscope scene (1 unit = 10 µm). Oscillatoria glides straight forward; models that cross them stay on top.</p>
        {([
          ['Merismopedia colony', { kind: 'merismopedia', count: 8, speed: 0, seed: 1 }, 0],
          ['Oscillatoria filament', { kind: 'oscillatoria', count: 1, speed: 0.12, seed: 3 }, 0],
          ['Oscillatoria group (6)', { kind: 'oscillatoria', count: 6, speed: 0.12, seed: 5 }, 0],
        ] as [string, BioSpec, number][]).map(([name, bio]) => (
          <div className="row item" key={name}>
            <span className="grow">{name}</span>
            <button onClick={() => state().edit((d) => ({ props: [...d.props, { id: uid('prop'), assetId: '', bio: { ...bio, seed: Math.floor(Math.random() * 9999) }, position: [0, 0, 0], rotationY: 0, scale: 1 }] }))}>Add to scene</button>
          </div>
        ))}
      </Section>
      <Section title="Built-in pictures">
        <p className="hint">Transparent illustration props that behave like models: move, turn, scale and keyframe them. Use "Lay flat" to put one on the ground.</p>
        {BUILTIN_PICTURES.map((b) => (
          <div className="row item" key={b.id}>
            <Image size={15} /><span className="grow">{b.name.replace('.svg', '')}</span>
            <button onClick={() => {
              if (!assets.some((a) => a.id === b.id)) state().addAsset(builtinAsset(b));
              state().edit((d) => ({ props: [...d.props, { id: uid('prop'), assetId: b.id, position: [0, 0, 0], rotationY: 0, scale: 1 }] }));
            }}>Add to scene</button>
          </div>
        ))}
      </Section>
      <Section title={`3D objects (${group('model').length})`}>
        {group('model').map((a) => (
          <div className="row item" key={a.id}>
            <Box size={15} /><span className="grow">{a.name}</span>
            <button onClick={() => state().edit((d) => ({ props: [...d.props, { id: uid('prop'), assetId: a.id, position: [1.8, 0, -0.6], rotationY: 0, scale: 0.6 }] }))}>Add to scene</button>
          </div>
        ))}
      </Section>
      <Section title={`Images (${group('image').length})`}>
        {group('image').map((a) => (
          <div className="item" key={a.id}>
            <div className="row"><Image size={15} /><span className="grow">{a.name}</span></div>
            <div className="row">
              <button className="primary" onClick={() => state().edit((d) => ({ props: [...d.props, { id: uid('prop'), assetId: a.id, position: [0, 0, 0], rotationY: 0, scale: 1 }] }))}>Add to scene</button>
            </div>
            <div className="row">
              <button className={env.groundTexture === a.id ? 'on' : ''} onClick={() => setEnv({ groundTexture: env.groundTexture === a.id ? null : a.id })}>Ground texture</button>
              <button className={env.backgroundImage === a.id ? 'on' : ''} onClick={() => setEnv({ backgroundImage: env.backgroundImage === a.id ? null : a.id })}>Background</button>
            </div>
          </div>
        ))}
      </Section>
      {props.length > 0 && (
        <Section title="Props in scene">
          {props.map((p) => (
            <div className="item" key={p.id}>
              <div className="row">
                <span className="grow">{propName(p, assets)}</span>
                <button className="danger" onClick={() => state().edit((d) => ({ props: d.props.filter((x) => x.id !== p.id) }))}>Remove</button>
              </div>
              {(['X', 'Y', 'Z'] as const).map((n, i) => (
                <Slider key={n} label={n} min={-8} max={8} value={p.position[i]} onChange={(v) => {
                  const position = [...p.position] as SceneProp['position'];
                  position[i] = v;
                  setProp(p.id, { position }, n);
                }} />
              ))}
              {p.bio?.kind === 'oscillatoria' && (
                <>
                  <Slider label="Glide speed" min={0} max={1} step={0.01} digits={2} value={p.bio.speed} onChange={(speed) => setProp(p.id, { bio: { ...p.bio!, speed } }, 'g')} title="Units per second, straight ahead" />
                  <Slider label="Filaments" min={1} max={16} step={1} digits={0} value={p.bio.count} onChange={(count) => setProp(p.id, { bio: { ...p.bio!, count } }, 'n')} />
                </>
              )}
              {assets.find((a) => a.id === p.assetId)?.kind === 'image' && (
                <div className="row"><button className={p.flat ? 'on' : ''} onClick={() => setProp(p.id, { flat: !p.flat }, 'f')}>Lay flat on the ground</button></div>
              )}
              {assets.find((a) => a.id === p.assetId)?.kind === 'image' && (
                <Slider label="Length" min={0.1} max={6} step={0.05} digits={2} value={p.stretch ?? 1} onChange={(stretch) => setProp(p.id, { stretch }, 'l')} title="Stretches only the length; Scale changes everything together" />
              )}
              <Slider label="Turn °" min={-180} max={180} step={1} digits={0} value={p.rotationY} onChange={(rotationY) => setProp(p.id, { rotationY }, 'r')} />
              <Slider label="Scale" min={0.05} max={5} value={p.scale} onChange={(scale) => setProp(p.id, { scale }, 's')} />
            </div>
          ))}
        </Section>
      )}
    </>
  );
}
