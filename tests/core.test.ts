import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { createSampleRig } from '../src/model/sample';
import { solveIK } from '../src/rig/ik';
import { computeDeltas, copyChain, makeBone, moveJoint, poseFromDelta, removeBone, restPose, v3 } from '../src/rig/skeleton';
import { buildTopology, computeWeights } from '../src/rig/skinning';
import { samplePose, sampleTrack } from '../src/animation/interpolate';
import { modelBasis } from '../src/animation/basis';
import { detectLegs, generatePreset, legChains } from '../src/animation/gait';
import { defaultSkin, createDoc } from '../src/core/defaults';
import { parseLocally, validateCommands } from '../src/assistant/commands';
import type { Keyframe } from '../src/core/types';

const a = makeBone({ name: 'a', head: [0, 0, 0], tail: [1, 0, 0] });
const b = makeBone({ name: 'b', head: [1, 0, 0], tail: [2, 0, 0], parentId: a.id });
const quarter: [number, number, number, number] = [0, 0, Math.SQRT1_2, Math.SQRT1_2];

describe('skeleton', () => {
  it('carries children with their parent', () => {
    const d = computeDeltas([b, a], { [a.id]: { ...restPose(), r: quarter } });
    const tip = v3(b.tail).applyMatrix4(d.get(b.id)!);
    expect(tip.distanceTo(new Vector3(0, 2, 0))).toBeLessThan(1e-6);
  });
  it('converts a matrix back into the same pose', () => {
    const pose = { r: quarter, t: [0.2, 0.3, -0.1] as [number, number, number], s: 1.4 };
    const delta = computeDeltas([b], { [b.id]: pose }).get(b.id)!;
    const back = poseFromDelta(b, delta);
    pose.t.forEach((v, i) => expect(back.t[i]).toBeCloseTo(v, 6));
    expect(back.s).toBeCloseTo(1.4, 6);
  });
  it('keeps connected joints together and re-parents on delete', () => {
    const moved = moveJoint([a, b], a.id, 'tail', [1, 1, 0]);
    expect(moved[1].head).toEqual([1, 1, 0]);
    const c = makeBone({ name: 'c', head: [2, 0, 0], tail: [3, 0, 0], parentId: b.id });
    expect(removeBone([a, b, c], b.id)[1].parentId).toBe(a.id);
  });
  it('mirrors a chain', () => {
    const copy = copyChain([a, b], a.id, { mirrorAxis: 0, center: 0 });
    expect(copy[1].tail[0]).toBe(-2);
    expect(copy[1].parentId).toBe(copy[0].id);
  });
});

describe('inverse kinematics', () => {
  it('reaches a target within the limb length', () => {
    const target = new Vector3(0.8, 1.1, 0.3);
    const pose = solveIK([a, b], {}, [a, b], target, 60);
    const d = computeDeltas([a, b], pose);
    expect(v3(b.tail).applyMatrix4(d.get(b.id)!).distanceTo(target)).toBeLessThan(0.01);
  });
});

describe('skinning', () => {
  // A strip of triangles along X, plus a separate triangle far away.
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= 20; i++) positions.push(i / 10, 0, 0, i / 10, 0.1, 0);
  for (let i = 0; i < 20; i++) {
    const k = i * 2;
    index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  positions.push(2, 3, 0, 2.1, 3, 0, 2, 3.1, 0);
  index.push(42, 43, 44);
  const topo = buildTopology(new Float32Array(positions), new Uint32Array(index));
  const weightOf = (w: ReturnType<typeof computeWeights>, v: number, bone: number) =>
    [0, 1, 2, 3].reduce((s, k) => s + (w.indices[v * 4 + k] === bone ? w.weights[v * 4 + k] : 0), 0);

  it('finds separate parts', () => expect(topo.partCount).toBe(2));
  it('blends smoothly at the joint and stays local at the ends', () => {
    const w = computeWeights(topo, [a, b], defaultSkin());
    for (let v = 0; v < 45; v++) expect(weightOf(w, v, 0) + weightOf(w, v, 1)).toBeCloseTo(1, 5);
    expect(weightOf(w, 0, 0)).toBeGreaterThan(0.99);
    expect(weightOf(w, 40, 1)).toBeGreaterThan(0.99);
    expect(weightOf(w, 20, 0)).toBeGreaterThan(0.2);
    expect(weightOf(w, 20, 0)).toBeLessThan(0.8);
  });
  it('gives each part exactly one bone in rigid mode, with manual overrides', () => {
    const rigid = computeWeights(topo, [a, b], { ...defaultSkin(), mode: 'rigid', parts: { '1': a.id } });
    expect(weightOf(rigid, 43, 0)).toBe(1);
    expect(rigid.weights.filter((x) => x > 0).length).toBe(45);
  });
  it('applies painted corrections', () => {
    const w = computeWeights(topo, [a, b], { ...defaultSkin(), paint: [{ boneId: b.id, point: [0, 0, 0], radius: 0.3, strength: 1 }] });
    expect(weightOf(w, 0, 1)).toBeCloseTo(1, 5);
  });
});

