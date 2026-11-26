import { ENVIRONMENTS, LIGHTING, lightingFor } from '../scene/presets';
import { defaultGait, type GaitKind } from '../animation/gait';
import { runGait, runPreset, setDuration } from '../animation/actions';
import { applyEnvironment, autoCamera, cinematicShot, setCameraMode } from '../scene/actions';
import { engine } from '../engine/Engine';
import { insertKey } from '../animation/interpolate';
import { Euler, Quaternion } from 'three';
import { clamp, snapTime, uid } from '../core/util';
import { restPose } from '../rig/skeleton';
import { state } from '../state/store';
import type { ViewName } from '../scene/camera';

const SHOTS = ['front', 'side', 'top', 'threeQuarter', 'closeup', 'track', 'orbit', 'cinematic'] as const;
const MOTIONS = ['idle', 'fly', 'turn', 'jump', 'mechanical'] as const;
const GAITS = ['walk', 'run', 'crawl'] as const;

export type Command =
  | { type: 'environment'; id: string }
  | { type: 'lighting'; id: string }
  | { type: 'duration'; seconds: number }
  | { type: 'gait'; gait: GaitKind; pace: number; heading: number }
  | { type: 'motion'; name: (typeof MOTIONS)[number] }
  | { type: 'rotate'; bone: string; time: number; degrees: [number, number, number] }
  | { type: 'camera'; shot: (typeof SHOTS)[number] };

const ORDER = ['environment', 'lighting', 'duration', 'gait', 'motion', 'rotate', 'camera'];

/** Accepts only well-formed commands, whatever produced them. */
export function validateCommands(input: unknown, boneNames: string[]): Command[] {
  const list = Array.isArray(input) ? input : (input as { commands?: unknown })?.commands;
  if (!Array.isArray(list)) throw new Error('The assistant did not return a list of commands.');
  const num = (v: unknown, min: number, max: number, fallback?: number) => {
    if (typeof v === 'number' && Number.isFinite(v)) return clamp(v, min, max);
    if (fallback !== undefined) return fallback;
    throw new Error('A command has a missing or invalid number.');
  };
  const one = <T extends string>(v: unknown, allowed: readonly T[]): T => {
    if (allowed.includes(v as T)) return v as T;
    throw new Error(`Unknown value "${String(v)}".`);
  };
  return list.slice(0, 40).map((raw): Command => {
    const c = (raw ?? {}) as Record<string, unknown>;
    switch (c.type) {
      case 'environment': return { type: c.type, id: one(c.id, Object.keys(ENVIRONMENTS)) };
      case 'lighting': return { type: c.type, id: one(c.id, Object.keys(LIGHTING)) };
      case 'duration': return { type: c.type, seconds: num(c.seconds, 0.5, 120) };
      case 'gait': return { type: c.type, gait: one(c.gait, GAITS), pace: num(c.pace, 0.25, 3, 1), heading: num(c.heading, -180, 180, 0) };
      case 'motion': return { type: c.type, name: one(c.name, MOTIONS) };
      case 'rotate': {
        const d = c.degrees as unknown[];
        if (!Array.isArray(d) || d.length !== 3) throw new Error('A rotation needs three angles.');
        return { type: c.type, bone: one(c.bone, boneNames), time: num(c.time, 0, 120), degrees: [num(d[0], -180, 180), num(d[1], -180, 180), num(d[2], -180, 180)] };
      }
      case 'camera': return { type: c.type, shot: one(c.shot, SHOTS) };
      default: throw new Error(`Unknown command "${String(c.type)}".`);
    }
  }).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
}

const find = (text: string, table: [RegExp, string][]) => table.find(([re]) => re.test(text))?.[1];

