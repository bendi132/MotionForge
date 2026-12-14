import { useEffect, useRef, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { RenderSettings } from '../core/types';
import { downloadBlob } from '../core/util';
import { engine } from '../engine/Engine';
import { bitrateFor, Cancelled, chooseEncoder, exportVideo, RESOLUTIONS, dimensions, type EncoderKind, type Progress } from '../export/exporter';
import { setDuration } from '../animation/actions';
import { state, useStore } from '../state/store';
import { Select, TextField } from './controls';

type Support = Record<RenderSettings['resolution'], EncoderKind | null>;

export function ExportDialog() {
  const render = useStore((s) => s.doc.render);
  const anim = useStore((s) => s.doc.animation);
  const unsaved = useStore((s) => Object.keys(s.ui.edits).length > 0);
  const [support, setSupport] = useState<Support | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ url: string; blob: Blob; name: string; encoder: EncoderKind } | null>(null);
  const [error, setError] = useState('');
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all((Object.keys(RESOLUTIONS) as RenderSettings['resolution'][]).map(async (r) => [r, await chooseEncoder({ ...render, resolution: r })] as const))
      .then((list) => live && setSupport(Object.fromEntries(list) as Support));
    return () => { live = false; };
  }, [render.fps, render.quality, render.portrait]);
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url); }, [result]);
  useEffect(() => () => abort.current?.abort(), []);

  const set = (patch: Partial<RenderSettings>) => state().edit((d) => ({ render: { ...d.render, ...patch } }), 'render');
  const encoder = support?.[render.resolution];
  const frames = Math.round(render.duration * render.fps);

  const start = async () => {
    if (!engine) return;
    setError('');
    setResult(null);
    setProgress(null);
    setRunning(true);
    state().setUI({ playing: false });
    abort.current = new AbortController();
    try {
      const settings = state().doc.render;
      const out = await exportVideo(engine, settings, setProgress, abort.current.signal);
      const name = `${(settings.filename.replace(/\.mp4$/i, '') || 'animation').replace(/[\\/:*?"<>|]+/g, '_')}.mp4`;
      setResult({ url: URL.createObjectURL(out.blob), blob: out.blob, name, encoder: out.encoder });
      downloadBlob(out.blob, name);
    } catch (err) {
      setError(err instanceof Cancelled ? 'Export cancelled.' : `Export failed: ${err instanceof Error ? err.message : err}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <header>
          <h2>Export MP4 video</h2>
          <button title="Close" disabled={running} onClick={() => state().setUI({ exportOpen: false })}><X size={16} /></button>
        </header>
        <fieldset disabled={running}>
          <Select<RenderSettings['resolution']> label="Resolution" value={render.resolution} onChange={(resolution) => set({ resolution })}
            options={(Object.keys(RESOLUTIONS) as RenderSettings['resolution'][]).map((id) => { const [w, h] = dimensions({ ...render, resolution: id }); return [id, `${w} × ${h}${support && !support[id] ? ' (not supported here)' : ''}`]; })} />
          <Select label="Format" value={render.portrait ? 'portrait' : 'landscape'} options={[['landscape', 'Landscape 16:9'], ['portrait', 'Portrait 9:16']]} onChange={(v) => set({ portrait: v === 'portrait' })} />
          <Select label="Frames per second" value={String(render.fps)} options={[['24', '24'], ['30', '30'], ['60', '60']]} onChange={(v) => set({ fps: Number(v) as RenderSettings['fps'] })} />
          <Select<RenderSettings['quality']> label="Quality" value={render.quality} onChange={(quality) => set({ quality })} options={[['draft', 'Draft (small file)'], ['good', 'Good'], ['high', 'High']]} />
          <TextField label="Duration (s)" type="number" value={String(+render.duration.toFixed(2))} onCommit={(v) => Number(v) > 0 && set({ duration: Math.min(120, Number(v)) })} />
          <TextField label="File name" value={render.filename} onCommit={(filename) => set({ filename })} />
        </fieldset>
        {Math.abs(render.duration - anim.duration) > 0.01 && (
          <p className="hint">
            The animation is {anim.duration.toFixed(1)} s long; {render.duration > anim.duration ? (anim.loop ? 'it will repeat to fill the video.' : 'the last pose will be held.') : 'the video will be shorter.'}{' '}
            <button className="small" onClick={() => setDuration(render.duration)}>Make animation {render.duration} s</button>
          </p>
        )}
        <p className="hint">
          {frames} frames, about {((bitrateFor(render) * render.duration) / 8e6).toFixed(0)} MB.{' '}
          {encoder === undefined ? 'Checking the encoder…' : encoder === 'webcodecs' ? 'Encoder: browser H.264.' : encoder === 'wasm' ? 'Encoder: built-in software H.264 (slower).' : 'This resolution cannot be encoded in this browser.'}
        </p>
        {progress && (running || result) && (
          <div className="progress">
            <progress max={progress.total} value={progress.frame} />
            <span>Frame {progress.frame} / {progress.total}{running && progress.remaining !== null ? ` · about ${Math.ceil(progress.remaining)} s left` : ''}</span>
          </div>
        )}
        {unsaved && <p className="hint">Your unsaved pose is not part of the video. Close this window and press “Add keyframe” to include it.</p>}
        {error && <p className="error">{error}</p>}
        {result && (
          <>
            <video src={result.url} controls loop muted />
            <button className="wide" onClick={() => downloadBlob(result.blob, result.name)}><Download size={15} /> Download {result.name} ({(result.blob.size / 1e6).toFixed(1)} MB)</button>
          </>
        )}
        <footer>
          {running ? <button className="danger" onClick={() => abort.current?.abort()}>Cancel export</button> : (
            <button className="primary" disabled={!encoder} onClick={start}>Render and export</button>
          )}
        </footer>
      </div>
    </div>
  );
}
