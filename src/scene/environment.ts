import {
  AdditiveBlending, BackSide, BoxGeometry, BufferGeometry, LineBasicMaterial, LineSegments, Matrix4, MeshBasicMaterial, Quaternion, RingGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide,
  Float32BufferAttribute, FogExp2, Group, IcosahedronGeometry, InstancedMesh, Material, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, Points, PointsMaterial,
  RepeatWrapping, ShaderMaterial, SphereGeometry, SRGBColorSpace, Texture, TorusGeometry,
  TubeGeometry, CatmullRomCurve3, Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnvironmentSettings } from '../core/types';
import { rng } from '../core/util';
import { fbm, noise } from './noise';
import { buildMicroscope } from './microscope';

export interface Environment {
  group: Group;
  fog: FogExp2 | null;
  /** Animate to an absolute time; identical times always give identical frames. */
  update(time: number): void;
  dispose(): void;
}

const GROUND_RADIUS = 45;

/** Terrain height; flat around the origin so the subject stands (and walks) on level ground. */
function heightAt(x: number, z: number, s: EnvironmentSettings): number {
  const d = Math.hypot(x, z);
  const far = Math.min(1, Math.max(0, (d - 5) / 9));
  const hills = (fbm(x * 0.09 + 11, z * 0.09 + 5, s.seed) - 0.45) * 5 * far * far;
  const dunes = s.preset === 'desert' ? Math.sin(x * 0.33 + fbm(x * 0.05, z * 0.05, s.seed) * 5) * 0.9 * far : 0;
  const bumps = (fbm(x * 1.7, z * 1.7, s.seed + 3) - 0.5) * 0.05;
  return (hills + dunes) * s.roughness + bumps * s.roughness * (0.15 + far);
}

function groundTextures(s: EnvironmentSettings) {
  const size = 256;
  const color = document.createElement('canvas');
  const bump = document.createElement('canvas');
  color.width = color.height = bump.width = bump.height = size;
  const c = color.getContext('2d')!, b = bump.getContext('2d')!;
  const ci = c.createImageData(size, size), bi = b.createImageData(size, size);
  const tiles = s.preset === 'laboratory';
  const flat = s.preset === 'white' || s.preset === 'studio';
  const contrast = flat ? 0.05 : s.preset === 'desert' ? 0.22 : 0.75;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const coarse = noise((x / size) * 8, (y / size) * 8, s.seed, 8);
      const mid = noise((x / size) * 32, (y / size) * 32, s.seed + 1, 32);
      const fine = noise((x / size) * 96, (y / size) * 96, s.seed + 2, 96);
      const n = coarse * 0.35 + mid * 0.4 + fine * 0.25;
      let v = 1 + (n - 0.5) * contrast;
      if (tiles) v = x % 128 < 2 || y % 128 < 2 ? 0.7 : 0.98 + (fine - 0.5) * 0.04;
      const warm = flat || tiles ? 0 : (coarse - 0.5) * 0.35;
      const i = (y * size + x) * 4;
      ci.data[i] = Math.min(255, 215 * v * (1 + warm));
      ci.data[i + 1] = Math.min(255, 215 * v);
      ci.data[i + 2] = Math.min(255, 215 * v * (1 - warm * 0.5));
      bi.data[i] = bi.data[i + 1] = bi.data[i + 2] = Math.min(255, n * 255);
      ci.data[i + 3] = bi.data[i + 3] = 255;
    }
  }
  c.putImageData(ci, 0, 0);
  b.putImageData(bi, 0, 0);
  const wrap = (canvas: HTMLCanvasElement) => {
    const t = new CanvasTexture(canvas);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(tiles ? 30 : 22, tiles ? 30 : 22);
    t.anisotropy = 8;
    return t;
  };
  const map = wrap(color);
  map.colorSpace = SRGBColorSpace;
  return { map, bumpMap: wrap(bump) };
}