/** Understands common English requests without any network connection. */
export function parseLocally(prompt: string): Command[] {
  const t = prompt.toLowerCase();
  const out: Command[] = [];
  const environment = find(t, [
    [/rain ?forest|jungle/, 'rainforest'], [/moss|forest/, 'forest'], [/desert|sand|dune/, 'desert'], [/rock|stone|mountain/, 'rocky'],
    [/under ?water|ocean|sea\b/, 'underwater'], [/pond|fresh ?water|lily/, 'pond'], [/\blab|laboratory/, 'laboratory'],
    [/studio/, 'studio'], [/white|clean background/, 'white'], [/abstract/, 'abstract'],
  ]);
  if (environment) out.push({ type: 'environment', id: environment });
  const lighting = find(t, [
    [/sunset|sunrise|golden hour/, 'sunset'], [/moon|night/, 'moonlight'], [/dramatic/, 'studio'],
    [/daylight|sunny/, 'daylight'], [/soft light/, 'scientific'], [/macro light|cinematic light/, 'macro'],
  ]);
  if (lighting) out.push({ type: 'lighting', id: lighting });
  const seconds = t.match(/(\d+(?:\.\d+)?)[\s-]*(?:seconds?|secs?|s)\b/);
  if (seconds) out.push({ type: 'duration', seconds: clamp(Number(seconds[1]), 0.5, 120) });
  const pace = /slow/.test(t) ? 0.6 : /fast|quick|hurr/.test(t) ? 1.6 : 1;
  const gait = find(t, [[/crawl|creep/, 'crawl'], [/\brun|sprint|scurr/, 'run'], [/walk|march|stroll/, 'walk']]) as GaitKind | undefined;
  if (gait) out.push({ type: 'gait', gait, pace, heading: /backward/.test(t) ? 180 : 0 });
  else {
    const motion = find(t, [[/\bfly|flying|flap/, 'fly'], [/jump|hop\b|leap/, 'jump'], [/\bturn(?!table)/, 'turn'], [/idle|breath|rest/, 'idle'], [/spin|mechanical/, 'mechanical']]);
    if (motion) out.push({ type: 'motion', name: motion as (typeof MOTIONS)[number] });
  }
  const shot = find(t, [
    [/cinematic (shot|camera|tracking)|tracking shot/, 'cinematic'], [/close[\s-]?up/, 'closeup'], [/follow|track/, 'track'],
    [/orbit|circle around|rotate around|turntable/, 'orbit'], [/top view|from above/, 'top'], [/side view|from the side/, 'side'],
    [/front view|from the front/, 'front'], [/three[\s-]quarter/, 'threeQuarter'],
  ]);
  if (shot) out.push({ type: 'camera', shot: shot as (typeof SHOTS)[number] });
  return out.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
}

export function describe(c: Command): string {
  switch (c.type) {
    case 'environment': return `Set the scene to “${ENVIRONMENTS[c.id].label}”`;
    case 'lighting': return `Use “${LIGHTING[c.id].label}” lighting`;
    case 'duration': return `Set the duration to ${c.seconds} s`;
    case 'gait': return `Generate a ${c.pace < 1 ? 'slow ' : c.pace > 1 ? 'fast ' : ''}${c.gait} cycle (replaces bone keyframes)`;
    case 'motion': return `Generate the “${c.name}” animation (replaces bone keyframes)`;
    case 'rotate': return `Key “${c.bone}” at ${c.time} s, rotated ${c.degrees.join('°, ')}°`;
    case 'camera': return `Camera: ${c.shot === 'threeQuarter' ? 'three-quarter view' : c.shot}`;
  }
}

export function runCommand(c: Command): boolean {
  const { edit, doc } = state();
  switch (c.type) {
    case 'environment': applyEnvironment(c.id); return true;
    case 'lighting': edit(() => ({ lighting: lightingFor(c.id) })); return true;
    case 'duration': setDuration(c.seconds); return true;
    case 'gait': {
      const params = defaultGait(c.gait, state().doc.animation.duration);
      return runGait({ ...params, cycleTime: params.cycleTime / c.pace, heading: c.heading });
    }
    case 'motion': return runPreset(c.name);
    case 'rotate': {
      const bone = doc.rig.bones.find((b) => b.name === c.bone);
      if (!bone) return false;
      const q = new Quaternion().setFromEuler(new Euler(...(c.degrees.map((d) => (d * Math.PI) / 180) as [number, number, number])));
      const time = snapTime(Math.min(c.time, doc.animation.duration));
      const key = { ...restPose(), r: [q.x, q.y, q.z, q.w] as [number, number, number, number], id: uid('key'), time, ease: 'smooth' as const };
      edit(() => ({ animation: { ...doc.animation, tracks: { ...doc.animation.tracks, [bone.id]: insertKey(doc.animation.tracks[bone.id] ?? [], key) } } }));
      return true;
    }
    case 'camera':
      if (!engine) return false;
      if (c.shot === 'cinematic') cinematicShot();
      else if (c.shot === 'track') autoCamera();
      else if (c.shot === 'orbit') setCameraMode('orbit');
      else {
        if (state().doc.camera.mode === 'keyframes') setCameraMode('free');
        engine.setView(c.shot as ViewName);
        if (c.shot === 'closeup') state().edit((d) => ({ camera: { ...d.camera, mode: 'track' } }));
      }
      return true;
  }
}
