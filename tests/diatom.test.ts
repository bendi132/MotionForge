import { describe, expect, it } from 'vitest';
import { Mesh, type BufferGeometry } from 'three';
import { DIATOM_PRESETS, buildDiatom, defaultDiatom } from '../src/model/diatom';
import { sampleModel } from '../src/animation/interpolate';
import { generateMotion, defaultMotion } from '../src/animation/motion';
import { createSampleRig } from '../src/model/sample';
import { modelBasis } from '../src/animation/basis';
import { guessRoles } from '../src/rig/roles';
import { legsFromRoles } from '../src/animation/gait';
import { createDoc } from '../src/core/defaults';
import type { ModelKey } from '../src/core/types';

const geometry = (g: ReturnType<typeof buildDiatom>) => {
  let out: BufferGeometry | null = null;
  g.traverse((o) => { if ((o as Mesh).isMesh && !out) out = (o as Mesh).geometry; });
  return out as unknown as BufferGeometry;
};
const sum = (g: BufferGeometry) => Array.from(g.getAttribute('position').array).reduce((a, b) => a + Math.abs(b), 0);

describe('diatom generator', () => {
  for (const [id, { params }] of Object.entries(DIATOM_PRESETS)) {
    it(`builds a valid mesh for ${id}`, () => {
      const g = geometry(buildDiatom(params));
      const p = g.getAttribute('position').array;
      expect(p.length).toBeGreaterThan(300);
      expect(Array.from(p).every(Number.isFinite)).toBe(true);
      const index = g.getIndex()!.array;
      expect(index.length % 3).toBe(0);
      let top = 0;
      for (let i = 0; i < index.length; i++) top = Math.max(top, index[i]);
      expect(top).toBeLessThan(p.length / 3);
    });
  }
  it('striae and raphe change the surface', () => {
    const plain = geometry(buildDiatom({ ...defaultDiatom(), striae: 0, raphe: 'none', polarNodule: 0, nodule: 0 }));
    const rich = geometry(buildDiatom({ ...defaultDiatom(), striae: 40, raphe: 'both' }));
    expect(Math.abs(sum(plain) - sum(rich))).toBeGreaterThan(1e-3);
  });
});

describe('model motion', () => {
  it('has no motion without keys', () => {
    expect(sampleModel(createDoc().animation, 1)).toBeNull();
  });
  it('glides and rotates between keys', () => {
    const k = (time: number, x: number, q: [number, number, number, number]): ModelKey => ({ id: String(time), time, position: [x, 0, 0], rotation: q, scale: 1, ease: 'linear' });
    const anim = { ...createDoc().animation, modelKeys: [k(0, 0, [0, 0, 0, 1]), k(2, 4, [0, 1, 0, 0])] };
    expect(sampleModel(anim, 1)!.position[0]).toBeCloseTo(2, 5);
    expect(sampleModel(anim, 2)!.position[0]).toBeCloseTo(4, 5);
    const q = sampleModel(anim, 1)!.rotation;
    expect(Math.abs(q[1])).toBeCloseTo(Math.SQRT1_2, 3);
  });
  it('generates keys that travel the requested distance', () => {
    const keys = generateMotion({ ...defaultMotion(), pattern: 'steady', speed: 0.5, wobble: 0, follow: false, duration: 4 } as never);
    expect(keys.length).toBeGreaterThan(1);
    const last = keys[keys.length - 1];
    expect(Math.hypot(last.position[0], last.position[2])).toBeGreaterThan(0.5);
  });
});

describe('body part roles', () => {
  it('guesses roles on the sample ant and derives the leg slots', () => {
    const rig = createSampleRig();
    const basis = modelBasis(rig.front, [0, 0, 0]);
    const bare = rig.bones.map((b) => ({ ...b, role: undefined, name: b.name.replace(/Coxa|Femur|Tibia|Tarsus|Scape|Funiculus|Antenna tip|Head|Thorax|Gaster|Petiole/g, 'Bone') }));
    const named = guessRoles(rig.bones.map((b) => ({ ...b, role: undefined })), basis);
    expect([...named.values()].filter((r) => r === 'leg').length).toBe(rig.bones.filter((b) => b.role === 'leg').length);
    expect([...named.values()].includes('antenna')).toBe(true);
    const legs = legsFromRoles(rig.bones, basis);
    expect(Object.keys(legs).length).toBe(6);
    expect(guessRoles(bare, basis).size).toBe(bare.length);
  });
});
