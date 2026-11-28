import {
  Bone, BufferAttribute, Color, DoubleSide, Group, Matrix4, Mesh, MeshStandardMaterial, Skeleton, SkinnedMesh, Texture,
} from 'three';
import type { BoneData, MaterialSettings, ProjectDoc } from '../core/types';
import type { ImportedModel } from '../model/loaders';
import { SkinService } from './SkinService';

export interface Weights {
  /** Bone id for each index used in `indices`. */
  boneIds: string[];
  indices: Uint16Array;
  weights: Float32Array;
  parts: Uint32Array;
  signature: string;
}

export const skinSignature = (doc: ProjectDoc) => {
  const bones = doc.rig.bones.map((b) => [b.id, b.head, b.tail, b.radius, b.strength, b.parentId]);
  return JSON.stringify([bones, doc.skin]);
};

export const materialSettings = (m: MeshStandardMaterial): MaterialSettings => ({
  color: `#${m.color.getHexString()}`,
  roughness: m.roughness,
  metalness: m.metalness,
  opacity: m.opacity,
  emissive: `#${m.emissive.getHexString()}`,
  emissiveIntensity: m.emissiveIntensity,
});

/** The imported model as skinned meshes sharing one skeleton. */
export class ModelView {
  readonly group = new Group();
  readonly debug = new Group();
  readonly meshes: SkinnedMesh[] = [];
  readonly counts: number[] = [];
  weights: Weights | null = null;
  private skeleton: Skeleton | null = null;
  private materials: MeshStandardMaterial[];
  private originals: { settings: MaterialSettings; transparent: boolean }[];
  private skinner = new SkinService();
  private pending: { signature: string; promise: Promise<void> } | null = null;
  private debugKey = '';

