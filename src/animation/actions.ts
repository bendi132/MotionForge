import type { BonePose, CameraKey, Ease, Keyframe, ModelKey, Pose } from '../core/types';
import { addModelKey } from './motion';
import { snapTime, uid } from '../core/util';
import { restPose } from '../rig/skeleton';
import { state } from '../state/store';
import { insertKey, samplePose } from './interpolate';
import { modelBasis } from './basis';
import { generateGait, generatePreset, posePreset, type GaitParams, type Generated, type PosePreset, type PresetName } from './gait';

/** The pose shown in the viewport: keyframed animation plus unsaved edits. */
export function currentPose(): Pose {
  const { doc, ui } = state();
  return { ...samplePose(doc.animation, ui.time), ...ui.edits };
}

const keyFrom = (pose: BonePose, time: number, ease: Ease = 'smooth'): Keyframe => ({
  id: uid('key'), time, ease, r: [...pose.r], t: [...pose.t], s: pose.s,
});

function writeKeys(pose: Pose, ids: string[], time: number) {
  state().edit((doc) => {
    const tracks = { ...doc.animation.tracks };
    for (const id of ids) tracks[id] = insertKey(tracks[id] ?? [], keyFrom(pose[id] ?? restPose(), time));
    return { animation: { ...doc.animation, tracks } };
  });
}

/** Applies pose changes from the viewport or the inspector. */
export function applyPose(changes: Pose) {
  const { ui, setUI } = state();
  if (ui.autoKey) writeKeys({ ...currentPose(), ...changes }, Object.keys(changes), snapTime(ui.time));
  else setUI({ edits: { ...ui.edits, ...changes } });
}

export function addKeyframe() {
  const { doc, ui, setUI, notify } = state();
  // Without bones (or in Motion mode) the keyframe stores the placement of the whole model.
  if (!doc.rig.bones.length || ui.mode === 'motion') return addModelKey();
  const ids = ui.keyScope === 'selected' && ui.selectedBone ? [ui.selectedBone] : doc.rig.bones.map((b) => b.id);
  const time = snapTime(ui.time);
  const pose = currentPose();
  writeKeys(pose, ids, time);
  const edits = { ...ui.edits };
  ids.forEach((id) => delete edits[id]);
  setUI({ edits, selectedKey: { track: ids.length === 1 ? ids[0] : 'all', time } });
}

const near = (a: number, b: number) => Math.abs(a - b) < 1 / 120;

/** Applies `change` to the keys of a track ("all", "camera" or a bone id) found at `time`. */
function mapKeys(track: string, time: number, change: <K extends Keyframe | CameraKey | ModelKey>(keys: K[], hit: K) => K[], merge?: string) {
  state().edit((doc) => {
    const a = doc.animation;
    const apply = <K extends Keyframe | CameraKey | ModelKey>(keys: K[]): K[] => {
      const hit = keys.find((k) => near(k.time, time));
      return hit ? change(keys, hit).sort((x, y) => x.time - y.time) : keys;
    };
    if (track === 'camera') return { animation: { ...a, cameraKeys: apply(a.cameraKeys) } };
    if (track === 'model') return { animation: { ...a, modelKeys: apply(a.modelKeys) } };
    if (track.startsWith('prop:')) {
      const id = track.slice(5);
      return { props: doc.props.map((p) => (p.id === id ? { ...p, keys: apply(p.keys ?? []) } : p)) };
    }
    const tracks = { ...a.tracks };
    for (const id of track === 'all' ? Object.keys(tracks) : [track]) {
      tracks[id] = apply(tracks[id] ?? []);
      if (!tracks[id].length) delete tracks[id];
    }
    return { animation: { ...a, tracks } };
  }, merge);
}

export function deleteKey(track: string, time: number) {
  mapKeys(track, time, (keys, hit) => keys.filter((k) => k !== hit));
  state().setUI({ selectedKey: null, edits: {} });
}

