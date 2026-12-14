/** Procedural soldier and general animation: standing, marching, drill, volleys, panic, falling. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { ground } from './terrain';
import { newPose, solve, type PartMatrices, type Pose } from './rig';
import { clamp01, generalAt, smooth, soldierAt, type Body, type Soldier } from './soldiers';

const q = new Quaternion(), e = new Euler(), one = new Vector3(1, 1, 1);
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new Matrix4().compose(new Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);

export function rootMatrix(b: Body): Matrix4 {
  const m = at(b.x, ground(b.x, b.z), b.z, 0, b.heading, 0);
  if (b.fallen !== 0) {
    const angle = b.fallen * Math.PI * 0.5;
    const axis = new Vector3(Math.cos(b.fallDir), 0, Math.sin(b.fallDir));
    // Topple about the edge of the feet; the lift keeps the body's thickness above the soil.
    const fall = new Matrix4().makeRotationAxis(axis, angle);
    m.premultiply(at(-b.x, 0, -b.z)).premultiply(fall).premultiply(at(b.x, 0, b.z));
    const lift = at(0, ground(b.x, b.z) * (1 - Math.cos(angle)) + Math.sin(Math.min(angle, Math.PI / 2)) * 0.13, 0);
    m.premultiply(lift);
  }
  return m;
}

function walk(p: Pose, b: Body, run = false) {
  // A run takes longer strides, swings the legs wider and folds the knees right up.
  const phase = (b.walked / (run ? 2 : 1.05)) * Math.PI * 2;
  const a = (run ? 1 : 0.48) * b.walking;
  const fold = (run ? 1.7 : 0.8) * b.walking;
  p.legL = Math.sin(phase) * a;
  p.legR = -p.legL;
  p.kneeL = Math.max(0, Math.cos(phase)) * fold;
  p.kneeR = Math.max(0, -Math.cos(phase)) * fold;
}

/** Musket upright at the right side, or levelled at the shoulder (`aim` = 0..1). */
function musket(p: Pose, aim: number, kick: number) {
  const grip = new Vector3(-0.285, 0.6, 0.06).lerp(new Vector3(-0.12, 0.96, 0.2 - kick * 0.07), aim);
  const rx = aim * (Math.PI / 2 - kick * 0.16);
  p.rifle = at(grip.x, grip.y, grip.z, rx);
  p.handR.copy(grip);
  p.handL.set(0.255, 0.49, 0.02).lerp(new Vector3(-0.04, 0.94 - kick * 0.02, 0.45 - kick * 0.07), aim);
}

