import { mirrorSkeleton } from '../rig/actions';
import { state, useStore, type RigTool } from '../state/store';
import { Section, Segmented, Select, Slider, Toggle } from './controls';
import { BoneList, BoneRigSettings } from './BoneInspector';

const HELP: Record<RigTool, string> = {
  select: 'Click a bone to select it. Drag an end dot to move that joint.',
  draw: 'Drag across the model to draw a bone, or click its start and then its end. Start on an end dot to connect a child bone.',
  chain: 'Click joint after joint (shoulder → knee → ankle → foot). Press Enter, Escape or double-click to finish.',
  paint: 'Select a bone, then brush the surface that should follow it. In rigid mode, click a part to assign it.',
};

export function RigPanel() {
  const ui = useStore((s) => s.ui);
  const skin = useStore((s) => s.doc.skin);
  const count = useStore((s) => s.doc.rig.bones.length);
  const model = useStore((s) => s.model);
  const set = state().setUI;
  const setSkin = (patch: Partial<typeof skin>, merge?: string) =>
    state().edit((d) => ({ skin: { ...d.skin, ...patch } }), merge);
  return (
    <>
      <Section title="Rig tools">
        <Segmented<RigTool>
          value={ui.rigTool} onChange={(rigTool) => set({ rigTool, showWeights: rigTool === 'paint' && skin.mode === 'smooth' })}
          options={[['select', 'Select'], ['draw', 'Draw bone'], ['chain', 'Chain'], ['paint', 'Paint']]}
        />
        <p className="hint">{HELP[ui.rigTool]}</p>
        <Toggle label="Place joints inside the model" checked={ui.insideMesh} onChange={(insideMesh) => set({ insideMesh })} title="Joints sit halfway through the clicked part instead of on its surface" />
        <Toggle label="Attach loose limbs to the body" checked={ui.autoAttach} onChange={(autoAttach) => set({ autoAttach })} />
        <Toggle label="Symmetry: draw both sides" checked={ui.symmetry} onChange={(symmetry) => set({ symmetry })} />
        <Toggle label="Show skeleton" checked={ui.showSkeleton} onChange={(showSkeleton) => set({ showSkeleton })} />
        <button className="wide" disabled={!count} onClick={mirrorSkeleton}>Mirror skeleton to other side</button>
        <button className="wide primary" disabled={!count} onClick={() => state().setMode('animate')}>Done, animate →</button>
      </Section>
      <BoneRigSettings />
      <Section title="Mesh deformation">
        <Select
          label="Method" value={skin.mode}
          options={[['smooth', 'Smooth (bending skin)'], ['rigid', 'Rigid parts']]}
          onChange={(mode) => setSkin({ mode, useImported: false })}
        />
        {model?.data.skeleton && (
          <Toggle label="Use weights from the file" checked={skin.useImported} onChange={(useImported) => setSkin({ useImported })} />
        )}
        {skin.mode === 'smooth' && !skin.useImported && (
          <>
            <Slider label="Blend width" min={0.3} max={3} value={skin.falloff} onChange={(falloff) => setSkin({ falloff }, 'falloff')} title="Low values keep each bone's influence local" />
            <Slider label="Smoothness" min={0} max={12} step={1} digits={0} value={skin.smoothness} onChange={(smoothness) => setSkin({ smoothness }, 'smoothness')} />
          </>
        )}
        <Toggle label="Show weights of selected bone" checked={ui.showWeights} onChange={(showWeights) => set({ showWeights })} />
        {ui.rigTool === 'paint' && skin.mode === 'smooth' && (
          <>
            <Slider label="Brush size" min={0.03} max={0.6} value={ui.brushRadius} onChange={(brushRadius) => set({ brushRadius })} />
            <Slider label="Brush strength" min={0.05} max={1} value={ui.brushStrength} onChange={(brushStrength) => set({ brushStrength })} />
          </>
        )}
        <button className="wide" disabled={!skin.paint.length && !Object.keys(skin.parts).length} onClick={() => setSkin({ paint: [], parts: {} })}>
          Clear manual corrections ({skin.paint.length + Object.keys(skin.parts).length})
        </button>
        <p className="hint">Automatic weights are an estimate. Adjust radius or paint where a model bends badly.</p>
      </Section>
      <BoneList />
    </>
  );
}
