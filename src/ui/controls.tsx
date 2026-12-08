import { useEffect, useState, type ReactNode } from 'react';
import { state } from '../state/store';

export function Section({ title, children, open = true }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="section" open={open}>
      <summary>{title}</summary>
      <div className="section-body">{children}</div>
    </details>
  );
}

export function Slider(props: {
  label: string; value: number; min: number; max: number; step?: number; digits?: number;
  onChange: (v: number) => void; title?: string;
}) {
  const { label, value, min, max, step = 0.01, digits = 2, onChange, title } = props;
  return (
    <label className="slider" title={title}>
      <span>{label}</span>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={() => {
          state().beginGesture();
          window.addEventListener('pointerup', () => state().endGesture(), { once: true });
        }}
      />
      <output>{value.toFixed(digits)}</output>
    </label>
  );
}

/** Commits on Enter or when focus leaves, so partial input is never applied. */
export function TextField(props: { value: string; onCommit: (v: string) => void; label?: string; type?: 'text' | 'number' }) {
  const [draft, setDraft] = useState(props.value);
  useEffect(() => setDraft(props.value), [props.value]);
  const commit = () => {
    if (draft.trim() && draft !== props.value) props.onCommit(draft.trim());
    else setDraft(props.value);
  };
  const input = (
    <input
      type={props.type ?? 'text'} value={draft} step="any"
      onChange={(e) => setDraft(e.target.value)} onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && commit()}
    />
  );
  return props.label ? <label className="field"><span>{props.label}</span>{input}</label> : input;
}

export function Select<T extends string>(props: {
  label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; title?: string;
}) {
  return (
    <label className="field" title={props.title}>
      <span>{props.label}</span>
      <select value={props.value} onChange={(e) => props.onChange(e.target.value as T)}>
        {props.options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}

export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <label className="toggle" title={props.title}>
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <span>{props.label}</span>
    </label>
  );
}

export function ColorField(props: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} />
    </label>
  );
}

export function Segmented<T extends string>(props: {
  value: T; options: readonly (readonly [T, string, string?])[]; onChange: (v: T) => void;
}) {
  return (
    <div className="segmented">
      {props.options.map(([v, text, title]) => (
        <button key={v} className={v === props.value ? 'on' : ''} title={title} onClick={() => props.onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

export function FileButton(props: { accept: string; onFiles: (f: File[]) => void; children: ReactNode; className?: string; title?: string }) {
  return (
    <label className={`button ${props.className ?? ''}`} title={props.title}>
      {props.children}
      <input
        type="file" multiple accept={props.accept} hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          props.onFiles(files);
        }}
      />
    </label>
  );
}

export const MODEL_ACCEPT = '.stl,.obj,.mtl,.glb,.gltf,.bin,.png,.jpg,.jpeg,.webp,.svg,.mforge';
