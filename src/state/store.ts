import { create } from 'zustand';
import type { Pose, ProjectDoc, SceneProp } from '../core/types';
import { createDoc } from '../core/defaults';
import type { ImportedModel, SourceFile } from '../model/loaders';
import type { DiatomParams } from '../model/diatom';
import { clamp, uid } from '../core/util';

export type Mode = 'model' | 'diatom' | 'rig' | 'animate' | 'motion' | 'scene' | 'text' | 'materials' | 'camera' | 'assets' | 'assistant';
export type RigTool = 'select' | 'draw' | 'chain' | 'paint';

export interface Asset {
  id: string;
  name: string;
  kind: 'model' | 'image';
  files: SourceFile[];
}

export interface LoadedModel {
  data: ImportedModel;
  /** Original files, kept so projects are self-contained. Empty for the built-in sample. */
  files: SourceFile[];
  sample: boolean;
  /** Changes whenever a different model is loaded. */
  key: string;
  /** Set for procedural diatoms, so they can be edited and rebuilt. */
  diatom?: DiatomParams;
}

export interface UIState {
  mode: Mode;
  rigTool: RigTool;
  selectedBone: string | null;
  roleChain?: boolean;
  /** What the Motion tab moves: 'model' or the id of a scene object. */
  motionTarget?: string;
  /** What dragging an object in the viewport does. */
  dragTool?: 'move' | 'turn';
  time: number;
  playing: boolean;
  /** Pose changes that have not been stored in a keyframe yet. */
  edits: Pose;
  selectedKey: { track: string; time: number } | null;
  selectedText: string | null;
  preview: boolean;
  gizmo: 'rotate' | 'translate' | 'none';
  drag: 'ik' | 'fk';
  autoKey: boolean;
  keyScope: 'all' | 'selected';
  insideMesh: boolean;
  autoAttach: boolean;
  symmetry: boolean;
  showSkeleton: boolean;
  showWeights: boolean;
  brushRadius: number;
  brushStrength: number;
  exportOpen: boolean;
  /** The next click in the viewport sets the camera focus. */
  pickFocus?: boolean;
  busy: string | null;
  skinning: boolean;
  dirty: boolean;
}

export interface Notice {
  id: string;
  kind: 'info' | 'error' | 'warn';
  text: string;
}

interface State {
  doc: ProjectDoc;
  past: ProjectDoc[];
  future: ProjectDoc[];
  model: LoadedModel | null;
  assets: Asset[];
  ui: UIState;
  notices: Notice[];
  /** Applies an undoable change. Changes with the same merge key in quick succession form one step. */
  edit(change: (doc: ProjectDoc) => Partial<ProjectDoc>, merge?: string): void;
  /** Applies a change that is not recorded in the undo history (viewport state). */
  patch(change: (doc: ProjectDoc) => Partial<ProjectDoc>): void;
  beginGesture(): void;
  endGesture(): void;
  undo(): void;
  redo(): void;
  setUI(patch: Partial<UIState>): void;
  setTime(time: number): void;
  setMode(mode: Mode): void;
  notify(text: string, kind?: Notice['kind']): void;
  dismiss(id: string): void;
  replaceProject(model: LoadedModel | null, doc: ProjectDoc, assets?: Asset[]): void;
  /** Replaces only the model, keeping rig, animation and scene (used when editing a diatom). */
  swapModel(model: LoadedModel): void;
  addAsset(asset: Asset): void;
}

const initialUI = (): UIState => ({
  mode: 'model', rigTool: 'draw', selectedBone: null, time: 0, playing: false, edits: {}, selectedKey: null, selectedText: null,
  preview: false, gizmo: 'rotate', drag: 'ik', autoKey: false, keyScope: 'all', insideMesh: true, autoAttach: true,
  symmetry: false, showSkeleton: true, showWeights: false, brushRadius: 0.15, brushStrength: 0.5,
  exportOpen: false, busy: null, skinning: false, dirty: false,
});

