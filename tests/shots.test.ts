import { describe, expect, it } from 'vitest';
import { createDoc } from '../src/core/defaults';
import { lookAt, makeShot } from '../src/scene/shots';

describe('location changes', () => {
  it('use the opening location until a shot starts, then the latest started shot', () => {
    const doc = createDoc();
    doc.shots = [makeShot('white', 5, 1), makeShot('microscope', 2, 2)];
    expect(lookAt(doc, 1).key).toBe('base');
    expect(lookAt(doc, 2).environment.preset).toBe('microscope');
    expect(lookAt(doc, 4.9).environment.preset).toBe('microscope');
    expect(lookAt(doc, 5).environment.preset).toBe('white');
  });
  it('keep the same objects while a shot is active, so nothing is rebuilt', () => {
    const doc = createDoc();
    doc.shots = [makeShot('white', 1, 1)];
    expect(lookAt(doc, 2).environment).toBe(lookAt(doc, 3).environment);
  });
});
