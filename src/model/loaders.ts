import {
  AnimationMixer, Bone, Box3, BufferAttribute, BufferGeometry, Color, DoubleSide,
  Group, LoadingManager, Material, Matrix3, Matrix4, Mesh, MeshStandardMaterial, Object3D, SkinnedMesh, Vector3,
  type AnimationClip,
} from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { BoneData, Keyframe, Vec3 } from '../core/types';
import { uid } from '../core/util';
import { arr, poseFromDelta, sortBones } from '../rig/skeleton';

export const MODEL_EXTENSIONS = ['stl', 'obj', 'glb', 'gltf'];
const MAX_TRIANGLES = 2_500_000;
const HEAVY_TRIANGLES = 400_000;
/** Imported models are scaled so that their longest side has this length. */
export const NORMAL_SIZE = 2;

export interface SourceFile {
  name: string;
  data: Uint8Array;
}

export interface ModelMesh {
  name: string;
  geometry: BufferGeometry;
  /** Index into `materials` for each geometry group (or the whole mesh). */
  materialSlots: number[];
}

export interface ImportedClip {
  name: string;
  duration: number;
  tracks: Record<string, Keyframe[]>;
}

export interface ImportedSkeleton {
  bones: BoneData[];
  /** Per mesh: four indices into `bones` and four weights per vertex. */
  weights: { indices: Uint16Array; weights: Float32Array }[];
  clips: ImportedClip[];
}

export interface ModelInfo {
  name: string;
  vertices: number;
  triangles: number;
  /** Size in the units of the source file. */
  dimensions: Vec3;
  meshes: number;
  hasSkeleton: boolean;
}

export interface ImportedModel {
  meshes: ModelMesh[];
  materials: MeshStandardMaterial[];
  info: ModelInfo;
  skeleton: ImportedSkeleton | null;
  warnings: string[];
  /** Maps source coordinates to normalised model space. */
  normalise: Matrix4;
}

export class ImportError extends Error {}

const extension = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
const basename = (path: string) => decodeURIComponent(path.split(/[\\/]/).pop() ?? path).toLowerCase();

function toStandard(m: Material): MeshStandardMaterial {
  if (m instanceof MeshStandardMaterial) return m;
  const src = m as unknown as Partial<MeshStandardMaterial> & { shininess?: number };
  const out = new MeshStandardMaterial({
    name: m.name,
    color: src.color?.clone() ?? new Color('#b8b2a8'),
    map: src.map ?? null,
    normalMap: src.normalMap ?? null,
    emissive: src.emissive?.clone() ?? new Color(0),
    emissiveMap: src.emissiveMap ?? null,
    alphaMap: src.alphaMap ?? null,
    opacity: m.opacity,
    transparent: m.transparent,
    alphaTest: m.alphaTest,
    side: m.side,
    vertexColors: m.vertexColors,
    roughness: src.shininess !== undefined ? Math.max(0.15, 1 - Math.sqrt(src.shininess / 1000)) : 0.65,
    metalness: 0,
  });
  return out;
}

export const defaultMaterial = (vertexColors = false) =>
  new MeshStandardMaterial({
    name: 'Default',
    color: vertexColors ? '#ffffff' : '#c2a98c',
    roughness: 0.55,
    metalness: 0.05,
    vertexColors,
    side: DoubleSide,
  });

/** Copies a mesh's geometry into the coordinate system of the model root. */
function bakeGeometry(mesh: Mesh): BufferGeometry {
  const src = mesh.geometry;
  const position = src.getAttribute('position');
  const g = new BufferGeometry();
  const points = new Float32Array(position.count * 3);
  const v = new Vector3();
  const skinned = mesh instanceof SkinnedMesh;
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    if (skinned) mesh.applyBoneTransform(i, v);
    v.applyMatrix4(mesh.matrixWorld);
    v.toArray(points, i * 3);
  }
  g.setAttribute('position', new BufferAttribute(points, 3));
  for (const name of ['uv', 'uv1', 'color'] as const) {
    const a = src.getAttribute(name);
    if (a) g.setAttribute(name, a.clone());
  }
  const normal = src.getAttribute('normal');
  if (normal && !skinned) {
    const n = normal.clone() as BufferAttribute;
    n.applyNormalMatrix(new Matrix3().getNormalMatrix(mesh.matrixWorld));
    g.setAttribute('normal', n);
  }
  let index: number[] | null = src.index ? Array.from(src.index.array) : null;
  if (mesh.matrixWorld.determinant() < 0) {
    index ??= Array.from({ length: position.count }, (_, i) => i);
    for (let i = 0; i + 2 < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  }
  if (index) g.setIndex(index);
  src.groups.forEach((gr) => g.addGroup(gr.start, gr.count, gr.materialIndex));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  return g;
}

