/**
 * Turns the skinned ant and three parts of its animation clip into vertex textures, so that
 * thousands of instances can each play their own frame. Three levels of detail share the idea.
 */
import {
  AnimationMixer, BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, InstancedBufferAttribute,
  MeshDepthMaterial, MeshPhysicalMaterial, MeshStandardMaterial, NearestFilter, RGBADepthPacking, RGBAFormat,
  SkinnedMesh, Vector3, type AnimationClip, type Material, type Object3D,
} from 'three';
import { MeshoptSimplifier } from 'meshoptimizer';

export const FRAMES = 16;
/** Seconds of the supplied clip used for each behaviour (found by inspecting the model). */
export const SEGMENTS = { walk: [12.2, 13.05], attack: [72.9, 74.7], dead: [66.4, 67.0] } as const;
const ORDER = [SEGMENTS.walk, SEGMENTS.attack, SEGMENTS.dead];
/** Model units from the tip of the head to the end of the gaster. */
const BODY_UNITS = 1050;
/** Model units covered by one walk cycle. */
const STRIDE_UNITS = 640;

export interface AntLod {
  geometry: BufferGeometry;
  material: Material;
  depth: Material;
  shadowDepth: Material;
  anim: InstancedBufferAttribute;
  capacity: number;
}

const TEX = 2048;

function texture(data: Float32Array, height: number) {
  const t = new DataTexture(data, TEX, height, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

function animate(material: Material, pos: DataTexture, nor: DataTexture, count: number) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.vatPos = { value: pos };
    shader.uniforms.vatNor = { value: nor };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform highp sampler2D vatPos; uniform highp sampler2D vatNor;
        attribute float vid; attribute vec3 anim;
        vec3 vat(highp sampler2D tex, float frame) {
          int i = int(frame) * ${count} + int(vid);
          return texelFetch(tex, ivec2(i % ${TEX}, i / ${TEX}), 0).xyz;
        }`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = normalize(mix(vat(vatNor, anim.x), vat(vatNor, anim.y), anim.z));
        #ifdef USE_TANGENT
        vec3 objectTangent = vec3(tangent.xyz);
        #endif`)
      .replace('#include <begin_vertex>', 'vec3 transformed = mix(vat(vatPos, anim.x), vat(vatPos, anim.y), anim.z);');
  };
  material.customProgramCacheKey = () => `vat${count}${material.type}`;
}

function lod(
  geometry: BufferGeometry, material: MeshStandardMaterial, pos: Float32Array, nor: Float32Array, height: number,
  count: number, capacity: number,
): AntLod {
  const anim = new InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
  geometry.setAttribute('anim', anim);
  const p = texture(pos, height), n = texture(nor, height);
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  const shadowDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  [material, depth, shadowDepth].forEach((m) => animate(m, p, n, count));
  return { geometry, material, depth, shadowDepth, anim, capacity };
}

