/** Puts the candle-lit study on screen for a given time. */
import {
  AdditiveBlending, CanvasTexture, Color, DoubleSide, Euler, Group, HemisphereLight, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PerspectiveCamera, PointLight, Quaternion, Sprite, SpriteMaterial, Vector3, type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { StudySettings } from '../core/types';
import type { Asset } from '../state/store';
import { HIP, KNEE, seatedParts, Troop, type SeatedJoints } from '../battle/rig';
import { drawInk, face, gaze, nibAt, progress, slump, writing, X0 } from './pose';
import { buildProps, CANDLE, DESK, PAPER } from './props';
import { buildRoom } from './room';

const K = 1.25, HIP_Y = 0.585, SEAT_Z = -0.36;
const q = new Quaternion(), e = new Euler(), one = new Vector3(1, 1, 1);
const local = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new Matrix4().compose(new Vector3(x, y, z), q.setFromEuler(e.set(rx, ry, rz)), one);
/** Rotation about a point of part space. */
const about = (p: Vector3, rx: number, ry = 0, rz = 0) => local(p.x, p.y, p.z, rx, ry, rz).multiply(local(-p.x, -p.y, -p.z));
const down = new Vector3(0, -1, 0);

const glowTexture = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,214,140,0.9)'); gr.addColorStop(0.25, 'rgba(255,170,70,0.28)'); gr.addColorStop(1, 'rgba(255,140,40,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new CanvasTexture(c);
};

