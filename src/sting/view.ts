/** A fire ant on a soldier's cheek: walks up, bites, curls its abdomen and stings; the skin swells. */
import {
  AnimationMixer, BufferAttribute, Color, Euler, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry,
  Quaternion, SphereGeometry, Vector3, type BufferGeometry, type Bone, type Material, type Object3D, type SkinnedMesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { StingSettings } from '../core/types';
import type { Asset } from '../state/store';
import { skinMaps } from './skin';
import { curl, flinch, heading, jaws, lowerHead, position, pump, pustule, scan, walking, welt, distance } from './timeline';

/** Soldier scale: the face block (0.27 wide in the model) becomes about 13 ant lengths wide. */
export const S = 50;
const FACE_Y = 1.73, FACE_Z = 0.1046;
const ANT_UNITS = 1050, STRIDE = 640 / ANT_UNITS, WALK0 = 12.2, WALK_LEN = 0.85;
const orient = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI));
const zAxis = new Vector3(0, 0, 1);

const soft = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const PATCH_W = 0.27 * S, PATCH_H = 0.28 * S, PATCH_X = 0.45, PATCH_Z = 0.03;
/** Half-size of the finely meshed square over the sting site, in ant lengths. */
const SITE = 2.2;
const SITE_N = 150;

export class StingView {
  readonly group = new Group();
  private pivot = new Group();
  private face = new Group();
  private antRoot = new Group();
  private ant!: Object3D;
  private mixer!: AnimationMixer;
  private bone: Record<string, Bone> = {};
  private floor = 0;
  private site!: Mesh;
  private siteGeo!: BufferGeometry;
  private siteBase!: Float32Array;
  private siteKey = -1;
  private punctum!: Mesh;
  private bones: Bone[] = [];
  private pimple!: Mesh;
  private drop!: Mesh;
  private weltAt = new Vector3(0.6, 0.35, 0);
  private tip = new Vector3();

  static async load(settings: StingSettings, assets: Asset[]): Promise<StingView> {
    const open = async (id: string) => {
      const asset = assets.find((a) => a.id === id);
      if (!asset) throw new Error('A model of the close-up is missing from the project.');
      return new GLTFLoader().parseAsync(asset.files[0].data.slice().buffer as ArrayBuffer, '');
    };
    const [antFile, soldierFile] = await Promise.all([open(settings.antAsset), open(settings.soldierAsset)]);
    const v = new StingView();

    // Soldier, standing so that his cheek is the origin and faces +z.
    v.pivot.position.set(0, -FACE_Y * S, -FACE_Z * S);
    const soldier = soldierFile.scene;
    soldier.scale.setScalar(S);
    soldier.traverse((o) => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.castShadow = m.receiveShadow = true;
      const mat = m.material as MeshStandardMaterial;
      mat.roughness = 0.85; mat.metalness = 0;
    });
    v.pivot.add(soldier, v.face);
    v.face.position.set(0, FACE_Y * S, FACE_Z * S);

    const skin = skinMaps(settings.seed);
    const patch = new Mesh(new PlaneGeometry(PATCH_W, PATCH_H), new MeshStandardMaterial({
      map: skin.map, bumpMap: skin.bump, bumpScale: 2.2, roughness: 0.52, metalness: 0,
    }));
    patch.position.set(PATCH_X, 0, PATCH_Z);
    patch.receiveShadow = true;
    v.face.add(patch);

    // The sting site: a finely meshed copy of the skin that really bulges and reddens (see swellSkin).
    const geo = new PlaneGeometry(2 * SITE, 2 * SITE, SITE_N, SITE_N);
    v.siteGeo = geo;
    v.siteBase = new Float32Array(geo.getAttribute('position').array);
    geo.setAttribute('color', new BufferAttribute(new Float32Array(geo.getAttribute('position').count * 3).fill(1), 3));
    v.site = new Mesh(geo, new MeshStandardMaterial({
      map: skin.map, bumpMap: skin.bump, bumpScale: 2.2, roughness: 0.5, metalness: 0, vertexColors: true,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    }));
    v.site.receiveShadow = true;
    v.site.visible = false;
    v.face.add(v.site);
    v.pimple = new Mesh(new SphereGeometry(1, 32, 16), new MeshPhysicalMaterial({
      color: '#ecd89a', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.25,
    }));
    v.punctum = new Mesh(new SphereGeometry(1, 16, 10), new MeshStandardMaterial({ color: '#4a1210', roughness: 0.5 }));
    v.drop = new Mesh(new SphereGeometry(1, 24, 16), new MeshPhysicalMaterial({
      color: '#ffe8a8', roughness: 0.04, clearcoat: 1, transparent: true, opacity: 0.8, ior: 1.4,
    }));
    for (const m of [v.pimple, v.punctum, v.drop]) { m.castShadow = false; m.receiveShadow = true; m.visible = false; }
    v.face.add(v.pimple, v.punctum, v.drop);

