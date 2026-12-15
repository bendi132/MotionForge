/** The schedule of the scene: when he writes, looks at the maps, covers his face; and where the quill nib is. */
import { PAPER } from './props';

export const DURATION = 16;
const smooth = (a: number, b: number, t: number) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
/** 1 between a and d, with ramps a→b and c→d. */
const window = (a: number, b: number, c: number, d: number, t: number) => smooth(a, b, t) * (1 - smooth(c, d, t));

/** Writing activity, 0 (pen in the air) to 1. */
export const writing = (t: number) => window(0, 0.01, 5.1, 5.7, t) + window(10.8, 11.5, 16, 17, t);
/** Head and torso turned to the wall of maps. */
export const gaze = (t: number) => window(5.3, 6.9, 9.4, 10.9, t);
/** Left hand pressed to the face. */
export const face = (t: number) => window(6.6, 7.7, 9.8, 10.6, t);
/** How far he has sunk into himself. */
export const slump = (t: number) => 0.35 + 0.25 * smooth(2, 5, t) + 0.4 * smooth(8.5, 10.5, t) - 0.3 * smooth(10.8, 12, t) + 0.2 * smooth(13, 16, t);

const STEP = 1 / 120;
const cumulative: number[] = [];
{
  let w = 6.5 * 4.2; // six lines already stand on the page when the film opens
  for (let i = 0; i * STEP <= 20; i++) {
    cumulative.push(w);
    const t = i * STEP;
    w += writing(t) * (t > 10.8 ? 1.35 : 1) * STEP;
  }
}
/** Writing time accumulated by `t` seconds, in seconds of ink. */
export const progress = (t: number) => {
  const f = Math.min(cumulative.length - 1.001, Math.max(0, t / STEP));
  const i = Math.floor(f);
  return cumulative[i] + (cumulative[i + 1] - cumulative[i]) * (f - i);
};

export const LINE_TIME = 4.2, LINE_H = 56, X0 = 120, X1 = 900, Y0 = 150;

export interface Nib { x: number; y: number; ink: boolean; lift: number }

/** Where the nib is on the page canvas when `w` seconds of writing have gone by. */
export function nibAt(w: number): Nib {
  const line = Math.floor(w / LINE_TIME), f = (w - line * LINE_TIME) / LINE_TIME;
  const writingPart = 0.88;
  const baseY = Y0 + line * LINE_H;
  if (f >= writingPart) {
    const u = smooth(writingPart, 1, f);
    return { x: X1 + (X0 - X1) * u, y: baseY + LINE_H * u, ink: false, lift: 1 };
  }
  const u = f / writingPart;
  const ang = w * 2 * Math.PI * 7.2;
  const word = (w * 1.7) % 1;
  const ink = word < 0.78 && u > 0.01;
  const gap = ink ? 0 : 1;
  return {
    x: X0 + u * (X1 - X0) + Math.cos(ang) * 5.5,
    y: baseY + Math.sin(ang) * 7 + Math.sin(w * 1.3) * 3,
    ink,
    lift: gap,
  };
}

/** Ink strokes drawn up to writing time `w`. */
export function drawInk(g: CanvasRenderingContext2D, w: number) {
  g.strokeStyle = '#1b1109';
  g.lineWidth = 2.1;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.beginPath();
  let prev = nibAt(0), pen = false;
  for (let s = 1 / 60; s <= w; s += 1 / 60) {
    const n = nibAt(s);
    const joined = n.ink && prev.ink && Math.abs(n.x - prev.x) < 60;
    if (joined) { if (!pen) { g.moveTo(prev.x, prev.y); pen = true; } g.lineTo(n.x, n.y); } else pen = false;
    prev = n;
  }
  g.stroke();
}

export { PAPER };
