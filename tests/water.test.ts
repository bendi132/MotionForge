import { describe, expect, it } from 'vitest';
import { WaterSim } from '../src/scene/waterSim';
import type { WaterSettings } from '../src/core/types';

const setup = (over: Partial<WaterSettings> = {}): WaterSettings => ({
  enabled: true, source: { kind: 'point', position: [0, 2, 0] }, rate: 20, gravity: 4, floor: 0, dropRise: 0.02, seed: 7,
  containers: [{ id: 'tube', position: [0, 0, 0], radius: 0.25, height: 1.5, level: 0 }], ...over,
});
const fixed = () => [0, 2, 0] as [number, number, number];

describe('water simulation', () => {
  it('fills the tube as drops land in it, and never lowers the level', () => {
    const w = setup();
    const sim = new WaterSim();
    let last = 0;
    for (const t of [0.5, 1, 2, 3, 4]) {
      sim.advance(t, w, fixed);
      const level = sim.levels.get('tube')!;
      expect(level).toBeGreaterThanOrEqual(last);
      last = level;
    }
    expect(last).toBeGreaterThan(0);
  });

  it('gives the same result for the same settings (deterministic, so exports repeat)', () => {
    const a = new WaterSim();
    const b = new WaterSim();
    a.advance(3, setup(), fixed);
    b.advance(3, setup(), fixed);
    expect(a.levels.get('tube')).toBe(b.levels.get('tube'));
    expect(a.drops.length).toBe(b.drops.length);
  });

  it('restarts from the beginning when the time goes back', () => {
    const fresh = new WaterSim();
    fresh.advance(1, setup(), fixed);
    const scrubbed = new WaterSim();
    scrubbed.advance(4, setup(), fixed);
    scrubbed.advance(1, setup(), fixed);
    expect(scrubbed.levels.get('tube')).toBe(fresh.levels.get('tube'));
  });

  it('keeps the liquid inside the tube height', () => {
    const sim = new WaterSim();
    sim.advance(60, setup({ rate: 40, dropRise: 0.2 }), fixed);
    expect(sim.levels.get('tube')).toBeLessThanOrEqual(1.5);
  });
});

import { buildHeightField, heightAt, EMPTY } from '../src/scene/waterSim';

/** A tilted slab: x from -1 to 1, top surface falling from y=1.0 at x=-1 to y=0.6 at x=1. */
const slab = () => {
  const pos = [-1, 1, -0.6, 1, 0.6, -0.6, 1, 0.6, 0.6, -1, 1, 0.6];
  return buildHeightField(pos, [0, 1, 2, 0, 2, 3])!;
};

describe('height map', () => {
  it('measures the top of the stone and is empty beside it', () => {
    const f = slab();
    expect(heightAt(f, 0, 0)).toBeGreaterThan(0.75);
    expect(heightAt(f, 0, 0)).toBeLessThan(0.85);
    expect(heightAt(f, 3, 0)).toBe(EMPTY);
  });
});

describe('water on a stone', () => {
  it('runs downhill, drips off the low edge and fills a tube below it', () => {
    const f = slab();
    const w = setup({
      source: { kind: 'point', position: [-0.5, 1.6, 0] },
      containers: [{ id: 'tube', position: [1.25, 0, 0], radius: 0.3, height: 1.2, level: 0 }],
      dropRise: 0.02,
    });
    const sim = new WaterSim();
    sim.advance(8, w, () => [-0.5, 1.6, 0], f);
    expect(sim.levels.get('tube')!).toBeGreaterThan(0.02);
  });

  it('does not fill a tube that is behind the high edge', () => {
    const f = slab();
    const w = setup({ containers: [{ id: 'tube', position: [-1.3, 0, 0], radius: 0.2, height: 1.2, level: 0 }] });
    const sim = new WaterSim();
    sim.advance(8, w, () => [-0.5, 1.6, 0], f);
    expect(sim.levels.get('tube')).toBe(0);
  });
});
