import { Trash2 } from 'lucide-react';
import { TEXT_FONTS } from '../scene/textView';
import { addText, patchText, removeText } from '../scene/textActions';
import { state, useStore } from '../state/store';
import { ColorField, Section, Select, Slider, TextField, Toggle } from './controls';

export function TextPanel() {
  const texts = useStore((s) => s.doc.texts ?? []);
  const selId = useStore((s) => s.ui.selectedText);
  const sel = texts.find((t) => t.id === selId) ?? null;
  const set = state().setUI;

  return (
    <>
      <Section title="Text lines">
        <button className="primary wide" onClick={addText}>Add text at playhead</button>
        {texts.length === 0 && <p className="hint">Add a line of text, then choose its font, size, and how long it stays on the timeline.</p>}
        <div className="text-list">
          {texts.map((t) => (
            <button key={t.id} className={t.id === selId ? 'on' : ''} onClick={() => set({ selectedText: t.id })}>
              <span>{t.text.split('\n')[0].slice(0, 28) || '(empty)'}</span>
              <small>{t.start.toFixed(1)} – {(t.start + t.duration).toFixed(1)} s</small>
            </button>
          ))}
        </div>
      </Section>
      {sel && (
        <Section title="Selected text">
          <label className="field"><span>Text</span><TextField value={sel.text} onCommit={(v) => patchText(sel.id, { text: v.slice(0, 120) || ' ' })} /></label>
          <Select label="Font" value={sel.font} options={TEXT_FONTS} onChange={(font) => patchText(sel.id, { font })} />
          <Slider label="Size (% of frame height)" min={2} max={30} step={0.5} digits={1} value={sel.size} onChange={(size) => patchText(sel.id, { size }, 'textSize')} />
          <ColorField label="Colour" value={sel.color} onChange={(color) => patchText(sel.id, { color }, 'textColor')} />
          <Toggle label="Bold" checked={sel.bold} onChange={(bold) => patchText(sel.id, { bold })} />
          <Toggle label="Italic" checked={!!sel.italic} onChange={(italic) => patchText(sel.id, { italic })} />
          <Select label="Horizontal" value={sel.x} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={(x) => patchText(sel.id, { x })} />
          <Slider label="Shift right (% of height)" min={-60} max={60} step={1} digits={0} value={sel.ox ?? 0} onChange={(ox) => patchText(sel.id, { ox }, 'textOx')} />
          <Slider label="Shift up (% of height)" min={-60} max={60} step={1} digits={0} value={sel.oy ?? 0} onChange={(oy) => patchText(sel.id, { oy }, 'textOy')} />
          <Select label="Vertical" value={sel.y} options={[['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']]} onChange={(y) => patchText(sel.id, { y })} />
        </Section>
      )}
      {sel && (
        <Section title="Timing">
          <label className="field"><span>Starts at (s)</span><TextField type="number" value={String(+sel.start.toFixed(2))} onCommit={(v) => patchText(sel.id, { start: Math.max(0, Number(v) || 0) })} /></label>
          <label className="field"><span>Shown for (s)</span><TextField type="number" value={String(+sel.duration.toFixed(2))} onCommit={(v) => patchText(sel.id, { duration: Math.max(0.1, Number(v) || 0.1) })} /></label>
          <Slider label="Fade in and out (s)" min={0} max={2} step={0.1} digits={1} value={sel.fade} onChange={(fade) => patchText(sel.id, { fade }, 'textFade')} />
          <button className="wide" onClick={() => patchText(sel.id, { start: +state().ui.time.toFixed(2) })}>Start at playhead</button>
          <button className="wide" onClick={() => patchText(sel.id, { duration: Math.max(0.1, +(state().doc.animation.duration - sel.start).toFixed(2)) })}>Show until the end</button>
          <button className="wide danger" onClick={() => removeText(sel.id)}><Trash2 size={14} /> Delete this text</button>
        </Section>
      )}
    </>
  );
}