function displaced(source: BufferGeometry, amount: number, seed: number): BufferGeometry {
  // Welding the vertices gives soft shading instead of facets.
  source.deleteAttribute('normal');
  source.deleteAttribute('uv');
  const geometry = mergeVertices(source);
  source.dispose();
  const p = geometry.getAttribute('position');
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = fbm(v.x * 2.1 + v.z * 1.3 + 9, v.y * 2.1 - v.z * 0.7 + 3, seed, 3);
    v.multiplyScalar(1 + (n - 0.5) * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A curved blade or leaf lying along +Z, with unit length. */
function leafGeometry(width: number, lift: number, curl: number, steps = 8): BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const w = Math.sin(Math.PI * Math.min(0.98, u * 0.92 + 0.04)) * width;
    const y = Math.sin(u * Math.PI * 0.8) * lift;
    positions.push(-w, y + curl * w, u, 0, y, u, w, y + curl * w, u);
    uvs.push(0, u, 0.5, u, 1, u);
    if (i < steps) {
      const a = i * 3;
      for (const o of [0, 1]) index.push(a + o, a + o + 3, a + o + 1, a + o + 1, a + o + 3, a + o + 4);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** A tuft made of several thin upright blades. */
function tuftGeometry(blades: number, height: number, seed: number): BufferGeometry {
  const r = rng(seed);
  const parts = Array.from({ length: blades }, () => {
    const g = leafGeometry(0.035 + r() * 0.025, 0.12, 0.3, 3);
    g.rotateX(-Math.PI / 2 + 0.15 + r() * 0.7);
    g.scale(1, height * (0.5 + r() * 0.7), height * (0.5 + r() * 0.7));
    g.rotateY(r() * Math.PI * 2);
    g.translate((r() - 0.5) * 0.25, 0, (r() - 0.5) * 0.25);
    return g;
  });
  return mergeGeometries(parts)!;
}

interface ScatterOptions {
  count: number;
  size: [number, number];
  /** Distance from the centre inside which nothing is placed. */
  clear: number;
  radius?: number;
  sink?: number;
  tilt?: number;
  flatten?: number;
  shadow?: boolean;
  hue?: number;
}

export function buildEnvironment(s: EnvironmentSettings, custom: { ground?: Texture } = {}): Environment {
  const group = new Group();
  group.name = 'environment';
  const world = new Group();
  world.scale.setScalar(s.scale);
  group.add(world);
  const updates: ((t: number) => void)[] = [];
  const random = rng(s.seed * 7919);

  // Sky dome (the engine replaces it with a background image when one is chosen).
  const sky = new Mesh(
    new SphereGeometry(160, 32, 16),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { top: { value: new Color(s.skyTop) }, bottom: { value: new Color(s.skyBottom) }, mode: { value: s.sky === 'solid' ? 1 : s.sky === 'glow' ? 2 : 0 } },
      vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 bottom; uniform float mode; varying vec3 vP;
        void main(){
          float h = clamp(normalize(vP).y * 1.6, 0.0, 1.0);
          vec3 c = mix(bottom, top, h);
          if (mode > 1.5) c = mix(top, bottom, smoothstep(0.0, 0.9, 1.0 - h * 0.5) * 0.8);
          if (mode > 0.5 && mode < 1.5) c = top;
          gl_FragColor = vec4(c, 1.0);
        }`,
    }),
  );
  sky.name = 'sky';
  group.add(sky);

  const ground = new PlaneGeometry(GROUND_RADIUS * 2, GROUND_RADIUS * 2, 220, 220);
  ground.rotateX(-Math.PI / 2);
  const gp = ground.getAttribute('position');
  for (let i = 0; i < gp.count; i++) gp.setY(i, heightAt(gp.getX(i), gp.getZ(i), s) - 0.004);
  ground.computeVertexNormals();
  const textures = groundTextures(s);
  if (custom.ground) {
    custom.ground.wrapS = custom.ground.wrapT = RepeatWrapping;
    custom.ground.repeat.set(14, 14);
  }
  const groundMesh = new Mesh(
    ground,
    new MeshStandardMaterial({
      color: custom.ground ? '#ffffff' : s.groundColor,
      map: custom.ground ?? textures.map,
      bumpMap: textures.bumpMap,
      bumpScale: s.preset === 'white' || s.preset === 'microscope' ? 0 : 1.2,
      roughness: s.preset === 'microscope' ? 0.9 : s.preset === 'laboratory' ? 0.3 : s.preset === 'studio' ? 0.55 : 0.95,
      metalness: 0,
    }),
  );
  groundMesh.receiveShadow = true;
  world.add(groundMesh);

  const scatter = (geometry: BufferGeometry, color: string, o: ScatterOptions, material?: Material) => {
    const count = Math.round(o.count * s.density);
    if (!count) {
      geometry.dispose();
      return;
    }
    const mesh = new InstancedMesh(
      geometry,
      material ?? new MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, side: DoubleSide }),
      count,
    );
    const dummy = new Object3D();
    const base = new Color(color);
    const radius = o.radius ?? 22;
    for (let i = 0; i < count; i++) {
      // Denser close to the subject, where the camera can see detail.
      const d = o.clear + Math.pow(random(), 1.7) * (radius - o.clear);
      const a = random() * Math.PI * 2;
      const x = Math.cos(a) * d, z = Math.sin(a) * d;
      const k = o.size[0] + random() * (o.size[1] - o.size[0]);
      dummy.position.set(x, heightAt(x, z, s) - k * (o.sink ?? 0), z);
      const tilt = o.tilt ?? 0;
      dummy.rotation.set((random() - 0.5) * tilt, random() * Math.PI * 2, (random() - 0.5) * tilt);
      dummy.scale.set(k, k * (o.flatten ?? 1), k);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, base.clone().offsetHSL((random() - 0.5) * (o.hue ?? 0.05), (random() - 0.5) * 0.2, (random() - 0.5) * 0.14));
    }
    mesh.castShadow = o.shadow ?? true;
    mesh.receiveShadow = true;
    world.add(mesh);
  };

  const stone = () => displaced(new IcosahedronGeometry(1, 3), 0.55, s.seed);
  const twig = () => {
    const curve = new CatmullRomCurve3([
      new Vector3(-0.5, 0.03, 0), new Vector3(-0.15, 0.06, 0.07), new Vector3(0.18, 0.03, -0.04), new Vector3(0.5, 0.07, 0.06),
    ]);
    const side = new TubeGeometry(
      new CatmullRomCurve3([new Vector3(0.02, 0.04, 0.02), new Vector3(0.16, 0.1, 0.18), new Vector3(0.24, 0.1, 0.3)]), 8, 0.014, 5,
    );
    return mergeGeometries([new TubeGeometry(curve, 24, 0.025, 6), side])!;
  };
  const moss = () => displaced(new IcosahedronGeometry(1, 4), 1.1, s.seed + 5);

  if (s.preset === 'forest') {
    scatter(moss(), '#486a1d', { count: 520, size: [0.08, 0.34], clear: 1.7, flatten: 0.42, sink: 0.14, hue: 0.06 });
    scatter(tuftGeometry(16, 0.16, s.seed + 4), '#5f8a26', { count: 1800, size: [0.2, 0.5], clear: 0.1, shadow: false, hue: 0.07 });
    scatter(tuftGeometry(14, 0.5, s.seed), '#668f2c', { count: 700, size: [0.15, 0.55], clear: 2 });
    scatter(tuftGeometry(7, 0.35, s.seed + 2), '#7ba336', { count: 600, size: [0.08, 0.22], clear: 0.9, shadow: false });
    scatter(leafGeometry(0.26, 0.08, 0.35), '#7d5422', { count: 110, size: [0.25, 0.7], clear: 2, tilt: 0.3, hue: 0.1 });
    scatter(stone(), '#74736a', { count: 150, size: [0.03, 0.26], clear: 1.8, flatten: 0.6, sink: 0.2 });
    scatter(twig(), '#4c321c', { count: 45, size: [0.5, 1.8], clear: 2.4, tilt: 0.1 });
    scatter(leafGeometry(0.16, 0.5, 0.2), '#35651f', { count: 140, size: [1.6, 4], clear: 8, radius: 26 });
  } else if (s.preset === 'rainforest') {
    scatter(leafGeometry(0.2, 0.6, 0.25), '#2f7a2a', { count: 420, size: [1, 3.8], clear: 7, radius: 26, hue: 0.09 });
    scatter(leafGeometry(0.34, 0.1, 0.3), '#6b4b20', { count: 220, size: [0.2, 0.7], clear: 2, tilt: 0.3, hue: 0.14 });
    scatter(tuftGeometry(10, 0.7, s.seed), '#4d8a2c', { count: 600, size: [0.2, 0.9], clear: 1.8 });
    scatter(moss(), '#3f5f1d', { count: 350, size: [0.05, 0.3], clear: 1.3, flatten: 0.4, sink: 0.12 });
    scatter(new CylinderGeometry(0.06, 0.1, 1, 8).translate(0, 0.5, 0), '#4a3a26', { count: 40, size: [4, 11], clear: 11, radius: 30 });
  } else if (s.preset === 'desert') {
    scatter(stone(), '#a87d52', { count: 160, size: [0.03, 0.3], clear: 1.6, flatten: 0.6, sink: 0.25 });
    scatter(tuftGeometry(16, 0.45, s.seed), '#8d8450', { count: 70, size: [0.3, 1], clear: 3 });
    const arm = (x: number) => mergeGeometries([
      new CylinderGeometry(0.07, 0.07, 0.24, 10).rotateZ(Math.PI / 2).translate(x * 0.17, 0.45, 0),
      new CylinderGeometry(0.07, 0.075, 0.35, 10).translate(x * 0.29, 0.6, 0),
      new SphereGeometry(0.07, 10, 8).translate(x * 0.29, 0.775, 0),
    ])!;
    const cactus = mergeGeometries([
      new CylinderGeometry(0.11, 0.13, 1, 12).translate(0, 0.5, 0), new SphereGeometry(0.11, 12, 8).translate(0, 1, 0), arm(1), arm(-1),
    ])!;
    scatter(cactus, '#51733a', { count: 26, size: [1.2, 3.5], clear: 8, radius: 28 });
  } else if (s.preset === 'rocky') {
    scatter(stone(), '#7d766d', { count: 600, size: [0.03, 0.25], clear: 1.4, flatten: 0.65, sink: 0.2 });
    scatter(stone(), '#5f5a55', { count: 90, size: [0.4, 2.2], clear: 4.5, radius: 28, flatten: 0.75, sink: 0.35, tilt: 0.6 });
    scatter(tuftGeometry(7, 0.3, s.seed), '#78803f', { count: 120, size: [0.2, 0.5], clear: 2 });
  } else if (s.preset === 'pond') {
    scatter(stone(), '#6b6657', { count: 200, size: [0.04, 0.3], clear: 1.6, flatten: 0.55, sink: 0.25 });
    scatter(tuftGeometry(9, 1.3, s.seed), '#5d8a35', { count: 260, size: [0.7, 2.2], clear: 4.5, radius: 20 });
    scatter(moss(), '#4d6a22', { count: 200, size: [0.05, 0.25], clear: 1.4, flatten: 0.35, sink: 0.1 });
    const pad = new CylinderGeometry(1, 1, 0.02, 28, 1, false, 0.35, Math.PI * 2 - 0.35).translate(0, 0.06, 0);
    scatter(pad, '#3f7d35', { count: 45, size: [0.35, 1.1], clear: 4, radius: 16 });
    const water = new Mesh(
      new PlaneGeometry(90, 90, 90, 90).rotateX(-Math.PI / 2),
      new MeshPhysicalMaterial({ color: '#2c6a72', roughness: 0.22, metalness: 0.05, transparent: true, opacity: 0.45 }),
    );
    water.position.y = 0.035;
    water.receiveShadow = true;
    world.add(water);
    const wp = water.geometry.getAttribute('position');
    updates.push((t) => {
      for (let i = 0; i < wp.count; i++) {
        wp.setY(i, Math.sin(wp.getX(i) * 2.3 + t * 1.5) * 0.008 + Math.sin(wp.getZ(i) * 3.1 - t * 1.9) * 0.007);
      }
      wp.needsUpdate = true;
      water.geometry.computeVertexNormals();
    });
  } else if (s.preset === 'underwater') {
    scatter(stone(), '#7b755f', { count: 200, size: [0.04, 0.5], clear: 1.6, flatten: 0.6, sink: 0.25 });
    scatter(displaced(new IcosahedronGeometry(1, 3), 1.4, s.seed + 9), '#c45a58', { count: 40, size: [0.2, 0.7], clear: 5.5, hue: 0.18 });
    const weed = leafGeometry(0.045, 0.1, 0.4).rotateX(-Math.PI / 2);
    const material = new MeshStandardMaterial({ color: '#3f7f3a', side: DoubleSide, roughness: 0.7 });
    const plants = Array.from({ length: Math.round(110 * s.density) }, () => {
      const m = new Mesh(weed, material);
      const d = 7 + random() * 14, a = random() * Math.PI * 2;
      m.position.set(Math.cos(a) * d, heightAt(Math.cos(a) * d, Math.sin(a) * d, s), Math.sin(a) * d);
      m.rotation.y = random() * Math.PI * 2;
      m.scale.setScalar(0.7 + random() * 2);
      m.castShadow = true;
      world.add(m);
      return { m, phase: random() * 6 };
    });
    updates.push((t) => plants.forEach(({ m, phase }) => {
      m.rotation.z = Math.sin(t * 1.1 + phase) * 0.18;
      m.rotation.x = Math.cos(t * 0.8 + phase) * 0.12;
    }));
  } else if (s.preset === 'laboratory') {
    const glass = new MeshPhysicalMaterial({ color: '#cfe8ef', roughness: 0.05, transparent: true, opacity: 0.28, side: DoubleSide });
    const count = Math.round(14 * s.density);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + random() * 0.3, d = 6 + random() * 5, h = 0.7 + random() * 1.6, r = 0.25 + random() * 0.35;
      const beaker = new Mesh(new CylinderGeometry(r, r, h, 28, 1, true), glass);
      beaker.position.set(Math.cos(a) * d, h / 2, Math.sin(a) * d);
      const liquid = new Mesh(
        new CylinderGeometry(r * 0.94, r * 0.94, h * 0.45, 28),
        new MeshStandardMaterial({ color: new Color().setHSL(random(), 0.55, 0.5), roughness: 0.15 }),
      );
      liquid.position.set(beaker.position.x, h * 0.23, beaker.position.z);
      world.add(beaker, liquid);
    }
    const shelf = new MeshStandardMaterial({ color: '#e7ecef', roughness: 0.5 });
    for (let i = -4; i <= 4; i++) {
      const cabinet = new Mesh(new BoxGeometry(2.8, 3 + (i % 2 ? 0.4 : 0), 1), shelf);
      cabinet.position.set(i * 3, 1.5, -16);
      cabinet.castShadow = cabinet.receiveShadow = true;
      world.add(cabinet);
    }
  } else if (s.preset === 'microscope') {
    buildMicroscope({ world, settings: s, random, scatter, displaced });
  } else if (s.preset === 'abstract') {
    // Glowing rings on the floor give the camera a sense of distance.
    [2.1, 3.6, 5.8, 9, 14].forEach((r, i) => {
      const color = new Color().setHSL(0.55 + i * 0.08, 0.85, 0.55);
      const ring = new Mesh(
        new TorusGeometry(r, 0.012 + i * 0.004, 6, 160).rotateX(Math.PI / 2),
        new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.6 }),
      );
      ring.position.y = 0.012;
      world.add(ring);
    });
    const count = Math.round(36 * s.density);
    const shapes = Array.from({ length: count }, (_, i) => {
      const hue = 0.52 + random() * 0.4;
      const material = new MeshStandardMaterial({
        color: new Color().setHSL(hue, 0.6, 0.35), emissive: new Color().setHSL(hue, 0.8, 0.4), emissiveIntensity: i % 3 ? 0.15 : 1.4, roughness: 0.25, metalness: 0.6,
      });
      const m = new Mesh(i % 2 ? new TorusGeometry(1, 0.08, 10, 48) : new IcosahedronGeometry(1, 0), material);
      const d = 7 + random() * 18, a = random() * Math.PI * 2;
      m.position.set(Math.cos(a) * d, 0.6 + random() * 7, Math.sin(a) * d);
      m.scale.setScalar(0.15 + random() * 0.8);
      world.add(m);
      return { m, y: m.position.y, phase: random() * 6, speed: 0.1 + random() * 0.4 };
    });
    updates.push((t) => shapes.forEach(({ m, y, phase, speed }) => {
      m.rotation.set(t * speed + phase, t * speed * 0.7, 0);
      m.position.y = y + Math.sin(t * 0.5 + phase) * 0.35;
    }));
  }

  // Drifting dust, pollen or bubbles.
  const amount = Math.round(s.particles * 700);
  if (amount) {
    const bubbles = s.preset === 'underwater';
    const seeds = Array.from({ length: amount }, () => [(random() - 0.5) * 26, random() * 8, (random() - 0.5) * 26, random() * 6.28, 0.3 + random()]);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(amount * 3), 3));
    const dot = document.createElement('canvas');
    dot.width = dot.height = 32;
    const c = dot.getContext('2d')!;
    const gradient = c.createRadialGradient(16, 16, 0, 16, 16, 15);
    gradient.addColorStop(0, bubbles ? 'rgba(255,255,255,0.15)' : 'rgba(255,255,255,1)');
    gradient.addColorStop(bubbles ? 0.75 : 0.35, 'rgba(255,255,255,0.7)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gradient;
    c.fillRect(0, 0, 32, 32);
    const points = new Points(g, new PointsMaterial({
      map: new CanvasTexture(dot), color: bubbles ? '#d8f6ff' : '#fff1c4', size: bubbles ? 0.07 : 0.03,
      transparent: true, opacity: 0.75, depthWrite: false, blending: AdditiveBlending,
    }));
    points.frustumCulled = false;
    world.add(points);
    updates.push((t) => {
      const p = g.getAttribute('position');
      seeds.forEach(([x, y, z, phase, speed], i) => {
        const rise = bubbles ? speed * 0.9 : speed * 0.05;
        p.setXYZ(i, x + Math.sin(t * speed * 0.6 + phase) * 0.25, (y + t * rise) % 8, z + Math.cos(t * speed * 0.5 + phase) * 0.25);
      });
      p.needsUpdate = true;
    });
  }

  // Rain: thin streaks falling through a box around the scene. The count and opacity follow the strength at time t.
  if ((s.rain ?? 0) > 0) {
    const N = 16000, H = 11, W = 30;
    const drops = Array.from({ length: N }, () => [(random() - 0.5) * W, random() * H, (random() - 0.5) * W, 11 + random() * 5]);
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(new Float32Array(N * 6), 3));
    const mat = new LineBasicMaterial({ color: '#d5dde6', transparent: true, opacity: 0.4, depthWrite: false });
    const lines = new LineSegments(g, mat);
    lines.frustumCulled = false;
    world.add(lines);
    const start = s.rainStart ?? 0, ramp = Math.max(0.1, s.rainRamp ?? 4);
    updates.push((t) => {
      const k = Math.min(1, Math.max(0, (t - start) / ramp));
      const strength = (s.rain ?? 0) * k * k * (3 - 2 * k);
      g.setDrawRange(0, Math.round(N * strength) * 2);
      mat.opacity = 0.12 + 0.26 * strength;
      if (strength <= 0) return;
      const p = g.getAttribute('position');
      for (let i = 0; i < N; i++) {
        const [x, y, z, speed] = drops[i];
        const fall = (y - t * speed) % H;
        const yy = fall < 0 ? fall + H : fall;
        const wind = 0.18, len = 0.3 + speed * 0.02;
        p.setXYZ(i * 2, x + yy * wind, yy, z);
        p.setXYZ(i * 2 + 1, x + (yy + len) * wind, yy + len, z);
      }
      p.needsUpdate = true;
    });
  }

  // Rain splashes: small rings that widen and fade where drops hit the ground, with random phases.
  if ((s.rain ?? 0) > 0) {
    const SN = 260, W = 30;
    const ring = new RingGeometry(0.045, 0.065, 16).rotateX(-Math.PI / 2);
    const rmat = new MeshBasicMaterial({ color: '#e6f1fa', transparent: true, opacity: 0.3, depthWrite: false });
    const rings = new InstancedMesh(ring, rmat, SN);
    rings.frustumCulled = false;
    const spots = Array.from({ length: SN }, () => ({ x: (random() - 0.5) * W, z: (random() - 0.5) * W, phase: random(), rate: 1.6 + random() * 1.2, size: 0.6 + random() * 0.8 }));
    world.add(rings);
    const start = s.rainStart ?? 0, ramp = Math.max(0.1, s.rainRamp ?? 4);
    const m = new Matrix4(), q = new Quaternion(), v = new Vector3(), sc = new Vector3();
    updates.push((t) => {
      const k = Math.min(1, Math.max(0, (t - start) / ramp));
      const strength = (s.rain ?? 0) * k * k * (3 - 2 * k);
      rings.visible = strength > 0;
      rmat.opacity = 0.12 + 0.3 * strength;
      if (strength <= 0) return;
      spots.forEach((sp, i) => {
        const ph = (sp.phase + t * sp.rate) % 1;
        const grow = ph < 0.9 ? ph / 0.9 : 0;
        v.set(sp.x, s.rainSplashY ?? 0.02, sp.z);
        sc.setScalar(Math.max(0.0001, sp.size * (0.15 + 0.85 * grow)));
        m.compose(v, q, sc);
        rings.setMatrixAt(i, m);
      });
      rings.instanceMatrix.needsUpdate = true;
    });
  }

  const fog = s.fog > 0 ? new FogExp2(new Color(s.skyBottom), s.fog / s.scale) : null;
  const update = (t: number) => updates.forEach((u) => u(t));
  update(0);
  return {
    group,
    fog,
    update,
    dispose() {
      group.traverse((o) => {
        const m = o as Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        mats.forEach((mat) => {
          (mat as PointsMaterial).map?.dispose();
          (mat as MeshStandardMaterial).bumpMap?.dispose();
          mat.dispose();
        });
        if (o instanceof InstancedMesh) o.dispose();
      });
      textures.map.dispose();
      custom.ground?.dispose();
    },
  };
}

