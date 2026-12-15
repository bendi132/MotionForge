import { Clapperboard, Crosshair, Video, Wand2, X } from 'lucide-react';
import type { CameraMode } from '../core/types';
import { engine } from '../engine/Engine';
import { addCameraKey, autoCamera, cinematicShot, setCameraMode, setFocus, togglePickFocus } from '../scene/actions';
import type { ViewName } from '../scene/camera';
import { createDoc } from '../core/defaults';
import { state, useStore } from '../state/store';
import { Section, Select, Slider } from './controls';

const VIEWS: [ViewName, string][] = [['front', 'Front'], ['side', 'Side'], ['top', 'Top'], ['threeQuarter', 'Three-quarter'], ['closeup', 'Close-up']];

export function CameraPanel() {
  const camera = useStore((s) => s.doc.camera);
  const keys = useStore((s) => s.doc.animation.cameraKeys.length);
  const focusKeys = useStore((s) => s.doc.animation.cameraKeys.filter((k) => k.focus).length);
  const picking = useStore((s) => !!s.ui.pickFocus);
  const dof = useStore((s) => s.doc.effects.dof);
  const keyed = camera.mode === 'keyframes' && keys > 0;
  const set = (patch: Partial<typeof camera>, merge?: string) => state().edit((d) => ({ camera: { ...d.camera, ...patch } }), merge);
  return (
    <>
      <Section title="Views">
        <div className="grid">
          {VIEWS.map(([id, label]) => <button key={id} onClick={() => engine?.setView(id)}>{label}</button>)}
          <button onClick={() => engine?.setView('threeQuarter')} title="Frame the whole model">Focus on model</button>
          <button onClick={() => { set({ ...createDoc().camera }); setTimeout(() => engine?.setView('threeQuarter')); }}>Reset camera</button>
        </div>
        <p className="hint">Left-drag rotates, right-drag pans, wheel zooms.</p>
      </Section>
      <Section title="Shot">
        <Select<CameraMode> label="Camera behaviour" value={camera.mode} onChange={setCameraMode}
          options={[['free', 'Still'], ['track', 'Follow the model'], ['orbit', 'Orbit around'], ['keyframes', 'Keyframed']]} />
        {camera.mode === 'orbit' && <Slider label="Orbit °/s" min={-90} max={90} step={1} digits={0} value={camera.orbitSpeed} onChange={(orbitSpeed) => set({ orbitSpeed }, 'orbit')} />}
        <Slider label="Field of view" min={12} max={80} step={1} digits={0} value={camera.fov} onChange={(fov) => set({ fov }, 'fov')} title="Low values look like a macro or telephoto lens" />
        <button className="wide primary" onClick={autoCamera}><Wand2 size={15} /> Auto Camera</button>
        <button className="wide" onClick={cinematicShot}><Clapperboard size={15} /> Cinematic tracking shot</button>
      </Section>
      <Section title="Focus">
        <button className={picking ? 'wide primary' : 'wide'} onClick={togglePickFocus}>
          <Crosshair size={15} /> {picking ? 'Click the model… (tap again to cancel)' : 'Pick focus point'}
        </button>
        <button className="wide" disabled={keyed ? !focusKeys : !camera.focus} onClick={() => setFocus(null)}>
          <X size={15} /> Focus on the middle of the picture
        </button>
        <p className="hint">
          {keyed
            ? `Move the playhead, then pick a point: it is saved in the camera key at that time, and the focus glides between keys. Keys with a focus: ${focusKeys}.`
            : 'Click any spot on the model or in the scene to make it sharp. The yellow ring marks it.'}
          {!dof && ' Turn on Depth of field in the Scene tab to see the blur.'}
        </p>
      </Section>
      <Section title="Camera animation">
        <p className="hint">Move the playhead, aim the view, add a camera keyframe. Repeat.</p>
        <button className="wide" onClick={addCameraKey}><Video size={15} /> Add camera keyframe</button>
        <button className="wide danger" disabled={!keys} onClick={() => state().edit((d) => ({ animation: { ...d.animation, cameraKeys: [] }, camera: { ...d.camera, mode: 'free' } }))}>
          Remove all camera keys ({keys})
        </button>
      </Section>
    </>
  );
}
