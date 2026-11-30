import { describe, expect, it } from 'vitest';
import { alpha } from '../src/scene/textView';
import { createDoc } from '../src/core/defaults';
import type { TextItem } from '../src/core/types';

const line = (over: Partial<TextItem> = {}): TextItem => ({
  id: 't', text: 'Hi', font: 'Arial', size: 6, color: '#fff', bold: false, x: 'center', y: 'top', start: 2, duration: 3, fade: 0.5, ...over,
});

describe('text lines', () => {
  it('are hidden before the start and after the end', () => {
    expect(alpha(line(), 1.9)).toBe(0);
    expect(alpha(line(), 5.1)).toBe(0);
  });

  it('fade in and out over the fade time', () => {
    expect(alpha(line(), 2.25)).toBeCloseTo(0.5);
    expect(alpha(line(), 3.5)).toBe(1);
    expect(alpha(line(), 4.75)).toBeCloseTo(0.5);
  });

  it('without fade they switch on and off at once', () => {
    expect(alpha(line({ fade: 0 }), 2)).toBe(1);
    expect(alpha(line({ fade: 0 }), 4.99)).toBe(1);
  });

  it('a new document has no text lines', () => {
    expect(createDoc().texts).toEqual([]);
  });
});