export function moveKey(track: string, from: number, to: number) {
  const target = snapTime(Math.max(0, Math.min(state().doc.animation.duration, to)));
  if (near(from, target)) return from;
  mapKeys(track, from, (keys, hit) => [...keys.filter((k) => k !== hit && !near(k.time, target)), { ...hit, time: target }]);
  state().setUI({ selectedKey: { track, time: target } });
  return target;
}

export function duplicateKey(track: string, from: number, to: number) {
  const { doc, notify } = state();
  const target = snapTime(to);
  if (near(from, target)) return notify('Move the playhead to where the copy should go, then press Duplicate.', 'warn');
  if (target > doc.animation.duration) return;
  mapKeys(track, from, (keys, hit) => [...keys.filter((k) => !near(k.time, target)), { ...hit, id: uid('key'), time: target }]);
  state().setUI({ selectedKey: { track, time: target }, edits: {} });
}

export function setKeyEase(track: string, time: number, ease: Ease, bezier?: [number, number, number, number]) {
  mapKeys(track, time, (keys, hit) => keys.map((k) => (k === hit ? { ...k, ease, bezier: bezier ?? k.bezier } : k)), `ease-${track}-${time}`);
}

export function keyTimes(): number[] {
  const { doc } = state();
  const all = [...Object.values(doc.animation.tracks).flat(), ...doc.animation.cameraKeys, ...doc.animation.modelKeys, ...doc.props.flatMap((p) => p.keys ?? [])].map((k) => k.time);
  return all.sort((a, b) => a - b).filter((t, i, list) => !i || !near(t, list[i - 1]));
}

export function jumpKey(direction: 1 | -1) {
  const { ui, setTime, setUI } = state();
  const times = keyTimes();
  const next = direction > 0 ? times.find((t) => t > ui.time + 1e-3) : [...times].reverse().find((t) => t < ui.time - 1e-3);
  if (next !== undefined) {
    setUI({ playing: false });
    setTime(next);
  }
}

export function setDuration(duration: number) {
  if (!(duration > 0)) return;
  const d = Math.min(120, Math.max(0.5, duration));
  state().edit((doc) => ({
    // Keys beyond the new end are kept, so shortening is not destructive.
    animation: { ...doc.animation, duration: d },
    render: { ...doc.render, duration: d },
  }), 'duration');
  const { ui, setTime } = state();
  if (ui.time > d) setTime(d);
}

function applyGenerated(g: Generated) {
  const { doc, edit, setUI, setTime } = state();
  edit(() => ({
    animation: {
      ...doc.animation,
      duration: g.duration,
      loop: g.loop,
      tracks: g.tracks,
      travel: { enabled: g.speed > 0, speed: +(g.speed * doc.model.scale).toFixed(3), heading: g.heading },
    },
    render: { ...doc.render, duration: g.duration },
  }));
  setTime(0);
  setUI({ edits: {}, selectedKey: null });
}

const basis = () => {
  const { doc } = state();
  return modelBasis(doc.rig.front, doc.model.rotation);
};

/** Runs a generator and reports problems instead of throwing. */
function attempt(run: () => void): boolean {
  try {
    run();
    return true;
  } catch (err) {
    state().notify(err instanceof Error ? err.message : String(err), 'warn');
    return false;
  }
}

export const runPreset = (name: PresetName) =>
  attempt(() => {
    const { doc, ui } = state();
    applyGenerated(generatePreset(name, doc.rig, basis(), doc.animation.duration, ui.selectedBone));
    state().setUI({ playing: true });
  });

export const runGait = (params: GaitParams) =>
  attempt(() => {
    applyGenerated(generateGait(state().doc.rig, basis(), params));
    state().setUI({ playing: true });
  });

export const runPosePreset = (name: PosePreset | 'neutral') =>
  attempt(() => {
    const { doc, setUI } = state();
    const rest: Pose = Object.fromEntries(doc.rig.bones.map((b) => [b.id, restPose()]));
    const pose = name === 'neutral' ? rest : { ...rest, ...posePreset(name, doc.rig, basis()) };
    setUI({ playing: false });
    applyPose(pose);
  });
