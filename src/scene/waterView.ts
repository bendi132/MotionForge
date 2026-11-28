import {
  CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  Quaternion, RingGeometry, Scene, SphereGeometry, Vector3,
} from 'three';
import type { WaterSettings } from '../core/types';
import { MAX_DROPS, MAX_RINGS, RING_LIFE, WaterSim, type HeightField, type SourceAt } from './waterSim';

/** Draws the water simulation: drops, glass tubes, the liquid inside them and small ripples. */
export class WaterView {
  readonly root = new Group();
  private sim = new WaterSim();
  private drops: InstancedMesh;
  private glass = new Map<string, Mesh>();
  private liquid = new Map<string, Mesh>();
  private rings: Mesh[] = [];
  private glassMat = new MeshPhysicalMaterial({ color: '#ffffff', transparent: true, opacity: 0.14, roughness: 0.05, side: DoubleSide, depthWrite: false });
  private liquidMat = new MeshPhysicalMaterial({ color: '#8fd3ff', transparent: true, opacity: 0.55, roughness: 0.05, clearcoat: 1, depthWrite: false });
  private m = new Matrix4();
  private p = new Vector3();
  private s = new Vector3();
  private q = new Quaternion();

  constructor(scene: Scene) {
    this.drops = new InstancedMesh(
      new SphereGeometry(1, 10, 8),
      new MeshPhysicalMaterial({ color: '#8fd0ff', emissive: '#2a6fa8', emissiveIntensity: 0.6, transparent: true, opacity: 0.9, roughness: 0.05, clearcoat: 1 }),
      MAX_DROPS,
    );
    this.drops.count = 0;
    this.drops.frustumCulled = false;
    this.root.add(this.drops);
    for (let i = 0; i < MAX_RINGS; i++) {
      const mesh = new Mesh(
        new RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2),
        new MeshBasicMaterial({ color: '#dff4ff', transparent: true, opacity: 0, depthWrite: false, side: DoubleSide }),
      );
      mesh.visible = false;
      this.rings.push(mesh);
      this.root.add(mesh);
    }
    scene.add(this.root);
  }

  update(w: WaterSettings, time: number, source: SourceAt, field: HeightField | null = null) {
    this.root.visible = true;
    this.sim.advance(time, w, source, field);

    const n = this.sim.drops.length;
    this.drops.count = n;
    this.sim.drops.forEach((d, i) => {
      this.p.set(d.x, d.y, d.z);
      // Drops sliding on the stone are flat blobs; falling drops are round.
      if (d.surf) this.s.set(0.05, 0.016, 0.05);
      else this.s.setScalar(d.splash ? 0.018 : 0.032);
      this.m.compose(this.p, this.q, this.s);
      this.drops.setMatrixAt(i, this.m);
    });
    this.drops.instanceMatrix.needsUpdate = true;

    const ids = new Set(w.containers.map((c) => c.id));
    for (const [id, mesh] of this.glass) if (!ids.has(id)) { this.root.remove(mesh, this.liquid.get(id)!); this.glass.delete(id); this.liquid.delete(id); }
    for (const c of w.containers) {
      let g = this.glass.get(c.id);
      let l = this.liquid.get(c.id);
      if (!g || !l) {
        g = new Mesh(new CylinderGeometry(1, 1, 1, 32, 1, true).translate(0, 0.5, 0), this.glassMat);
        l = new Mesh(new CylinderGeometry(0.94, 0.94, 1, 32).translate(0, 0.5, 0), this.liquidMat);
        this.glass.set(c.id, g);
        this.liquid.set(c.id, l);
        this.root.add(g, l);
      }
      const level = this.sim.levels.get(c.id) ?? c.level;
      g.position.set(...c.position);
      g.scale.set(c.radius, c.height, c.radius);
      l.position.set(...c.position);
      l.scale.set(c.radius, Math.max(level, 0.0001), c.radius);
      l.visible = level > 0.0005;
    }

    this.rings.forEach((mesh, i) => {
      const r = this.sim.rings[i];
      mesh.visible = !!r;
      if (!r) return;
      const k = r.age / RING_LIFE;
      mesh.position.set(r.x, r.y, r.z);
      mesh.scale.setScalar(0.02 + k * 0.25);
      (mesh.material as MeshBasicMaterial).opacity = (1 - k) * 0.8;
    });
  }

  hide() {
    this.root.visible = false;
  }
}
