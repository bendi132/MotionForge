/** Puts the whole battle on screen for a given time. */
import {
  Frustum, Group, InstancedMesh, Matrix4, PerspectiveCamera, Sphere, Vector3,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { BattleSettings } from '../core/types';
import type { Asset } from '../state/store';
import { antAt, applyDeaths, ATTACK, DEAD, makeAnts, newAntState, type Ant, type Surface } from './ants';
import { bakeAnt, FRAMES, type AntLod } from './antMesh';
import { makeEffects } from './fx';
import { makeOverlay } from './overlay';
import { generalParts3D, rootMatrix, soldierParts3D } from './pose';
import { generalParts, soldierParts, Troop, type PartMatrices } from './rig';
import { buildBattlefield } from './scenery';
import { makeShots, makeSoldiers, soldierAt, type Shot, type Soldier } from './soldiers';

export class BattleView {
  readonly group = new Group();
  private soldiers: Soldier[] = [];
  private shots: Shot[] = [];
  private ants: Ant[] = [];
  private muzzles: { at: Vector3; dir: Vector3 }[] = [];
  private troop!: Troop;
  private general!: Troop;
  private shoulder?: Vector3;
  private lods!: AntLod[];
  private meshes!: InstancedMesh[];
  private stride = 0.02;
  private effects = makeEffects();
  private overlay!: ReturnType<typeof makeOverlay>;
  private state = newAntState();

  static async load(settings: BattleSettings, assets: Asset[]): Promise<BattleView> {
    const open = async (id: string) => {
      const asset = assets.find((a) => a.id === id);
      if (!asset) throw new Error('A model of the battle is missing from the project.');
      return new GLTFLoader().parseAsync(asset.files[0].data.slice().buffer as ArrayBuffer, '');
    };
    const [antFile, soldierFile, generalFile] = await Promise.all([open(settings.antAsset), open(settings.soldierAsset), open(settings.generalAsset)]);
    const view = new BattleView();
    const bake = await bakeAnt(antFile.scene, antFile.animations[0], settings.antLength);
    view.stride = bake.stride;
    view.lods = [bake.near, bake.mid, bake.far];
    view.meshes = view.lods.map((l, i) => {
      const mesh = new InstancedMesh(l.geometry, l.material, l.capacity);
      mesh.frustumCulled = false;
      mesh.castShadow = i < 2;
      mesh.receiveShadow = true;
      mesh.userData.depthMaterial = l.depth;
      mesh.customDepthMaterial = l.shadowDepth;
      mesh.count = 0;
      return mesh;
    });
    view.soldiers = makeSoldiers(settings.soldiers, settings.seed);
    view.shots = makeShots(view.soldiers, settings.seed);
    view.ants = makeAnts(settings.ants, settings.seed, view.soldiers);
    applyDeaths(view.ants, view.shots);
    view.muzzles = view.shots.map((h) => {
      const rifle = soldierParts3D(view.soldiers[h.soldier], h.t).rifle;
      const dir = new Vector3(0, 1, 0).transformDirection(rifle);
      return { at: new Vector3(0, 1.45, 0).applyMatrix4(rifle), dir };
    });
    view.troop = new Troop(soldierParts(soldierFile.scene), settings.soldiers);
    const napoleon = generalParts(generalFile.scene);
    view.shoulder = napoleon.armR.pivot;
    view.general = new Troop(napoleon, 1);
    view.overlay = makeOverlay(settings.ants);
    view.group.add(
      view.overlay.group,
      buildBattlefield(settings.seed), ...view.meshes, ...view.troop.meshes.map((m) => m[1]), ...view.general.meshes.map((m) => m[1]),
      view.effects.group,
    );
    return view;
  }

  update(t: number, camera: PerspectiveCamera, pixelHeight: number) {
    const surfaces: (Surface & PartMatrices)[] = this.soldiers.map((s) => {
      const m = soldierParts3D(s, t);
      // Climbing coordinates are heights above the feet of an upright soldier.
      const root = rootMatrix(soldierAt(s, t));
      const surface = { ...m, legL: m.thighL ?? root, legR: m.thighR ?? root, shinL: m.shinL, shinR: m.shinR, torso: m.torso };
      return surface;
    });
    surfaces.forEach((m, i) => this.troop.set(i, m));
    this.troop.commit();
    this.general.set(0, generalParts3D(t, this.shoulder));
    this.general.commit();
    this.placeAnts(t, camera, pixelHeight, surfaces);
    this.overlay.update(t);
    this.effects.update(t, this.shots, this.muzzles, camera, pixelHeight);
  }

  private placeAnts(t: number, camera: PerspectiveCamera, pixelHeight: number, surfaces: Surface[]) {
    camera.updateMatrixWorld();
    const frustum = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const sphere = new Sphere(new Vector3(), 0.06);
    const recent = this.shots.filter((h) => h.t <= t && t - h.t < 1.7);
    const counts = [0, 0, 0];
    const m = new Matrix4(), x = new Vector3(), y = new Vector3(), z = new Vector3();
    // Measured for a 1920 px tall film, so the preview and the export look alike.
    const focal = 1920 / (2 * Math.tan((camera.fov * Math.PI) / 360));
    void pixelHeight;
    const s = this.state;
    for (const ant of this.ants) {
      if (!antAt(ant, t, recent, surfaces, this.stride, s)) continue;
      sphere.center.copy(s.position);
      if (!frustum.intersectsSphere(sphere)) continue;
      // Level of detail from the size on screen.
      const pixels = (0.032 * focal) / Math.max(0.01, camera.position.distanceTo(s.position));
      let level = pixels > 220 ? 0 : pixels > 36 ? 1 : 2;
      // Readability: a worker never shrinks below a few pixels, so the swarm stays visible from far away.
      const boost = Math.min(3, Math.max(1, 14 / pixels));
      while (level < 2 && counts[level] >= this.lods[level].capacity) level++;
      const lod = this.lods[level];
      const i = counts[level]++;
      y.copy(s.up);
      z.copy(s.forward).addScaledVector(y, -s.forward.dot(y)).normalize();
      x.crossVectors(y, z);
      m.makeBasis(x, y, z).scale(x.setScalar(ant.size * boost)).setPosition(s.position);
      this.meshes[level].setMatrixAt(i, m);
      const base = s.clip === ATTACK ? FRAMES : s.clip === DEAD ? FRAMES * 2 : 0;
      const f = s.phase * (s.clip === DEAD ? FRAMES - 1 : FRAMES);
      const f0 = Math.floor(f) % FRAMES;
      const f1 = s.clip === DEAD ? Math.min(FRAMES - 1, f0 + 1) : (f0 + 1) % FRAMES;
      lod.anim.setXYZ(i, base + f0, base + f1, f - Math.floor(f));
    }
    this.meshes.forEach((mesh, level) => {
      mesh.count = counts[level];
      mesh.instanceMatrix.needsUpdate = true;
      this.lods[level].anim.needsUpdate = true;
    });
  }

  dispose() {
    this.group.traverse((o) => {
      const mesh = o as InstancedMesh;
      mesh.geometry?.dispose();
    });
  }
}
