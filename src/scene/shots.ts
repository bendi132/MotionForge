import type { EffectSettings, EnvironmentSettings, LightingSettings, ProjectDoc, Shot } from '../core/types';
import { ENVIRONMENTS, environmentFor, lightingFor } from './presets';
import { uid } from '../core/util';

export interface Look {
  key: string;
  environment: EnvironmentSettings;
  lighting: LightingSettings;
  effects: EffectSettings;
}

/** The location that is on screen at `time`: the last shot that has started, or the opening location. */
export function lookAt(doc: ProjectDoc, time: number): Look {
  let best: Shot | null = null;
  for (const s of doc.shots ?? []) if (s.start <= time + 1e-6 && (!best || s.start >= best.start)) best = s;
  return best ? { key: best.id, environment: best.environment, lighting: best.lighting, effects: best.effects } : { key: 'base', environment: doc.environment, lighting: doc.lighting, effects: doc.effects };
}

export function makeShot(preset: string, start: number, seed: number, name?: string): Shot {
  const p = ENVIRONMENTS[preset] ?? ENVIRONMENTS.forest;
  return { id: uid('shot'), name: name ?? p.label, start, environment: { ...environmentFor(preset), seed }, lighting: lightingFor(p.lighting), effects: { ...p.effects } };
}
