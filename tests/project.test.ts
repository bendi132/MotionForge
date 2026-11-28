import { describe, expect, it } from 'vitest';
import { createDoc } from '../src/core/defaults';
import { parseProject, serialiseProject } from '../src/project/files';

describe('project file', () => {
  it('keeps scene objects, their keys, water and uploaded files', async () => {
    const doc = createDoc();
    doc.props = [{ id: 'p1', assetId: 'a1', position: [1, 0, 0], rotationY: 0, scale: 1, keys: [{ id: 'k', time: 1, position: [2, 0, 0], rotation: [0, 0, 0, 1], scale: 1, ease: 'smooth' }] }];
    doc.water = { enabled: true, source: { kind: 'prop', id: 'p1' }, rate: 10, gravity: 4, floor: 0, dropRise: 0.02, seed: 3, containers: [] };
    const bytes = serialiseProject(doc, null, [{ id: 'a1', name: 'brush.stl', kind: 'model', files: [{ name: 'brush.stl', data: new Uint8Array([1, 2, 3]) }] }], null);
    const out = await parseProject(bytes);
    expect(out.doc.props[0].keys?.[0].position).toEqual([2, 0, 0]);
    expect(out.doc.water?.source).toEqual({ kind: 'prop', id: 'p1' });
    expect(Array.from(out.assets[0].files[0].data)).toEqual([1, 2, 3]);
  });
});