  constructor(readonly data: ImportedModel) {
    this.materials = data.materials.map((m) => m.clone());
    this.originals = data.materials.map((m) => ({ settings: materialSettings(m), transparent: m.transparent }));
    const positions: number[] = [];
    const index: number[] = [];
    let offset = 0;
    for (const source of data.meshes) {
      const geometry = source.geometry.clone();
      const count = geometry.getAttribute('position').count;
      geometry.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count * 4), 4));
      const w = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) w[i * 4] = 1;
      geometry.setAttribute('skinWeight', new BufferAttribute(w, 4));
      const mats = source.materialSlots.map((s) => this.materials[s]);
      const mesh = new SkinnedMesh(geometry, geometry.groups.length ? mats : mats[0]);
      mesh.name = source.name;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.bindMode = 'detached';
      this.group.add(mesh);
      this.meshes.push(mesh);
      this.counts.push(count);

      const p = geometry.getAttribute('position').array;
      for (let i = 0; i < p.length; i++) positions.push(p[i]);
      const ids = geometry.index;
      if (ids) for (let i = 0; i < ids.count; i++) index.push(ids.getX(i) + offset);
      else for (let i = 0; i < count; i++) index.push(i + offset);
      offset += count;
    }
    this.skinner.setMesh(new Float32Array(positions), new Uint32Array(index));
    this.bindSkeleton(1);
  }

  get vertexCount() {
    return this.counts.reduce((a, b) => a + b, 0);
  }

  private bindSkeleton(size: number) {
    if (this.skeleton && this.skeleton.bones.length === size) return;
    this.skeleton?.dispose();
    // The bones are not part of the scene graph: their world matrices are written directly.
    const bones = Array.from({ length: size }, () => new Bone());
    this.skeleton = new Skeleton(bones, bones.map(() => new Matrix4()));
    for (const m of this.meshes) m.bind(this.skeleton, new Matrix4());
  }

  private apply(w: Weights) {
    this.weights = w;
    this.bindSkeleton(Math.max(1, w.boneIds.length));
    let offset = 0;
    this.meshes.forEach((mesh, i) => {
      const n = this.counts[i] * 4;
      const si = mesh.geometry.getAttribute('skinIndex') as BufferAttribute;
      const sw = mesh.geometry.getAttribute('skinWeight') as BufferAttribute;
      (si.array as Uint16Array).set(w.indices.subarray(offset, offset + n));
      (sw.array as Float32Array).set(w.weights.subarray(offset, offset + n));
      si.needsUpdate = sw.needsUpdate = true;
      offset += n;
    });
    this.debugKey = '';
  }

  /** Weights stored in the imported file, translated to the current bone list. */
  private importedWeights(bones: BoneData[], signature: string): Weights | null {
    const skeleton = this.data.skeleton;
    if (!skeleton) return null;
    const current = new Map(bones.map((b, i) => [b.id, i]));
    const remap = skeleton.bones.map((b) => {
      let source: BoneData | undefined = b;
      while (source && !current.has(source.id)) source = skeleton.bones.find((p) => p.id === source!.parentId);
      return source ? current.get(source.id)! : 0;
    });
    const indices = new Uint16Array(this.vertexCount * 4);
    const weights = new Float32Array(this.vertexCount * 4);
    let offset = 0;
    skeleton.weights.forEach((w) => {
      w.indices.forEach((bone, i) => (indices[offset + i] = remap[bone]));
      weights.set(w.weights, offset);
      offset += w.indices.length;
    });
    return { boneIds: bones.map((b) => b.id), indices, weights, parts: new Uint32Array(this.vertexCount), signature };
  }

  /** Recomputes weights when the rig or skin settings changed. */
  skin(doc: ProjectDoc): Promise<void> {
    const signature = skinSignature(doc);
    if (this.pending?.signature === signature) return this.pending.promise;
    if (this.weights?.signature === signature) return Promise.resolve();
    const bones = doc.rig.bones;
    if (!bones.length) {
      // Without a skeleton the whole model is simply bound to one fixed bone.
      const weights = new Float32Array(this.vertexCount * 4);
      for (let i = 0; i < this.vertexCount; i++) weights[i * 4] = 1;
      this.apply({ boneIds: [], indices: new Uint16Array(this.vertexCount * 4), weights, parts: new Uint32Array(this.vertexCount), signature });
      this.pending = null;
      return Promise.resolve();
    }
    let promise: Promise<void>;
    const imported = doc.skin.useImported ? this.importedWeights(bones, signature) : null;
    if (imported) {
      this.apply(imported);
      promise = Promise.resolve();
      this.pending = null;
    } else {
      promise = this.skinner.compute(bones, doc.skin).then((r) => {
        if (this.pending?.signature !== signature) return;
        this.apply({ ...r, boneIds: bones.map((b) => b.id), signature });
        this.pending = null;
      });
      this.pending = { signature, promise };
    }
    return promise;
  }

  restore(w: Weights) {
    if (w.indices.length === this.vertexCount * 4) this.apply(w);
  }

  get busy() {
    return !!this.pending;
  }

  setPose(deltas: Map<string, Matrix4>) {
    const ids = this.weights?.boneIds ?? [];
    this.skeleton!.bones.forEach((bone, i) => {
      const m = deltas.get(ids[i]);
      if (m) bone.matrixWorld.copy(m);
      else bone.matrixWorld.identity();
    });
  }

  /** Refreshes the bounds that raycasting relies on after the pose changed. */
  updateBounds() {
    this.skeleton!.update();
    for (const m of this.meshes) {
      m.computeBoundingSphere();
      m.computeBoundingBox();
    }
  }

  setMaterials(overrides: Record<string, MaterialSettings>) {
    this.materials.forEach((m, i) => {
      const s = overrides[i] ?? this.originals[i].settings;
      m.color.set(s.color);
      m.roughness = s.roughness;
      m.metalness = s.metalness;
      m.emissive.set(s.emissive);
      m.emissiveIntensity = s.emissiveIntensity;
      m.opacity = s.opacity;
      const transparent = s.opacity < 0.999 || this.originals[i].transparent;
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
    });
  }

  /** Sets or clears the colour texture of one material. */
  setMap(index: number, map: Texture | null) {
    const m = this.materials[index];
    if (!m) return;
    m.map = map;
    m.needsUpdate = true;
  }

  /** Temporary opacity of one material while an animation plays; setMaterials() restores it. */
  setFade(index: number, opacity: number) {
    const m = this.materials[index];
    if (!m) return;
    m.opacity = opacity;
    const transparent = opacity < 0.999 || this.originals[index].transparent;
    if (m.transparent !== transparent) { m.transparent = transparent; m.needsUpdate = true; }
  }

  /** Colour overlay showing how strongly each vertex follows a bone. */
  showWeights(boneId: string | null, visible: boolean) {
    this.debug.visible = visible && !!this.weights;
    this.group.visible = !this.debug.visible;
    if (!this.debug.visible) return;
    const key = `${boneId}:${this.weights!.signature}`;
    if (key === this.debugKey) return;
    this.debugKey = key;
    const w = this.weights!;
    const bone = w.boneIds.indexOf(boneId ?? '');
    const cold = new Color('#26356b'), hot = new Color('#ffb020'), c = new Color();
    let offset = 0;
    this.meshes.forEach((mesh, i) => {
      let view = this.debug.children[i] as Mesh | undefined;
      if (!view) {
        const g = mesh.geometry.clone();
        g.deleteAttribute('skinIndex');
        g.deleteAttribute('skinWeight');
        g.clearGroups();
        view = new Mesh(g, new MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: DoubleSide }));
        this.debug.add(view);
      }
      const colors = new Float32Array(this.counts[i] * 3);
      for (let v = 0; v < this.counts[i]; v++) {
        let amount = 0;
        for (let k = 0; k < 4; k++) if (w.indices[(offset + v) * 4 + k] === bone) amount += w.weights[(offset + v) * 4 + k];
        c.copy(cold).lerp(hot, amount).toArray(colors, v * 3);
      }
      view.geometry.setAttribute('color', new BufferAttribute(colors, 3));
      offset += this.counts[i];
    });
  }

  /** The connected part containing a vertex, used for rigid assignment. */
  partOf(mesh: number, vertex: number): number {
    const offset = this.counts.slice(0, mesh).reduce((a, b) => a + b, 0);
    return this.weights?.parts[offset + vertex] ?? 0;
  }

  dispose() {
    this.skinner.dispose();
    this.skeleton?.dispose();
    this.meshes.forEach((m) => m.geometry.dispose());
    this.debug.children.forEach((c) => {
      (c as Mesh).geometry.dispose();
      ((c as Mesh).material as MeshStandardMaterial).dispose();
    });
    this.materials.forEach((m) => m.dispose());
  }
}