const HISTORY = 100;
let gesture: { recorded: boolean } | null = null;
let lastMerge = { key: '', at: 0 };

export const useStore = create<State>((set, get) => ({
  doc: createDoc(),
  past: [],
  future: [],
  model: null,
  assets: [],
  ui: initialUI(),
  notices: [],

  edit(change, merge) {
    const { doc, past, ui } = get();
    const next = { ...doc, ...change(doc) };
    const now = Date.now();
    const merged = !!merge && merge === lastMerge.key && now - lastMerge.at < 800;
    lastMerge = { key: merge ?? '', at: now };
    const record = gesture ? !gesture.recorded : !merged;
    if (gesture) gesture.recorded = true;
    set({
      doc: next,
      past: record ? [...past.slice(-HISTORY + 1), doc] : past,
      future: [],
      ui: { ...ui, dirty: true },
    });
  },
  patch(change) {
    const { doc } = get();
    set({ doc: { ...doc, ...change(doc) } });
  },
  beginGesture() {
    gesture = { recorded: false };
    lastMerge = { key: '', at: 0 };
  },
  endGesture() {
    gesture = null;
  },
  undo() {
    const { past, future, doc, ui } = get();
    const previous = past[past.length - 1];
    if (!previous) return;
    lastMerge = { key: '', at: 0 };
    // The viewpoint is not part of history, so undo never moves the camera.
    set({
      doc: { ...previous, camera: doc.camera },
      past: past.slice(0, -1),
      future: [doc, ...future],
      ui: { ...ui, edits: {}, dirty: true, selectedKey: null },
    });
  },
  redo() {
    const { past, future, doc, ui } = get();
    const next = future[0];
    if (!next) return;
    lastMerge = { key: '', at: 0 };
    set({
      doc: { ...next, camera: doc.camera },
      past: [...past, doc],
      future: future.slice(1),
      ui: { ...ui, edits: {}, dirty: true, selectedKey: null },
    });
  },
  setUI(patch) {
    set({ ui: { ...get().ui, ...patch } });
  },
  setTime(time) {
    const { ui, doc } = get();
    const t = clamp(time, 0, doc.animation.duration);
    if (t === ui.time) return;
    // With no keyframes yet, an unsaved pose stays while scrubbing so it can be keyed anywhere.
    const hasKeys = Object.values(doc.animation.tracks).some((k) => k.length);
    set({ ui: { ...ui, time: t, edits: hasKeys ? {} : ui.edits } });
  },
  setMode(mode) {
    const { ui } = get();
    set({ ui: { ...ui, mode, playing: mode === 'rig' || mode === 'model' ? false : ui.playing, showWeights: mode === 'rig' && ui.showWeights } });
  },
  notify(text, kind = 'info') {
    const notice = { id: uid('note'), kind, text };
    set({ notices: [...get().notices.filter((n) => n.text !== text).slice(-3), notice] });
    if (kind === 'info') setTimeout(() => get().dismiss(notice.id), 5000);
  },
  dismiss(id) {
    set({ notices: get().notices.filter((n) => n.id !== id) });
  },
  replaceProject(model, doc, assets) {
    gesture = null;
    const ui = initialUI();
    set({ model, doc, past: [], future: [], assets: assets ?? get().assets, ui: { ...ui, insideMesh: get().ui.insideMesh } });
  },
  swapModel(model) {
    set({ model, ui: { ...get().ui, dirty: true } });
  },
  addAsset(asset) {
    set({ assets: [...get().assets, asset], ui: { ...get().ui, dirty: true } });
  },
}));

export const state = () => useStore.getState();

/** Display name of a scene object: a library organism or an uploaded model. */
export function propName(p: SceneProp, assets: Asset[]): string {
  if (p.diatom) return `Diatom: ${p.diatom.name || 'diatom'}`;
  if (p.bio) return p.bio.kind === 'merismopedia' ? 'Merismopedia colony' : `Oscillatoria (${p.bio.count})`;
  return assets.find((a) => a.id === p.assetId)?.name ?? 'Object';
}
