/** The schedule of the close-up. World units: the ant is 1 long, the soldier's face lies in the plane z = 0 facing +z. */
import { CatmullRomCurve3, Vector3 } from 'three';

export const DURATION = 15;
export const SPOT = new Vector3(0.3, 0.1, 0);

const smooth = (a: number, b: number, t: number) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
export const ramp = smooth;
const pulse = (a: number, b: number, c: number, d: number, t: number) => smooth(a, b, t) * (1 - smooth(c, d, t));

const approach = new CatmullRomCurve3([
  new Vector3(-2.0, -1.7, 0), new Vector3(-1.3, -1.0, 0), new Vector3(-0.5, -0.35, 0), SPOT.clone(),
], false, 'centripetal');
const APPROACH_LENGTH = approach.getLength();
/** Direction the ant faces once it has arrived (unit vector in the face plane). */
export const HEADING = approach.getTangentAt(1).setZ(0).normalize();

export const WALK_END = 4.4, LEAVE = 12.4;

/** Distance walked along the whole route (approach, then straight out along the heading). */
export function distance(t: number) {
  const u = Math.min(1, t / WALK_END);
  const arrive = APPROACH_LENGTH * (1 - Math.pow(1 - u, 1.6));
  const s = Math.max(0, t - LEAVE);
  return arrive + 0.45 * s * s * 0.5 + 0.8 * s;
}

export function position(t: number): Vector3 {
  const d = distance(t);
  if (d <= APPROACH_LENGTH) return approach.getPointAt(Math.max(0, d / APPROACH_LENGTH));
  return SPOT.clone().addScaledVector(HEADING, d - APPROACH_LENGTH);
}

export function heading(t: number): Vector3 {
  const d = distance(t);
  if (d >= APPROACH_LENGTH - 0.01) return HEADING.clone();
  return approach.getTangentAt(Math.max(0, d / APPROACH_LENGTH)).setZ(0).normalize();
}

/** True while the legs should step. */
export const walking = (t: number) => t < WALK_END - 0.15 || t > LEAVE;

/** Antennae scanning the skin. */
export const scan = (t: number) => pulse(WALK_END - 0.5, WALK_END, 6.0, 6.6, t);
/** Head pressed down towards the skin. */
export const lowerHead = (t: number) => pulse(5.6, 6.6, 11.2, 12.0, t);
/** 0 shut, 1 wide open: opens to take hold, then shuts on the skin; opens again to let go. */
export const jaws = (t: number) => pulse(6.0, 6.7, 6.85, 7.05, t) + pulse(11.0, 11.4, 11.8, 12.1, t);
/** Mandibles holding a fold of skin. */
export const grip = (t: number) => smooth(6.95, 7.2, t) * (1 - smooth(11.1, 11.7, t));
/** Head draws back and up, drawing the pinched skin with it. */
export const pull = (t: number) => pulse(7.3, 8.3, 10.8, 11.3, t);
/** Abdomen curled under and forward. */
export const curl = (t: number) => pulse(7.8, 9.0, 11.0, 11.9, t);
/** Quick pumping of the abdomen while the venom goes in. */
export const pump = (t: number) => pulse(9.1, 9.3, 10.8, 11.0, t) * (0.5 + 0.5 * Math.sin(t * 22));
/** Soldier flinches. */
export const flinch = (t: number) => Math.exp(-Math.pow((t - 9.3) * 3.2, 2));
/** Red swelling, 0..1. */
export const welt = (t: number) => smooth(9.2, 14.5, t);
export const pustule = (t: number) => smooth(12.5, 14.5, t);