    // The ant: a skinned mesh posed directly, scaled to 1 unit long.
    v.ant = antFile.scene;
    v.ant.traverse((o) => {
      const s = o as SkinnedMesh;
      if (o.name && (o as Bone).isBone) { v.bone[o.name] = o as Bone; v.bones.push(o as Bone); }
      if (!s.isMesh) return;
      s.frustumCulled = false; s.castShadow = true; s.receiveShadow = true;
      const mat = s.material as MeshStandardMaterial;
      if (mat) { mat.roughness = Math.min(mat.roughness ?? 0.5, 0.55); mat.metalness = 0; mat.envMapIntensity = 0.6; }
    });
    const holder = new Group();
    holder.scale.setScalar(1 / ANT_UNITS);
    holder.add(v.ant);
    v.antRoot.add(holder);
    v.face.add(v.antRoot);
    v.mixer = new AnimationMixer(v.ant);
    v.mixer.clipAction(antFile.animations[0]).play();
    // Find where the feet are on this walk frame.
    v.mixer.setTime(WALK0 + 0.3);
    v.ant.updateMatrixWorld(true);
    let low = Infinity;
    v.ant.traverse((o) => {
      const s = o as SkinnedMesh;
      if (!s.isSkinnedMesh) return;
      s.skeleton.update();
      const p = new Vector3();
      for (let i = 0; i < s.geometry.attributes.position.count; i += 3) low = Math.min(low, s.getVertexPosition(i, p).applyMatrix4(s.matrixWorld).y);
    });
    v.floor = low;
    v.group.add(v.pivot);
    v.update(9.3);
    v.weltAt.set(v.tip.x, v.tip.y, 0);
    v.update(0);
    return v;
  }

  private world = new Vector3();
  private tilt = new Euler();
  private cheek = new Vector3(0, FACE_Y * S, FACE_Z * S);

  /** Walk cycle at `frac` (0..1), cross-faded across the seam so the loop never pops. */
  private walkPose(frac: number) {
    const seam = 0.2, start = 1 - seam;
    if (frac < start) { this.mixer.setTime(WALK0 + WALK_LEN * frac); return; }
    const snap = (time: number) => {
      this.mixer.setTime(time);
      return this.bones.map((b) => ({ p: b.position.clone(), q: b.quaternion.clone() }));
    };
    const a = snap(WALK0 + WALK_LEN * frac), b = snap(WALK0 + WALK_LEN * (frac - 1));
    const k = soft(0, 1, (frac - start) / seam);
    this.bones.forEach((bone, i) => {
      bone.position.copy(a[i].p).lerp(b[i].p, k);
      bone.quaternion.copy(a[i].q).slerp(b[i].q, k);
    });
  }

  /** Height of the weal above the skin, in ant lengths, at distance r from the sting. */
  private heightAt(w: number, r: number) {
    const R = 0.55 + 0.35 * w, x = r / R;
    if (x >= 1) return 0;
    const f = 1 - x * x;
    return 0.3 * w * f * f * (0.7 + 0.3 * f);
  }

  /**
   * Raises the skin into a wheal and tints it: a soft red flare that spreads, a paler blanched rim round the raised weal,
   * and a deeper red centre. Only the fine patch changes, and it matches the flat skin at its edge.
   */
  private swellSkin(w: number, cx: number, cy: number, t: number) {
    const key = Math.round(w * 4000) + (t > 9 ? 1 : 0);
    if (key === this.siteKey) return;
    this.siteKey = key;
    this.site.visible = w > 0.002;
    if (!this.site.visible) return;
    this.site.position.set(cx + PATCH_X, cy, PATCH_Z + 0.002);
    // The patch has to keep the same texture mapping as the flat skin under it.
    const pos = this.siteGeo.getAttribute('position'), uv = this.siteGeo.getAttribute('uv'), col = this.siteGeo.getAttribute('color');
    const flare = 0.55 + 0.75 * w;
    const tmp = new Color();
    for (let i = 0; i < pos.count; i++) {
      const x = this.siteBase[i * 3], y = this.siteBase[i * 3 + 1];
      const r = Math.hypot(x, y), a = Math.atan2(y, x);
      const rr = r / (1 + 0.09 * Math.sin(a * 3 + 1.2) + 0.06 * Math.sin(a * 5 + 0.4));
      const edge = 1 - soft(SITE * 0.62, SITE, r);
      pos.setZ(i, this.heightAt(w, rr) * edge);
      const spread = Math.exp(-Math.pow(rr / flare, 2) * 1.6) * edge;
      const core = Math.exp(-Math.pow(rr / (0.28 + 0.1 * w), 2)) * edge;
      const rim = Math.exp(-Math.pow((rr - (0.5 + 0.3 * w)) / 0.16, 2)) * edge * soft(0.1, 0.5, w);
      const lx = x + cx, ly = y + cy;
      uv.setXY(i, (lx + PATCH_W / 2) / PATCH_W, (ly + PATCH_H / 2) / PATCH_H);
      tmp.setRGB(1, 1, 1);
      const red = Math.min(1, w * 1.4);
      tmp.r *= 1 - 0.03 * spread * red - 0.12 * core * red;
      tmp.g *= 1 - 0.46 * spread * red - 0.34 * core * red + 0.08 * rim;
      tmp.b *= 1 - 0.44 * spread * red - 0.3 * core * red + 0.09 * rim;
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
    this.siteGeo.computeVertexNormals();
  }

  update(t: number) {
    // Where the ant is and which way it faces.
    const pos = position(t), dir = heading(t);
    const phi = Math.atan2(-dir.x, dir.y);
    const holder = this.antRoot.children[0];
    this.antRoot.position.copy(pos);
    this.antRoot.quaternion.setFromAxisAngle(zAxis, phi).multiply(orient);

    // Legs step in time with the distance walked, so the feet do not slide.
    const d = distance(t);
    const frac = (d / STRIDE) % 1;
    this.walkPose(frac < 0 ? frac + 1 : frac);
    this.ant.position.set(0, 0, 0);
    holder.updateMatrixWorld(true);
    const thorax = this.bone.ant_00.getWorldPosition(this.world);
    holder.worldToLocal(thorax);
    this.ant.position.set(-thorax.x, -this.floor + 4, -thorax.z);

    // Hand-posed parts on top of the clip.
    const L = lowerHead(t), open = jaws(t), sting = curl(t), p = pump(t), sc = scan(t);
    const B = this.bone;
    B.ant_033?.rotateX(0.55 * L);
    B.ant_038?.rotateZ(0.8 * open);
    B.ant_039?.rotateZ(-0.8 * open);
    for (const n of ['ant_034', 'ant_036']) B[n]?.rotateY((n === 'ant_034' ? 1 : -1) * 0.35 * sc * Math.sin(t * 9));
    for (const n of ['ant_03', 'ant_04', 'ant_05']) B[n]?.rotateZ(-0.62 * sting);
    B.ant_06?.rotateZ(-0.3 * sting);
    B.ant_04?.rotateZ(-0.05 * p);
    B.ant_033?.rotateY(0.004 * Math.sin(t * 14) * Math.max(soft(0.6, 1, sting), soft(0.6, 1, L)));
    this.ant.updateMatrixWorld(true);
    this.ant.traverse((o) => (o as SkinnedMesh).isSkinnedMesh && (o as SkinnedMesh).skeleton.update());
    if (B.ant_08) {
      B.ant_08.getWorldPosition(this.tip);
      this.face.worldToLocal(this.tip);
    }

    // Skin reaction.
    const w = welt(t), site = this.weltAt;
    this.swellSkin(w, site.x - PATCH_X, site.y, t);
    const pm = pustule(t), lift = PATCH_Z + 0.002 + this.heightAt(w, 0) - 0.005;
    this.pimple.visible = pm > 0.001;
    this.pimple.position.set(site.x, site.y, lift);
    this.pimple.scale.set(0.1 * pm, 0.1 * pm, 0.045 * pm);
    const dot = w > 0.02 && pm < 0.6 ? 1 : 0;
    this.punctum.visible = dot > 0;
    this.punctum.position.set(site.x, site.y, lift - 0.004);
    this.punctum.scale.set(0.02, 0.02, 0.008);
    // A bead of venom at the sting.
    const bead = Math.max(0, 1 - Math.abs(t - 9.4) / 0.9) * (t > 9.0 ? 1 : 0);
    this.drop.visible = bead > 0.01;
    this.drop.position.copy(this.tip).setZ(0.03);
    this.drop.scale.setScalar(0.035 * bead + 0.001);

    // The soldier flinches: a small, smooth tilt about the cheek itself. It used to turn about his feet, 86 units
    // below the cheek, which made the whole picture jerk; and the fast wobble on top of it read as camera shake.
    const f = flinch(t);
    this.tilt.set(0.0016 * f, 0, 0.0012 * f, 'XYZ');
    this.pivot.quaternion.setFromEuler(this.tilt);
    this.pivot.position.copy(this.cheek).applyQuaternion(this.pivot.quaternion).negate();
    void walking;
  }

  dispose() {
    this.group.traverse((o) => {
      const m = o as Mesh;
      m.geometry?.dispose();
      for (const mat of ([] as Material[]).concat(m.material ?? [])) mat.dispose();
    });
  }
}
