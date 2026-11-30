import { useEffect, useState, type ComponentType } from 'react';
import {
  Bone, Box, Camera, Download, Eye, FilePlus, FolderOpen, Images, Microscope, Move3d, Mountain, Palette, Redo2, Route, Save, Sparkles, Undo2, Upload, Type } from 'lucide-react';
import { addKeyframe, deleteKey } from '../animation/actions';
import { deleteBones } from '../rig/actions';
import { newProject, openFiles, saveProject } from '../project/actions';
import { state, useStore, type Mode } from '../state/store';
import { FileButton, MODEL_ACCEPT } from './controls';
import { Viewport } from './Viewport';
import { Timeline } from './Timeline';
import { ModelPanel } from './ModelPanel';
import { DiatomPanel } from './DiatomPanel';
import { MotionPanel } from './MotionPanel';
import { RigPanel } from './RigPanel';
import { AnimatePanel } from './AnimatePanel';
import { ScenePanel } from './ScenePanel';
import { TextPanel } from './TextPanel';
import { MaterialsPanel } from './MaterialsPanel';
import { CameraPanel } from './CameraPanel';
import { AssetsPanel } from './AssetsPanel';
import { AssistantPanel } from './AssistantPanel';
import { ExportDialog } from './ExportDialog';

const MODES: [Mode, string, typeof Box, ComponentType][] = [
  ['model', 'Model', Box, ModelPanel],
  ['diatom', 'Diatom', Microscope, DiatomPanel],
  ['rig', 'Rig', Bone, RigPanel],
  ['animate', 'Animate', Move3d, AnimatePanel],
  ['motion', 'Motion', Route, MotionPanel],
  ['scene', 'Scene', Mountain, ScenePanel],
  ['text', 'Text', Type, TextPanel],
  ['materials', 'Materials', Palette, MaterialsPanel],
  ['camera', 'Camera', Camera, CameraPanel],
  ['assets', 'Assets', Images, AssetsPanel],
  ['assistant', 'Assistant', Sparkles, AssistantPanel],
];

function startPreview() {
  const { setUI, setTime } = state();
  setUI({ preview: true, selectedKey: null });
  setTime(0);
  setUI({ playing: true, edits: {} });
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { ui, setUI, undo, redo } = state();
      if (ui.exportOpen || ui.busy) return;
      const el = e.target as HTMLElement;
      const typing = el.matches('textarea, select, input:not([type=range]):not([type=checkbox])');
      const command = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (command && key === 's') {
        e.preventDefault();
        saveProject();
      } else if (typing) return;
      else if (command && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (command && key === 'y') {
        e.preventDefault();
        redo();
      } else if (command) return;
      else if (key === ' ') {
        e.preventDefault();
        (el as HTMLElement).blur?.();
        setUI({ playing: !ui.playing });
      } else if (key === 'k') addKeyframe();
      else if (key === 'escape' && ui.preview) setUI({ preview: false, playing: false });
      else if (key === 'delete' || key === 'backspace') {
        if (ui.mode === 'rig' && ui.selectedBone) deleteBones([ui.selectedBone]);
        else if (ui.selectedKey) deleteKey(ui.selectedKey.track, ui.selectedKey.time);
      }
    };
    const onLeave = (e: BeforeUnloadEvent) => {
      if (state().ui.dirty) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onLeave);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onLeave);
    };
  }, []);
}

export function App() {
  const mode = useStore((s) => s.ui.mode);
  const preview = useStore((s) => s.ui.preview);
  const exportOpen = useStore((s) => s.ui.exportOpen);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const dirty = useStore((s) => s.ui.dirty);
  const [dropping, setDropping] = useState(false);
  useShortcuts();
  const [, label, , Panel] = MODES.find((m) => m[0] === mode)!;
  const icon = 15;
  return (
    <div
      className={preview ? 'app previewing' : 'app'}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropping(true); } }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropping(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropping(false);
        if (!state().ui.exportOpen) void openFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <header className="topbar">
        <div className="brand"><span>◆</span> MotionForge 3D</div>
        <button onClick={newProject} title="New empty project"><FilePlus size={icon} /> New</button>
        <FileButton accept={MODEL_ACCEPT} onFiles={openFiles} title="Import a model or open a saved project"><Upload size={icon} /> Import</FileButton>
        <FileButton accept=".mforge" onFiles={openFiles} title="Open a saved project"><FolderOpen size={icon} /> Open</FileButton>
        <button onClick={saveProject} title="Save project (Ctrl+S)"><Save size={icon} /> Save{dirty ? ' •' : ''}</button>
        <span className="divider" />
        <button disabled={!canUndo} onClick={() => state().undo()} title="Undo (Ctrl+Z)"><Undo2 size={icon} /> Undo</button>
        <button disabled={!canRedo} onClick={() => state().redo()} title="Redo (Ctrl+Y)"><Redo2 size={icon} /> Redo</button>
        <span className="grow" />
        <button onClick={startPreview} title="Watch the finished video framing"><Eye size={icon} /> Preview</button>
        <button className="primary" onClick={() => state().setUI({ exportOpen: true, playing: false })}><Download size={icon} /> Export MP4</button>
      </header>
      <nav className="sidebar">
        {MODES.map(([id, text, Icon]) => (
          <button key={id} className={mode === id ? 'on' : ''} onClick={() => state().setMode(id)} title={text}>
            <Icon size={19} />
            <span>{text}</span>
          </button>
        ))}
      </nav>
      <Viewport />
      <aside className="panel">
        <h1>{label}</h1>
        <Panel />
      </aside>
      <Timeline />
      {exportOpen && <ExportDialog />}
      {dropping && <div className="dropzone">Drop to import</div>}
    </div>
  );
}
