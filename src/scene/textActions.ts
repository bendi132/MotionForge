import type { TextItem } from '../core/types';
import { uid } from '../core/util';
import { state } from '../state/store';

/** Adds a line that starts at the playhead and lasts three seconds. */
export function addText() {
  const item: TextItem = {
    id: uid('text'), text: 'Your text', font: 'Arial', size: 6, color: '#ffffff', bold: false,
    x: 'center', y: 'top', start: state().ui.time, duration: 3, fade: 0.4,
  };
  state().edit((d) => ({ texts: [...d.texts, item] }));
  state().setUI({ selectedText: item.id });
}

export function patchText(id: string, patch: Partial<TextItem>, merge?: string) {
  state().edit((d) => ({ texts: d.texts.map((t) => (t.id === id ? { ...t, ...patch } : t)) }), merge);
}

export function removeText(id: string) {
  state().edit((d) => ({ texts: d.texts.filter((t) => t.id !== id) }));
  state().setUI({ selectedText: null });
}