interface Parsed {
  root: Object3D;
  animations: AnimationClip[];
  warnings: string[];
}

async function parseFiles(files: SourceFile[]): Promise<Parsed & { main: SourceFile }> {
  const main = files.find((f) => MODEL_EXTENSIONS.includes(extension(f.name)));
  if (!main) throw new ImportError('No supported model found. Choose an STL, OBJ, GLB or GLTF file.');
  if (!main.data.byteLength) throw new ImportError(`"${main.name}" is empty.`);
  const warnings: string[] = [];
  const urls = new Map<string, string>();
  for (const f of files) urls.set(basename(f.name), URL.createObjectURL(new Blob([f.data.slice()])));
  const missing = new Set<string>();
  const manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (url.startsWith('data:') || url.startsWith('blob:')) return url;
    const hit = urls.get(basename(url));
    if (hit) return hit;
    missing.add(basename(url));
    // A transparent pixel keeps loading local: nothing is ever fetched from the network.
    return 'data:image/gif;base64,R0lGODlhAQABAIAAAP///////yH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  });
  let busy = false;
  const settled = new Promise<void>((resolve) => {
    manager.onStart = () => (busy = true);
    manager.onLoad = () => resolve();
    setTimeout(resolve, 15000);
  });

  const buffer = main.data.slice().buffer as ArrayBuffer;
  const ext = extension(main.name);
  let root: Object3D;
  let animations: AnimationClip[] = [];
  try {
    if (ext === 'stl') {
      const g = new STLLoader().parse(buffer);
      if (!g.getAttribute('position')?.count) throw new ImportError('The STL file contains no triangles.');
      const colored = !!g.getAttribute('color');
      const smooth = toCreasedNormals(g, (40 * Math.PI) / 180);
      root = new Mesh(smooth, defaultMaterial(colored));
      root.name = main.name.replace(/\.stl$/i, '');
    } else if (ext === 'obj') {
      const text = new TextDecoder().decode(main.data);
      const loader = new OBJLoader(manager);
      const mtl = files.find((f) => extension(f.name) === 'mtl');
      if (mtl) {
        const creator = new MTLLoader(manager).parse(new TextDecoder().decode(mtl.data), '');
        creator.preload();
        loader.setMaterials(creator);
      } else if (/^mtllib\s/m.test(text)) {
        warnings.push('The OBJ refers to a material file that was not selected; a default material is used. Import the .mtl and textures together with the .obj.');
      }
      root = loader.parse(text);
      if (!mtl) {
        const fallback = defaultMaterial();
        root.traverse((o) => {
          if (o instanceof Mesh) o.material = o.geometry.getAttribute('color') ? defaultMaterial(true) : fallback;
        });
      }
    } else {
      const loader = new GLTFLoader(manager);
      loader.setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.parseAsync(ext === 'gltf' ? new TextDecoder().decode(main.data) : buffer, '');
      root = gltf.scene;
      animations = gltf.animations;
    }
    if (busy) await settled;
  } catch (err) {
    if (err instanceof ImportError) throw err;
    const text = err instanceof Error ? err.message : String(err);
    if (/draco/i.test(text)) throw new ImportError('This glTF uses Draco compression, which is not supported yet. Re-export it without Draco.');
    if (/ktx2|basis/i.test(text)) throw new ImportError('This glTF uses KTX2 textures, which are not supported yet.');
    throw new ImportError(`Could not read "${main.name}": ${text}`);
  } finally {
    setTimeout(() => urls.forEach((u) => URL.revokeObjectURL(u)), 20000);
  }
  if (missing.size) warnings.push(`Missing file(s): ${[...missing].join(', ')}. Select them together with the model to include them.`);
  return { root, animations, warnings, main };
}

