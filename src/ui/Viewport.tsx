import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Engine, setEngine } from '../engine/Engine';
import { openFiles, openSample } from '../project/actions';
import { state, useStore } from '../state/store';
import { FileButton, MODEL_ACCEPT } from './controls';

const HINTS: Partial<Record<string, string>> = {
  rig: 'Drag on the model to create bones · drag empty space to orbit',
  model: 'Drag an object to move it (Move / Turn at the top) · drag empty space to orbit',
  diatom: 'Drag the diatom to move it · switch to Turn to rotate it',
  motion: 'Drag an object to move it, keyframed at the playhead · or use Generate motion',
  animate: 'Click a bone · drag its end to move the limb · then add a keyframe',
};

export function Viewport() {
  const host = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState('');
  const model = useStore((s) => s.model);
  const hasProps = useStore((s) => s.doc.props.length > 0 || !!s.doc.battle || !!s.doc.study || !!s.doc.sting);
  const ui = useStore((s) => s.ui);
  const bones = useStore((s) => s.doc.rig.bones.length);
  const notices = useStore((s) => s.notices);

  useEffect(() => {
    let created: Engine | null = null;
    try {
      created = new Engine(host.current!);
      setEngine(created);
    } catch (err) {
      setFailed(err instanceof Error ? err.message : String(err));
    }
    return () => {
      created?.dispose();
      setEngine(null);
    };
  }, []);

  return (
    <main className={(ui.preview ? 'viewport preview' : 'viewport') + (ui.pickFocus ? ' picking' : '')}>
      <div className="canvas-host" ref={host} />
      {failed && <div className="empty"><h2>3D graphics are not available</h2><p>{failed}</p></div>}
      {!model && !failed && !hasProps && (
        <div className="empty">
          <h2>Bring a model to life</h2>
          <p>Drop an STL, OBJ, GLB or GLTF file anywhere in this window.</p>
          <div className="row center">
            <FileButton accept={MODEL_ACCEPT} onFiles={openFiles} className="primary">Import 3D Model</FileButton>
            <button onClick={() => openSample(true)}>Try the sample ant</button>
          </div>
        </div>
      )}
      {model && !ui.preview && (ui.mode === 'model' || ui.mode === 'diatom' || ui.mode === 'motion') && (
        <div className="drag-tool" role="group" aria-label="Drag tool">
          {(['move', 'turn'] as const).map((t) => (
            <button key={t} className={(ui.dragTool ?? 'move') === t ? 'on' : ''} onClick={() => state().setUI({ dragTool: t })}>
              {t === 'move' ? 'Move' : 'Turn'}
            </button>
          ))}
        </div>
      )}
      {model && !ui.preview && (
        <div className="overlay-hint">
          {ui.mode === 'rig' && !bones ? 'Draw the body first (one bone along it), then draw each limb outward from the body' : HINTS[ui.mode]}
        </div>
      )}
      {ui.skinning && <div className="badge">Updating skin weights…</div>}
      {ui.preview && <button className="exit-preview" onClick={() => state().setUI({ preview: false, playing: false })}><X size={14} /> Exit preview (Esc)</button>}
      <div className="notices" aria-live="polite">
        {notices.map((n) => (
          <div key={n.id} className={`notice ${n.kind}`}>
            <span>{n.text}</span>
            <button title="Dismiss" onClick={() => state().dismiss(n.id)}><X size={13} /></button>
          </div>
        ))}
      </div>
      {ui.busy && <div className="busy"><span className="spinner" />{ui.busy}</div>}
    </main>
  );
}
