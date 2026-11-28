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