/** Two-bone arm solved inside the torso frame. */
function arm(j: SeatedJoints, side: 'L' | 'R', target: Vector3, pole: Vector3): [Matrix4, Matrix4] {
  const S = j.shoulder[side], E0 = j.elbow[side], H0 = j.hand[side];
  const l1 = S.distanceTo(E0), l2 = E0.distanceTo(H0);
  const d = target.clone().sub(S);
  const dist = Math.min(l1 + l2 - 0.004, Math.max(Math.abs(l1 - l2) + 0.01, d.length()));
  const dir = d.normalize();
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  const E = S.clone().addScaledVector(dir, a).addScaledVector(p, h);
  const H = E.clone().addScaledVector(target.clone().sub(E).normalize(), l2);
  const q1 = new Quaternion().setFromUnitVectors(E0.clone().sub(S).normalize(), E.clone().sub(S).normalize());
  const q2 = new Quaternion().setFromUnitVectors(H0.clone().sub(E0).normalize(), H.clone().sub(E).normalize());
  const upper = new Matrix4().compose(S, q1, one).multiply(local(-S.x, -S.y, -S.z));
  const fore = new Matrix4().compose(E, q2, one).multiply(local(-E0.x, -E0.y, -E0.z));
  return [upper, fore];
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const noise = (t: number, s: number) => Math.sin(t * 9.1 * s) * 0.5 + Math.sin(t * 15.7 * s + 1.3) * 0.3 + Math.sin(t * 23.3 * s + 4) * 0.2;

export class StudyView {
  readonly group = new Group();
  private general!: Troop;
  private joints!: SeatedJoints;
  private neck = new Vector3();
  private headTop = 0;
  private props!: ReturnType<typeof buildProps>;
  private base!: HTMLCanvasElement;
  private lastInk = -1;
  private light = new PointLight('#ffb25c', 6, 0, 2);
  private flame: Object3D[] = [];
  private glow!: Sprite;
  private candleTop = new Vector3();

  static async load(settings: StudySettings, assets: Asset[]): Promise<StudyView> {
    const open = async (id: string) => {
      const asset = assets.find((a) => a.id === id);
      if (!asset) throw new Error('A model of the study is missing from the project.');
      return new GLTFLoader().parseAsync(asset.files[0].data.slice().buffer as ArrayBuffer, '');
    };
    const [general, candle] = await Promise.all([open(settings.generalAsset), open(settings.candleAsset)]);
    const v = new StudyView();
    const room = buildRoom(settings.seed);
    v.props = buildProps(settings.seed);
    const { parts, joints } = seatedParts(general.scene, K);
    v.joints = joints;
    v.neck.copy(joints.neck);
    parts.head.geometry.computeBoundingBox();
    v.headTop = parts.head.geometry.boundingBox!.max.y;
    v.general = new Troop(parts, 1);
    // Keep a clean copy of the page to redraw the ink on.
    v.base = document.createElement('canvas');
    v.base.width = v.props.paper.canvas.width; v.base.height = v.props.paper.canvas.height;
    v.base.getContext('2d')!.drawImage(v.props.paper.canvas, 0, 0);

    // The chamberstick, scaled from millimetres and set on the desk.
    const holder = candle.scene;
    holder.scale.setScalar(0.0013);
    holder.position.set(CANDLE.x, DESK.top, CANDLE.z);
    holder.rotation.y = 0.5;
    holder.updateMatrixWorld(true);
    holder.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      if (/plane/i.test(m.name)) {
        const old = m.material as MeshStandardMaterial;
        m.material = new MeshBasicMaterial({ map: old.map, color: '#ffd9a0', transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending, toneMapped: false });
        m.castShadow = m.receiveShadow = false;
        v.flame.push(m);
      } else {
        const mat = m.material as MeshStandardMaterial;
        mat.emissive = new Color(0x000000);
        mat.roughness = Math.min(mat.roughness, 0.55);
        m.castShadow = m.receiveShadow = true;
      }
    });
    v.candleTop.set(CANDLE.x, DESK.top + 0.0013 * 178, CANDLE.z);
    v.light.position.copy(v.candleTop).add(new Vector3(0, 0.02, 0));
    v.light.castShadow = true;
    v.light.shadow.mapSize.set(1024, 1024);
    v.light.shadow.bias = -0.0008;
    v.light.shadow.normalBias = 0.01;
    v.light.shadow.radius = 4;
    v.light.shadow.camera.near = 0.05;
    v.light.shadow.camera.far = 9;
    const fill = new PointLight('#ff9a50', 1.1, 0, 1.2);
    fill.position.set(0.4, 2.3, 0.6);
    v.glow = new Sprite(new SpriteMaterial({ map: glowTexture(), blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
    v.glow.scale.setScalar(0.5);
    v.glow.position.copy(v.candleTop);
    const sky = new HemisphereLight('#6f86b8', '#2a1c12', 0.35);
    v.group.add(
      room.group, v.props.group, holder, v.light, fill, v.glow, sky,
      ...v.general.meshes.map((m) => m[1]),
    );
    for (const [, m] of v.general.meshes) m.castShadow = m.receiveShadow = true;
    return v;
  }

  update(t: number, _camera: PerspectiveCamera, _height: number) {
    const w = writing(t), look = gaze(t), hand = face(t), sink = slump(t);
    const shake = 0.35 + 0.65 * Math.max(look, hand);
    const wp = progress(t);

    // The page: all ink written up to now.
    if (Math.abs(wp - this.lastInk) > 1e-4) {
      this.lastInk = wp;
      const g = this.props.paper.ctx;
      g.clearRect(0, 0, this.base.width, this.base.height);
      g.drawImage(this.base, 0, 0);
      drawInk(g, wp);
      this.props.paper.texture.needsUpdate = true;
    }
    const nib = nibAt(wp);
    const paper = this.props.paper.mesh;
    const toWorld = (cx: number, cy: number, lift: number) => {
      const p = new Vector3((cx / PAPER.canvasW - 0.5) * PAPER.w, (0.5 - cy / PAPER.canvasH) * PAPER.h, 0);
      paper.localToWorld(p);
      p.y += 0.0015 + lift;
      return p;
    };
    const nibPos = toWorld(nib.x, nib.y, nib.lift * 0.012 * w);

    // Where the quill is: held at the page, or raised in front of him while he stares at the maps.
    const raised = new Vector3(-0.2, DESK.top + 0.26, 0.05);
    const tip = nibPos.clone().lerp(raised, Math.max(1 - w, look * 0.6));
    const tremble = new Vector3(noise(t, 1), noise(t, 1.3) * 0.5, noise(t, 0.8)).multiplyScalar(0.0025 * shake);
    tip.add(tremble);
    const quillDir = new Vector3(-0.32, 0.8, -0.5).normalize().lerp(new Vector3(-0.2, 0.9, 0.15).normalize(), 1 - w).normalize();
    const grip = tip.clone().addScaledVector(quillDir, 0.085);
    const quill = this.props.quill;
    quill.position.copy(tip);
    quill.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), quillDir);

    // Body.
    const lean = 0.08 + 0.14 * sink + 0.05 * look * 0 + noise(t, 0.4) * 0.004;
    const twist = -0.5 * look;
    const roll = noise(t, 0.3) * 0.01 * shake + 0.05 * hand;
    const root = local(0, HIP_Y - HIP * K, SEAT_Z);
    const torso = root.clone().multiply(about(new Vector3(0, HIP * K, 0), lean, twist, roll));
    const out: Record<string, Matrix4> = { torso };

    const headPitch = mix(0.5 + 0.25 * sink - lean, -0.12 - lean, look) + noise(t, 0.7) * 0.012 * shake;
    const headYaw = -1.05 * look + noise(t, 0.5) * 0.02 * look;
    const headRoll = 0.12 * sink * (1 - look) - 0.08 * hand + noise(t, 1.1) * 0.015 * shake;
    const headLocal = about(this.neck, headPitch, headYaw, headRoll);
    out.head = torso.clone().multiply(headLocal);

    // Legs: thighs flat on the seat, shins straight down onto the footstool.
    const swing = 1.5;
    for (const [side, s] of [['L', 1], ['R', -1]] as const) {
      const thigh = root.clone().multiply(about(new Vector3(0, HIP * K, 0), -swing, 0, s * -0.1));
      out[`thigh${side}`] = thigh;
      out[`shin${side}`] = thigh.clone().multiply(about(new Vector3(0, KNEE * K, 0), swing + 0.03, 0, s * 0.1));
    }

    // Arms. Targets are in the world; the solver works in the torso frame.
    const inv = torso.clone().invert();
    const rest = (p: Vector3, pole: Vector3, side: 'L' | 'R') => {
      const [u, f] = arm(this.joints, side, p.clone().applyMatrix4(inv), pole);
      out[`upper${side}`] = torso.clone().multiply(u);
      out[`fore${side}`] = torso.clone().multiply(f);
    };
    rest(grip, new Vector3(-0.8, -0.2, -0.5), 'R');
    // Left hand: flat on the desk, or pressed to the forehead.
    const headWorld = (p: Vector3) => p.clone().applyMatrix4(out.head);
    const brow = headWorld(new Vector3(this.neck.x + 0.06, this.neck.y + (this.headTop - this.neck.y) * 0.55, this.neck.z + 0.18));
    const desk = new Vector3(0.3, DESK.top + 0.035, 0.1 + 0.02 * noise(t, 0.6));
    const tipL = desk.lerp(brow, hand);
    rest(tipL, new Vector3(0.9, mix(-0.4, 0.5, hand), -0.3), 'L');
    this.general.set(0, out);
    this.general.commit();

    // The candle never stands still.
    const flicker = 1 + 0.09 * noise(t, 1.4) + 0.05 * Math.sin(t * 31) * Math.sin(t * 2.3);
    this.light.intensity = 5.5 * flicker;
    this.glow.scale.setScalar(0.5 * flicker);
    for (const f of this.flame) f.scale.set(1 + 0.05 * noise(t, 2), 1 + 0.12 * noise(t, 1.7), 1);
    void writing; void X0;
  }

  dispose() {
    this.group.traverse((o) => {
      const mesh = o as Mesh;
      mesh.geometry?.dispose();
    });
  }
}