export async function bakeAnt(scene: Object3D, clip: AnimationClip, length: number) {
  await MeshoptSimplifier.ready;
  let mesh: SkinnedMesh | null = null;
  scene.traverse((o) => { if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh; });
  const skin = mesh as SkinnedMesh | null;
  if (!skin) throw new Error('The ant model has no skeleton.');
  const bone = (name: string) => scene.getObjectByName(name)!;
  const source = skin.geometry;
  const count = source.getAttribute('position').count;
  const index = source.getIndex()!;
  const frames = FRAMES * ORDER.length;
  const height = Math.ceil((count * frames) / TEX);
  const pos = new Float32Array(TEX * height * 4), nor = new Float32Array(TEX * height * 4);
  const scale = length / BODY_UNITS;

  const mixer = new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  const work = new BufferGeometry();
  work.setIndex(index);
  const wp = new BufferAttribute(new Float32Array(count * 3), 3);
  work.setAttribute('position', wp);
  const v = new Vector3();

  // Proxy for distant ants: three body blobs and six legs that follow the real bones.
  const LEGS = [['ant_09', 'ant_011', 'ant_012'], ['ant_013', 'ant_015', 'ant_016'], ['ant_017', 'ant_019', 'ant_020'],
    ['ant_021', 'ant_023', 'ant_024'], ['ant_025', 'ant_027', 'ant_028'], ['ant_029', 'ant_031', 'ant_032']];
  const farFrames: number[][] = [];

  for (let c = 0; c < ORDER.length; c++) {
    for (let f = 0; f < FRAMES; f++) {
      const [a, b] = ORDER[c];
      mixer.setTime(a + ((b - a) * f) / FRAMES);
      scene.updateMatrixWorld(true);
      skin.skeleton.update();
      for (let i = 0; i < count; i++) {
        skin.getVertexPosition(i, v).applyMatrix4(skin.matrixWorld);
        wp.setXYZ(i, v.x, v.y, v.z);
      }
      // Feet on the ground, thorax at the origin, root motion removed.
      let floor = Infinity;
      for (let i = 0; i < count; i++) floor = Math.min(floor, wp.getY(i));
      const thorax = bone('ant_00').getWorldPosition(new Vector3());
      const norm = (p: Vector3) => p.set((p.x - thorax.x) * scale, (p.y - floor) * scale, (p.z - thorax.z) * scale);
      work.computeVertexNormals();
      const wn = work.getAttribute('normal');
      for (let i = 0; i < count; i++) {
        const o = ((c * FRAMES + f) * count + i) * 4;
        norm(v.fromBufferAttribute(wp, i));
        pos.set([v.x, v.y, v.z, 1], o);
        nor.set([wn.getX(i), wn.getY(i), wn.getZ(i), 0], o);
      }

      const far: number[] = [];
      const at = (name: string) => norm(bone(name).getWorldPosition(new Vector3()));
      const tri = (p: Vector3, q: Vector3, r: Vector3) => far.push(p.x, p.y, p.z, q.x, q.y, q.z, r.x, r.y, r.z);
      const blob = (m: Vector3, rx: number, ry: number, rz: number) => {
        const p = (x: number, y: number, z: number) => new Vector3(m.x + x * rx, m.y + y * ry, m.z + z * rz);
        const e = p(1, 0, 0), w = p(-1, 0, 0), u = p(0, 1, 0), d = p(0, -1, 0), n = p(0, 0, 1), s = p(0, 0, -1);
        tri(u, n, e); tri(u, e, s); tri(u, s, w); tri(u, w, n);
        tri(d, e, n); tri(d, s, e); tri(d, w, s); tri(d, n, w);
      };
      const head = at('ant_033').lerp(at('ant_034'), 0.45);
      const gaster = at('ant_04');
      blob(head, 0.15 * length, 0.1 * length, 0.16 * length);
      blob(at('ant_00').lerp(at('ant_02'), 0.4), 0.11 * length, 0.09 * length, 0.2 * length);
      blob(gaster, 0.2 * length, 0.15 * length, 0.25 * length);
      const limb = (p: Vector3, q: Vector3, w: number) => {
        const side = new Vector3().subVectors(q, p).cross(new Vector3(0, 1, 0.01)).normalize().multiplyScalar(w);
        const up = new Vector3(0, w, 0);
        tri(p.clone().add(side), q, p.clone().sub(side));
        tri(p.clone().add(up), q, p.clone().sub(up));
      };
      for (const [hip, knee, foot] of LEGS) {
        const k = at(knee);
        limb(at(hip), k, 0.022 * length);
        const tip = at(foot);
        tip.y = Math.max(0, tip.y - 0.04 * length);
        limb(k, tip, 0.018 * length);
      }
      limb(head, at('ant_035'), 0.012 * length);
      limb(head, at('ant_037'), 0.012 * length);
      farFrames.push(far);
    }
  }

  const original = skin.material as MeshStandardMaterial;
  const chitin = () => new MeshPhysicalMaterial({
    map: original.map, normalMap: original.normalMap, color: new Color('#b98a72'),
    roughness: 0.42, metalness: 0, clearcoat: 0.25, clearcoatRoughness: 0.35, side: original.side,
  });
  const withUv = (idx: ArrayLike<number>) => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('uv', source.getAttribute('uv'));
    g.setAttribute('vid', new BufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
    g.setIndex(new BufferAttribute(Uint32Array.from(idx), 1));
    return g;
  };
  const indices = Uint32Array.from(index.array);
  const [mid] = MeshoptSimplifier.simplify(indices, source.getAttribute('position').array instanceof Float32Array
    ? (source.getAttribute('position').array as Float32Array)
    : Float32Array.from({ length: count * 3 }, (_, i) => source.getAttribute('position').getComponent(Math.floor(i / 3), i % 3)),
  3, 1500 * 3, 0.08);

  const farCount = farFrames[0].length / 3;
  const farHeight = Math.ceil((farCount * frames) / TEX);
  const fp = new Float32Array(TEX * farHeight * 4), fn = new Float32Array(TEX * farHeight * 4);
  farFrames.forEach((verts, f) => {
    for (let i = 0; i < farCount; i++) {
      const o = (f * farCount + i) * 4;
      fp.set([verts[i * 3], verts[i * 3 + 1], verts[i * 3 + 2], 1], o);
      fn.set([0, 1, 0, 0], o);
    }
  });
  const farGeometry = new BufferGeometry();
  farGeometry.setAttribute('position', new BufferAttribute(new Float32Array(farCount * 3), 3));
  farGeometry.setAttribute('normal', new BufferAttribute(new Float32Array(farCount * 3), 3));
  farGeometry.setAttribute('vid', new BufferAttribute(Float32Array.from({ length: farCount }, (_, i) => i), 1));
  const farMaterial = new MeshStandardMaterial({ color: '#220b04', roughness: 0.5, side: 2 });

  return {
    stride: STRIDE_UNITS * scale,
    near: lod(withUv(indices), chitin(), pos, nor, height, count, 120),
    mid: lod(withUv(mid), chitin(), pos, nor, height, count, 1800),
    far: lod(farGeometry, farMaterial, fp, fn, farHeight, farCount, 10000),
    triangles: { near: indices.length / 3, mid: mid.length / 3, far: farCount / 3 },
  };
}
