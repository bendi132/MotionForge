/** A fire ant on a soldier's cheek: walks up, bites, curls its abdomen and stings; the skin swells. */
import {
  AnimationMixer, BufferAttribute, Color, Euler, Group, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry,
  Quaternion, SphereGeometry, Vector3, type BufferGeometry, type Bone, type Material, type Object3D, type SkinnedMesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { StingSettings } from '../core/types';
import type { Asset } from '../state/store';
import { skinMaps } from './skin';
import { curl, flinch, grip as gripAt, pull as pullAt, heading, jaws, lowerHead, position, pump, pustule, scan, walking, welt, distance } from './timeline';

/** Soldier scale: the face block (0.27 wide in the model) becomes about 13 ant lengths wide. */
export const S = 50;
const FACE_Y = 1.73, FACE_Z = 0.1046;
const ANT_UNITS = 1050, STRIDE = 640 / ANT_UNITS, WALK0 = 12.2, WALK_LEN = 0.85;
const orient = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI));
const zAxis = new Vector3(0, 0, 1);

const soft = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const PATCH_W = 0.27 * S, PATCH_H = 0.28 * S, PATCH_X = 0.45, PATCH_Z = 0.03;
/** Half-size of the finely meshed square over the sting site, in ant lengths. */
const SITE = 2.7;
const SITE_N = 230;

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
  private bitePoint = new Vector3(0.7, 0.4, 0);
  private mid = new Vector3();
  private tipMid = new Vector3();
  private mand: { mesh: SkinnedMesh; idx: number }[] = [];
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
    // The point of each mandible: the vertex weighted to its bone that lies farthest from the bone's joint.
    v.ant.traverse((o) => {
      const sm = o as SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      const names = sm.skeleton.bones.map((b) => b.name);
      const si = sm.geometry.attributes.skinIndex, sw = sm.geometry.attributes.skinWeight, ps = sm.geometry.attributes.position;
      for (const name of ['ant_038', 'ant_039']) {
        const bi = names.indexOf(name);
        if (bi < 0) continue;
        const joint = new Vector3().setFromMatrixPosition(sm.skeleton.boneInverses[bi].clone().invert());
        let best = -1, far = 0;
        for (let i = 0; i < ps.count; i++) {
          for (let k = 0; k < 4; k++) {
            if (si.getComponent(i, k) !== bi || sw.getComponent(i, k) < 0.5) continue;
            const d = new Vector3(ps.getX(i), ps.getY(i), ps.getZ(i)).distanceTo(joint);
            if (d > far) { far = d; best = i; }
          }
        }
        if (best >= 0) v.mand.push({ mesh: sm, idx: best });
      }
    });
    v.group.add(v.pivot);
    v.group.updateMatrixWorld(true);
    v.update(7.2);
    v.bitePoint.copy(v.tipMid).setZ(0);
    v.update(9.3);
    v.weltAt.set(v.tip.x, v.tip.y, 0);
    v.mid.set((v.bitePoint.x + v.weltAt.x) / 2, (v.bitePoint.y + v.weltAt.y) / 2, 0);
    v.siteKey = -1;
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
   * Reshapes the fine skin patch: the fold the mandibles pinch and lift, and the wheal that rises after the sting.
   * It reddens and swells with a spreading flare, a paler rim and a deeper centre. At its edge the patch matches
   * the flat skin under it, so nothing shows where it ends.
   */
  private swellSkin(w: number, g: number, t: number) {
    this.site.visible = w > 0.002 || g > 0.001;
    if (!this.site.visible) return;
    const { mid } = this;
    this.site.position.set(mid.x, mid.y, PATCH_Z + 0.002);
    const cx = mid.x - PATCH_X, cy = mid.y;
    const pos = this.siteGeo.getAttribute('position'), uv = this.siteGeo.getAttribute('uv'), col = this.siteGeo.getAttribute('color');
    const flare = 0.55 + 0.75 * w;
    const tmp = new Color();
    const sx = this.weltAt.x - mid.x, sy = this.weltAt.y - mid.y;
    const bx = this.bitePoint.x - mid.x, by = this.bitePoint.y - mid.y;
    // How far the pinched skin has been drawn: up to the mandibles and a little towards them sideways.
    const lift = g > 0 ? Math.max(0, this.tipMid.z - (PATCH_Z + 0.002)) : 0;
    const ax = this.tipMid.x - this.bitePoint.x, ay = this.tipMid.y - this.bitePoint.y;
    for (let i = 0; i < pos.count; i++) {
      const x = this.siteBase[i * 3], y = this.siteBase[i * 3 + 1];
      const px = x - sx, py = y - sy;
      const r = Math.hypot(px, py), a = Math.atan2(py, px);
      const rr = r / (1 + 0.09 * Math.sin(a * 3 + 1.2) + 0.06 * Math.sin(a * 5 + 0.4));
      const m = Math.max(Math.abs(x), Math.abs(y));
      const edge = 1 - soft(SITE * 0.7, SITE, m);
      let z = this.heightAt(w, rr) * edge;
      let ox = x, oy = y;
      if (g > 0.001) {
        const dx = x - bx, dy = y - by, d = Math.hypot(dx, dy);
        const tent = Math.exp(-Math.pow(d / 0.2, 2)) * edge;
        const crease = Math.exp(-Math.pow(d / 0.42, 2)) * edge;
        z += g * (lift * tent + 0.012 * crease * Math.sin(d * 52 - 1.5));
        ox += g * tent * ax * 0.9; oy += g * tent * ay * 0.9;
        // Skin gathers inwards towards the pinch.
        const gather = g * crease * 0.05 * Math.min(1, lift * 6 + 0.3);
        ox -= dx * gather; oy -= dy * gather;
      }
      pos.setXYZ(i, ox, oy, z);
      const spread = Math.exp(-Math.pow(rr / flare, 2) * 1.6) * edge;
      const core = Math.exp(-Math.pow(rr / (0.28 + 0.1 * w), 2)) * edge;
      const rim = Math.exp(-Math.pow((rr - (0.5 + 0.3 * w)) / 0.16, 2)) * edge * soft(0.1, 0.5, w);
      uv.setXY(i, (x + cx + PATCH_W / 2) / PATCH_W, (y + cy + PATCH_H / 2) / PATCH_H);
      tmp.setRGB(1, 1, 1);
      const red = Math.min(1, w * 1.4);
      tmp.r *= 1 - 0.03 * spread * red - 0.12 * core * red;
      tmp.g *= 1 - 0.46 * spread * red - 0.34 * core * red + 0.08 * rim;
      tmp.b *= 1 - 0.44 * spread * red - 0.3 * core * red + 0.09 * rim;
      if (g > 0.001) {
        // Pinched skin blanches, with a faint red line where the jaws bite.
        const d = Math.hypot(x - bx, y - by);
        const pale = g * Math.exp(-Math.pow(d / 0.16, 2)) * edge, ring = g * Math.exp(-Math.pow((d - 0.1) / 0.05, 2)) * edge;
        tmp.g += 0.08 * pale - 0.08 * ring; tmp.b += 0.08 * pale - 0.06 * ring;
      }
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    pos.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
    this.siteGeo.computeVertexNormals();
    void t;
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
    const g = gripAt(t), draw = pullAt(t);
    B.ant_033?.rotateX(0.55 * L - 0.2 * draw);
    B.ant_038?.rotateZ(0.8 * open - 0.45 * g);
    B.ant_039?.rotateZ(-0.8 * open + 0.45 * g);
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

    // Where the mandible points are, in the skin's frame.
    this.face.updateWorldMatrix(true, false);
    this.tipMid.set(0, 0, 0);
    for (const m of this.mand) {
      m.mesh.getVertexPosition(m.idx, this.world).applyMatrix4(m.mesh.matrixWorld);
      this.tipMid.add(this.face.worldToLocal(this.world));
    }
    if (this.mand.length) this.tipMid.divideScalar(this.mand.length);

    // Skin reaction.
    const w = welt(t), site = this.weltAt;
    this.swellSkin(w, g, t);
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