/** Turns a loaded scene into baked, normalised meshes plus an optional skeleton. */
export function processScene(root: Object3D, name: string, animations: AnimationClip[] = [], warnings: string[] = []): ImportedModel {
  root.updateMatrixWorld(true);
  const sources: Mesh[] = [];
  let morphs = false;
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const p = o.geometry.getAttribute('position');
    if (!p || p.count < 3) return;
    if (Object.keys(o.geometry.morphAttributes).length) morphs = true;
    if (o instanceof SkinnedMesh) o.skeleton.update();
    sources.push(o);
  });
  if (!sources.length) throw new ImportError('The file contains no triangle geometry.');
  const triangles = sources.reduce(
    (a, m) => a + (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3, 0,
  );
  if (triangles > MAX_TRIANGLES) {
    throw new ImportError(`The model has ${Math.round(triangles).toLocaleString()} triangles. The limit is ${MAX_TRIANGLES.toLocaleString()}; simplify (decimate) it first.`);
  }
  if (triangles > HEAVY_TRIANGLES) warnings.push('This is a heavy model. Rigging and playback may be slow; decimating it will help.');
  if (morphs) warnings.push('Morph targets (shape keys) are not supported and were ignored.');

  const materials: MeshStandardMaterial[] = [];
  const slotOf = new Map<Material, number>();
  const meshes: ModelMesh[] = sources.map((mesh, i) => {
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const materialSlots = list.map((m) => {
      let slot = slotOf.get(m);
      if (slot === undefined) {
        slot = materials.length;
        const std = toStandard(m);
        std.name ||= `Material ${slot + 1}`;
        materials.push(std);
        slotOf.set(m, slot);
      }
      return slot;
    });
    return { name: mesh.name || `Mesh ${i + 1}`, geometry: bakeGeometry(mesh), materialSlots };
  });

  const box = new Box3();
  for (const m of meshes) {
    const p = m.geometry.getAttribute('position').array;
    for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) throw new ImportError('The geometry contains invalid coordinates.');
    m.geometry.computeBoundingBox();
    box.union(m.geometry.boundingBox!);
  }
  const size = box.getSize(new Vector3());
  const longest = Math.max(size.x, size.y, size.z);
  if (!(longest > 0)) throw new ImportError('The model has zero size.');
  const center = box.getCenter(new Vector3());
  const k = NORMAL_SIZE / longest;
  const normalise = new Matrix4().makeScale(k, k, k).multiply(new Matrix4().makeTranslation(-center.x, -box.min.y, -center.z));
  for (const m of meshes) {
    m.geometry.applyMatrix4(normalise);
    m.geometry.computeBoundingBox();
    m.geometry.computeBoundingSphere();
  }

  const skeleton = extractSkeleton(root, sources, animations, normalise);
  return {
    meshes,
    materials,
    skeleton,
    warnings,
    normalise,
    info: {
      name,
      vertices: meshes.reduce((a, m) => a + m.geometry.getAttribute('position').count, 0),
      triangles: Math.round(triangles),
      dimensions: arr(size),
      meshes: meshes.length,
      hasSkeleton: !!skeleton,
    },
  };
}

