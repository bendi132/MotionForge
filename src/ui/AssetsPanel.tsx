import { Box, Image, Plus } from 'lucide-react';
import { uid } from '../core/util';
import type { SceneProp } from '../core/types';
import { addAssets } from '../project/actions';
import { state, useStore } from '../state/store';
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
        <FileButton accept=".stl,.obj,.mtl,.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp" onFiles={addAssets} className="wide primary">
          <Plus size={15} /> Add objects or images
        </FileButton>
        <p className="hint">Use your own 3D objects as props, and images as ground textures or backgrounds. Materials are saved in the Materials tab.</p>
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
                <span className="grow">{assets.find((a) => a.id === p.assetId)?.name}</span>
                <button className="danger" onClick={() => state().edit((d) => ({ props: d.props.filter((x) => x.id !== p.id) }))}>Remove</button>
              </div>
              {(['X', 'Y', 'Z'] as const).map((n, i) => (
                <Slider key={n} label={n} min={-8} max={8} value={p.position[i]} onChange={(v) => {
                  const position = [...p.position] as SceneProp['position'];
                  position[i] = v;
                  setProp(p.id, { position }, n);
                }} />
              ))}
              <Slider label="Turn °" min={-180} max={180} step={1} digits={0} value={p.rotationY} onChange={(rotationY) => setProp(p.id, { rotationY }, 'r')} />
              <Slider label="Scale" min={0.05} max={5} value={p.scale} onChange={(scale) => setProp(p.id, { scale }, 's')} />
            </div>
          ))}
        </Section>
      )}
    </>
  );
}
