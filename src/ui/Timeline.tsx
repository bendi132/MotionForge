import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { ChevronsLeft, ChevronsRight, Copy, Diamond, Pause, Play, Repeat, Rewind, Square, Trash2 } from 'lucide-react';
import { addKeyframe, deleteKey, duplicateKey, jumpKey, moveKey, setDuration } from '../animation/actions';
import { snapTime } from '../core/util';
import { propName, state, useStore } from '../state/store';
import { TextField } from './controls';

export function Timeline() {
  const anim = useStore((s) => s.doc.animation);
  const bones = useStore((s) => s.doc.rig.bones);
  const props = useStore((s) => s.doc.props);
  const texts = useStore((s) => s.doc.texts ?? []);
  const shots = useStore((s) => s.doc.shots ?? []);
  const selText = useStore((s) => s.ui.selectedText);
  const assets = useStore((s) => s.assets);
  const time = useStore((s) => s.ui.time);
  const playing = useStore((s) => s.ui.playing);
  const selected = useStore((s) => s.ui.selectedKey);
  const selectedBone = useStore((s) => s.ui.selectedBone);
  const unsaved = useStore((s) => Object.keys(s.ui.edits).length > 0);
  const lanes = useRef<HTMLDivElement>(null);
  const d = anim.duration;
  const set = state().setUI;

  const timeAt = (clientX: number) => {
    const r = lanes.current!.getBoundingClientRect();
    return snapTime(Math.max(0, Math.min(1, (clientX - r.left) / r.width)) * d);
  };
  const follow = (move: (e: PointerEvent) => void, done?: () => void) => {
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', () => {
      window.removeEventListener('pointermove', move);
      done?.();
    }, { once: true });
  };
  const scrub = (e: ReactPointerEvent) => {
    set({ playing: false });
    state().setTime(timeAt(e.clientX));
    follow((m) => state().setTime(timeAt(m.clientX)));
  };
  const dragKey = (e: ReactPointerEvent, track: string, from: number) => {
    e.stopPropagation();
    set({ playing: false, selectedKey: { track, time: from }, selectedBone: track === 'all' || track === 'camera' || track === 'model' || track.startsWith('prop:') ? state().ui.selectedBone : track });
    state().setTime(from);
    let current = from;
    let moved = false;
    state().beginGesture();
    follow((m) => {
      if (!moved && Math.abs(m.clientX - e.clientX) < 4) return;
      moved = true;
      current = moveKey(track, current, timeAt(m.clientX));
      state().setTime(current);
    }, () => state().endGesture());
  };

  const summary = [...new Set(Object.values(anim.tracks).flat().map((k) => Math.round(k.time * 1000) / 1000))];
  const rows: { id: string; label: string; times: number[]; span?: [number, number]; marks?: [number, string][] }[] = [
    { id: 'all', label: 'All bones', times: summary },
    { id: 'model', label: 'Model motion', times: anim.modelKeys.map((k) => k.time) },
    ...props.filter((p) => p.keys?.length).map((p) => ({ id: `prop:${p.id}`, label: propName(p, assets), times: (p.keys ?? []).map((k) => k.time) })),
    { id: 'camera', label: 'Camera', times: anim.cameraKeys.map((k) => k.time) },
    ...(shots.length ? [{ id: 'shots', label: 'Locations', times: [] as number[], marks: shots.map((x) => [x.start, x.name] as [number, string]) }] : []),
    ...texts.map((t) => ({ id: `text:${t.id}`, label: `Text: ${t.text.split('\n')[0].slice(0, 14)}`, times: [], span: [t.start, t.start + t.duration] as [number, number] })),
    ...bones.filter((b) => anim.tracks[b.id]?.length || b.id === selectedBone).map((b) => ({ id: b.id, label: b.name, times: (anim.tracks[b.id] ?? []).map((k) => k.time) })),
  ];
  const step = d <= 6 ? 0.5 : d <= 15 ? 1 : d <= 40 ? 5 : 10;
  const ticks = Array.from({ length: Math.floor(d / step + 1e-6) + 1 }, (_, i) => i * step);
  const pct = (t: number) => `${(t / d) * 100}%`;
  const target = () => selected ?? { track: 'all', time };
  const icon = 16;

  return (
    <div className="timeline">
      <div className="transport">
        <button title="Rewind to start" onClick={() => state().setTime(0)}><Rewind size={icon} /></button>
        <button title="Previous keyframe" onClick={() => jumpKey(-1)}><ChevronsLeft size={icon} /></button>
        <button className="play" title="Play / pause (Space)" onClick={() => {
          if (!playing && time >= d - 1e-3) state().setTime(0);
          set({ playing: !playing });
        }}>{playing ? <Pause size={icon} /> : <Play size={icon} />}</button>
        <button title="Stop" onClick={() => { set({ playing: false }); state().setTime(0); }}><Square size={icon} /></button>
        <button title="Next keyframe" onClick={() => jumpKey(1)}><ChevronsRight size={icon} /></button>
        <button title="Loop playback" className={anim.loop ? 'on' : ''} onClick={() => state().edit((x) => ({ animation: { ...x.animation, loop: !x.animation.loop } }))}><Repeat size={icon} /></button>
        <span className="clock">{time.toFixed(2)} s</span>
        <label className="duration">Duration <TextField type="number" value={String(+d.toFixed(2))} onCommit={(v) => setDuration(Number(v))} /> s</label>
        <span className="grow" />
        {unsaved && <span className="unsaved">Unsaved pose</span>}
        <button className="primary" title="Add keyframe (K)" onClick={addKeyframe}><Diamond size={14} /> Add keyframe</button>
        <button title="Copy the selected keyframe to the playhead" disabled={!selected} onClick={() => selected && duplicateKey(selected.track, selected.time, time)}><Copy size={icon} /> Duplicate</button>
        <button title="Delete the selected keyframe (Delete)" disabled={!selected} onClick={() => deleteKey(target().track, target().time)}><Trash2 size={icon} /> Delete</button>
      </div>
      <div className="tracks">
        <div className="labels">
          <div className="ruler" />
          {rows.map((r) => (
            <div key={r.id} className={r.id === selectedBone ? 'label on' : 'label'} onClick={() => (r.id.startsWith('text:') ? set({ selectedText: r.id.slice(5) }) : r.id !== 'all' && r.id !== 'camera' && r.id !== 'model' && !r.id.startsWith('prop:') && set({ selectedBone: r.id }))}>{r.label}</div>
          ))}
        </div>
        <div className="lanes" ref={lanes} onPointerDown={scrub}>
          <div className="ruler">
            {ticks.map((t) => <span key={t} style={{ left: pct(t) }}>{+t.toFixed(1)}</span>)}
          </div>
          {rows.map((r) => (
            <div key={r.id} className="lane">
              {r.marks?.map(([t, n]) => <i key={`m${t}${n}`} className="cut" style={{ left: pct(t) }} title={`${n}: ${t.toFixed(2)} s`} />)}
              {r.span && (
                <i className={`span ${selText === r.id.slice(5) ? 'on' : ''}`} title={`${r.label}: ${r.span[0].toFixed(2)} – ${r.span[1].toFixed(2)} s`}
                  style={{ left: pct(r.span[0]), width: `${(Math.max(0, Math.min(d, r.span[1]) - r.span[0]) / d) * 100}%` }}
                  onPointerDown={(e) => { e.stopPropagation(); set({ selectedText: r.id.slice(5) }); }} />
              )}
              {r.times.filter((t) => t <= d + 1e-3).map((t) => (
                <i
                  key={t}
                  className={`key ${r.id === 'camera' ? 'camera' : r.id === 'model' || r.id.startsWith('prop:') ? 'model' : ''} ${selected && selected.track === r.id && Math.abs(selected.time - t) < 1 / 120 ? 'on' : ''}`}
                  style={{ left: pct(t) }} title={`${r.label}: ${t.toFixed(2)} s`}
                  onPointerDown={(e) => dragKey(e, r.id, t)}
                />
              ))}
            </div>
          ))}
          <div className="playhead" style={{ left: pct(time) }} />
        </div>
      </div>
    </div>
  );
}