function soldierPose(s: Soldier, t: number, body: Body): Pose {
  const p = newPose();
  const breathe = Math.sin(t * 2.1 + s.phase) * 0.012;
  p.lean = breathe;
  walk(p, body);
  // Muskets come up when the general raises his hand; the rear ranks only make ready.
  const volley = s.shots.length > 0;
  const aim0 = smooth(13.2 + s.rank * 0.04, 13.9 + s.rank * 0.04, t) * (1 - smooth(16.6, 17.1, t)) * (volley ? 1 : 0.3);
  let aim = aim0, kick = 0;
  for (const shot of s.shots) if (t >= shot) kick += Math.exp(-(t - shot) * 9) * smooth(shot, shot + 0.04, t);
  const panic = smooth(s.panic - 0.15, s.panic + 0.3, t);
  aim *= 1 - panic;
  musket(p, aim, kick);
  p.lean += -kick * 0.12 + aim * 0.05;
  p.twist = -aim * 0.12;
  // The dead lie still.
  const life = 1 - smooth(s.fall + 0.8, s.fall + 2, t);
  if (panic > 0) {
    // Stamping and brushing the workers off legs and coat.
    const w = (Math.min(t, s.fall + 1.6) - s.panic) * 9 + s.phase;
    const still = 1 - body.walking;
    const brushL = new Vector3(0.12 + Math.sin(w) * 0.14, 0.72 + Math.sin(w * 0.63) * 0.24, 0.17);
    const brushR = new Vector3(-0.12 + Math.cos(w * 1.17) * 0.14, 0.68 + Math.cos(w * 0.51) * 0.27, 0.17);
    p.handL.lerp(brushL, panic);
    if (t >= s.drop) p.handR.lerp(brushR, smooth(s.drop, s.drop + 0.25, t));
    p.lean += panic * still * (0.22 + Math.sin(w * 0.4) * 0.14);
    p.twist += panic * Math.sin(w * 0.33) * 0.3;
    p.roll = panic * Math.sin(w * 0.47) * 0.08;
    const stamp = panic * still;
    const k = Math.sin(w * 0.75);
    p.legL += Math.max(0, k) * 0.55 * stamp;
    p.kneeL += Math.max(0, k) * 1.0 * stamp;
    p.legR += Math.max(0, -k) * 0.55 * stamp;
    p.kneeR += Math.max(0, -k) * 1.0 * stamp;
    if (body.fallen > 0.05) {
      p.handL.set(0.5, 0.9 + Math.sin(w * 0.5) * 0.15 * life, 0.12);
      p.handR.set(-0.5, 0.82 + Math.cos(w * 0.4) * 0.15 * life, 0.12);
      p.lean *= 1 - body.fallen;
      p.legL = 0.12; p.legR = -0.08; p.kneeL = 0.25; p.kneeR = 0.1;
    }
  }
  return p;
}

/** The dropped musket falls under gravity and comes to rest flat on the ground. */
function droppedMusket(s: Soldier, t: number): Matrix4 {
  const b = soldierAt(s, s.drop);
  const from = solve(rootMatrix(b), soldierPose(s, s.drop - 0.001, b)).rifle;
  const p0 = new Vector3().setFromMatrixPosition(from);
  const q0 = new Quaternion().setFromRotationMatrix(from);
  const age = t - s.drop;
  const side = s.phase % 2 < 1 ? -1 : 1;
  const x = p0.x + side * Math.min(age, 0.5) * 0.45, z = p0.z + Math.min(age, 0.5) * 0.5;
  const floor = ground(x, z) + 0.035;
  const y = Math.max(floor, p0.y - 4.9 * age * age);
  const u = clamp01(age / Math.sqrt(Math.max(0.05, p0.y - floor) / 4.9));
  const flat = new Quaternion().setFromEuler(new Euler(Math.PI / 2, s.phase, 0, 'YXZ'));
  return new Matrix4().compose(new Vector3(x, y, z), q0.slerp(flat, u * u), one);
}

export function soldierParts3D(s: Soldier, t: number): PartMatrices {
  const body = soldierAt(s, t);
  const p = soldierPose(s, t, body);
  if (t >= s.drop) {
    p.rifle = null;
    p.loose = droppedMusket(s, t);
  }
  return solve(rootMatrix(body), p);
}

const GENERAL = 1.22;

export function generalParts3D(t: number, shoulder?: Vector3): PartMatrices {
  const body = generalAt(t);
  const p = newPose();
  if (shoulder) p.shoulder = shoulder;
  walk(p, { ...body, walked: body.walked / GENERAL }, true);
  p.lean = Math.sin(t * 1.7) * 0.012 + 0.3 * body.walking;
  // Running: the free arm pumps in time with the legs, the shoulders rock.
  const stride = (body.walked / GENERAL / 2) * Math.PI * 2;
  p.armR = 0.9 * Math.sin(stride + Math.PI) * body.walking;
  p.twist = 0.14 * Math.sin(stride) * body.walking;
  // Hand up: take aim. Hand down: fire.
  p.armR += 2.5 * smooth(12.8, 13.4, t) * (1 - smooth(14.32, 14.55, t));
  // As tall as his grenadiers in their shakos.
  return solve(rootMatrix(body).multiply(new Matrix4().makeScale(GENERAL, GENERAL, GENERAL)), p);
}