describe('interpolation', () => {
  const key = (time: number, x: number, ease: Keyframe['ease'] = 'linear'): Keyframe => ({ id: String(time), time, ease, ...restPose(), t: [x, 0, 0] });
  it('interpolates linearly and holds the ends', () => {
    const keys = [key(1, 0), key(3, 2)];
    expect(sampleTrack(keys, 2, 4, false).t[0]).toBeCloseTo(1);
    expect(sampleTrack(keys, 0, 4, false).t[0]).toBe(0);
    expect(sampleTrack(keys, 4, 4, false).t[0]).toBe(2);
  });
  it('wraps from the last key to the first when looping', () => {
    const keys = [key(0, 0, 'smooth'), key(2, 2, 'smooth')];
    expect(sampleTrack(keys, 3, 4, true).t[0]).toBeCloseTo(1);
    expect(sampleTrack(keys, 3.999, 4, true).t[0]).toBeCloseTo(0, 2);
  });
  it('eases in', () => expect(sampleTrack([key(0, 0, 'easeIn'), key(2, 8)], 1, 4, false).t[0]).toBeCloseTo(1));
});

describe('walking', () => {
  const rig = createSampleRig();
  const basis = modelBasis('+z', [0, 0, 0]);
  it('detects the six legs of the sample ant', () => expect(detectLegs(rig.bones, basis)).toEqual(rig.legs));
  it('generates a seamless tripod gait', () => {
    const g = generatePreset('walk', rig, basis, 2, null);
    const anim = { ...createDoc().animation, duration: 2, tracks: g.tracks };
    const tips = (t: number) => {
      const d = computeDeltas(rig.bones, samplePose(anim, t));
      return legChains(rig).map((l) => v3(l.chain.at(-1)!.tail).applyMatrix4(d.get(l.chain.at(-1)!.id)!));
    };
    tips(0).forEach((p, i) => expect(p.distanceTo(tips(1.9999)[i])).toBeLessThan(0.01));
    for (let t = 0; t < 2; t += 0.05) expect(tips(t).filter((p) => p.y < 0.06).length).toBeGreaterThanOrEqual(3);
    expect(g.speed).toBeGreaterThan(0);
  });
  it('explains what is missing', () => {
    expect(() => generatePreset('walk', { ...rig, legs: {} }, basis, 2, null)).toThrow(/legs/i);
  });
});

describe('assistant', () => {
  it('understands the example requests', () => {
    expect(parseLocally('Make the ant walk slowly across the moss').map((c) => c.type)).toEqual(['environment', 'gait']);
    expect(parseLocally('Create a 10-second idle animation')).toEqual([{ type: 'duration', seconds: 10 }, { type: 'motion', name: 'idle' }]);
    expect(parseLocally('Make the camera follow the insect')).toEqual([{ type: 'camera', shot: 'track' }]);
  });
  it('rejects invalid commands', () => {
    expect(() => validateCommands([{ type: 'delete-everything' }], [])).toThrow();
    expect(() => validateCommands([{ type: 'rotate', bone: 'nope', time: 0, degrees: [0, 0, 0] }], ['a'])).toThrow();
    expect(validateCommands([{ type: 'duration', seconds: 9999 }], [])).toEqual([{ type: 'duration', seconds: 120 }]);
  });
});