function extractSkeleton(
  root: Object3D, sources: Mesh[], animations: AnimationClip[], normalise: Matrix4,
): ImportedSkeleton | null {
  const joints: Bone[] = [];
  for (const m of sources) {
    if (m instanceof SkinnedMesh) for (const j of m.skeleton.bones) if (j && !joints.includes(j)) joints.push(j);
  }
  if (!joints.length) return null;
  const ancestor = (o: Object3D): number => {
    for (let p: Object3D | null = o.parent; p; p = p.parent) {
      const i = joints.indexOf(p as Bone);
      if (i >= 0) return i;
    }
    return -1;
  };
  const ids = joints.map(() => uid('bone'));
  const heads = joints.map((j) => new Vector3().setFromMatrixPosition(j.matrixWorld).applyMatrix4(normalise));
  const used = new Set<string>();
  const bones: BoneData[] = joints.map((j, i) => {
    const parent = ancestor(j);
    const child = joints.findIndex((_, c) => ancestor(joints[c]) === i);
    let tail: Vector3;
    if (child >= 0 && heads[child].distanceTo(heads[i]) > 1e-4) tail = heads[child].clone();
    else if (parent >= 0 && heads[i].distanceTo(heads[parent]) > 1e-4) {
      tail = heads[i].clone().add(heads[i].clone().sub(heads[parent]).multiplyScalar(0.6));
    } else tail = heads[i].clone().add(new Vector3(0, 0.1, 0));
    let name = j.name || `Joint ${i + 1}`;
    while (used.has(name)) name += '_';
    used.add(name);
    return { id: ids[i], name, parentId: parent >= 0 ? ids[parent] : null, head: arr(heads[i]), tail: arr(tail), radius: 1, strength: 1 };
  });

  let staticBone = -1;
  const weights = sources.map((mesh) => {
    const count = mesh.geometry.getAttribute('position').count;
    const indices = new Uint16Array(count * 4);
    const w = new Float32Array(count * 4);
    if (mesh instanceof SkinnedMesh) {
      const si = mesh.geometry.getAttribute('skinIndex');
      const sw = mesh.geometry.getAttribute('skinWeight');
      for (let v = 0; v < count; v++) {
        let sum = 0;
        for (let k = 0; k < 4; k++) sum += sw.getComponent(v, k);
        for (let k = 0; k < 4; k++) {
          const joint = mesh.skeleton.bones[si.getComponent(v, k)];
          indices[v * 4 + k] = Math.max(0, joints.indexOf(joint));
          w[v * 4 + k] = sum > 0 ? sw.getComponent(v, k) / sum : k ? 0 : 1;
        }
      }
    } else {
      let bone = ancestor(mesh);
      if (bone < 0) {
        if (staticBone < 0) {
          staticBone = bones.length;
          bones.push({ id: uid('bone'), name: 'Static parts', parentId: null, head: [0, 0, 0], tail: [0, 0.2, 0], radius: 1, strength: 1 });
        }
        bone = staticBone;
      }
      for (let v = 0; v < count; v++) {
        indices[v * 4] = bone;
        w[v * 4] = 1;
      }
    }
    return { indices, weights: w };
  });

  const clips = animations.map((clip, n) => sampleClip(root, clip, n, joints, bones, normalise)).filter((c) => c !== null);
  return { bones, weights, clips };
}

/** Converts a glTF animation into editable keyframes on the imported bones. */
function sampleClip(
  root: Object3D, clip: AnimationClip, n: number, joints: Bone[], bones: BoneData[], normalise: Matrix4,
): ImportedClip | null {
  const duration = Math.min(60, clip.duration);
  if (!(duration > 0)) return null;
  const transforms = new Map<Object3D, [Vector3, Bone['quaternion'], Vector3]>();
  root.traverse((o) => transforms.set(o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
  const restInverse = joints.map((j) => j.matrixWorld.clone().invert());
  const mixer = new AnimationMixer(root);
  mixer.clipAction(clip).play();
  const steps = Math.min(150, Math.max(2, Math.round(duration * 15)));
  const tracks: Record<string, Keyframe[]> = {};
  const inverse = normalise.clone().invert();
  const order = sortBones(bones);
  for (let s = 0; s <= steps; s++) {
    const time = (s / steps) * duration;
    mixer.setTime(Math.min(time, clip.duration - 1e-5));
    root.updateMatrixWorld(true);
    const deltas = new Map<string, Matrix4>();
    joints.forEach((j, i) => {
      deltas.set(bones[i].id, normalise.clone().multiply(j.matrixWorld).multiply(restInverse[i]).multiply(inverse));
    });
    for (const b of order) {
      const d = deltas.get(b.id);
      if (!d) continue;
      const pose = poseFromDelta(b, d, b.parentId ? deltas.get(b.parentId) : undefined);
      (tracks[b.id] ??= []).push({ id: uid('key'), time, ease: 'linear', ...pose });
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  transforms.forEach(([p, q, sc], o) => {
    o.position.copy(p);
    o.quaternion.copy(q);
    o.scale.copy(sc);
  });
  root.updateMatrixWorld(true);
  return { name: clip.name || `Animation ${n + 1}`, duration, tracks };
}

export async function importModel(files: SourceFile[]): Promise<ImportedModel> {
  const parsed = await parseFiles(files);
  return processScene(parsed.root, parsed.main.name, parsed.animations, parsed.warnings);
}

export async function loadProp(files: SourceFile[]): Promise<Group> {
  const model = await importModel(files);
  const group = new Group();
  for (const m of model.meshes) {
    const materials = m.materialSlots.map((s) => model.materials[s]);
    const mesh = new Mesh(m.geometry, m.geometry.groups.length ? materials : materials[0]);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
  }
  return group;
}

