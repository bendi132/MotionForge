import {
  BufferGeometry, CanvasTexture, CatmullRomCurve3, ConeGeometry, DoubleSide, Group, IcosahedronGeometry,
  Material, Mesh, MeshPhysicalMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry,
  SRGBColorSpace, TubeGeometry, Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnvironmentSettings } from '../core/types';

/** Real sizes in micrometres. One scene unit is `micronsPerUnit` µm (10 by default). */
export interface MicroscopeContext {
  world: Group;
  settings: EnvironmentSettings;
  random: () => number;
  scatter: (geometry: BufferGeometry, color: string, o: {
    count: number; size: [number, number]; clear: number; radius?: number; sink?: number; tilt?: number;
    flatten?: number; shadow?: boolean; hue?: number;
  }, material?: Material) => void;
  displaced: (g: BufferGeometry, amount: number, seed: number) => BufferGeometry;
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
};
const texture = (c: HTMLCanvasElement, repeat = false) => {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
};

/** Yellow-green granular chloroplast with a thin pale rim, for Pediastrum cells. */
function chloroplast(random: () => number) {
  const [c, g] = canvas(128, 128);
  g.fillStyle = '#6f9526';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 700; i++) {
    const r = 1 + random() * 3.2;
    const light = random() > 0.5;
    g.fillStyle = light ? `rgba(170,195,60,${0.3 + random() * 0.4})` : `rgba(40,80,20,${0.3 + random() * 0.4})`;
    g.beginPath();
    g.arc(random() * 128, random() * 128, r, 0, Math.PI * 2);
    g.fill();
  }
  return texture(c);
}

/** One cell of a filament: cross walls at the ends and (optionally) a spiral chloroplast band. */
function filamentTexture(kind: 'spirogyra' | 'oedogonium' | 'oscillatoria', random: () => number) {
  const [c, g] = canvas(256, 64);
  const bg = kind === 'spirogyra' ? '#d9e6b2' : kind === 'oedogonium' ? '#a9c05a' : '#7fa88a';
  g.fillStyle = bg;
  g.fillRect(0, 0, 256, 64);
  if (kind === 'spirogyra') {
    g.strokeStyle = '#3f8f2c';
    g.lineWidth = 7;
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      for (let x = -40; x < 300; x += 4) {
        const y = ((x * 0.28 + k * 32) % 64 + 64) % 64;
        x === -40 ? g.moveTo(x, y) : g.lineTo(x, y);
      }
      g.stroke();
    }
    g.fillStyle = '#e8f2c0';
    for (let i = 0; i < 7; i++) {
      g.beginPath();
      g.arc(24 + i * 34, 32 + Math.sin(i * 1.7) * 10, 4, 0, Math.PI * 2);
      g.fill();
    }
  } else if (kind === 'oedogonium') {
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(55,105,30,${0.2 + random() * 0.4})`;
      g.beginPath();
      g.arc(random() * 256, random() * 64, 1 + random() * 3, 0, Math.PI * 2);
      g.fill();
    }
  } else {
    for (let i = 0; i < 300; i++) {
      g.fillStyle = `rgba(40,90,80,${0.15 + random() * 0.3})`;
      g.fillRect(random() * 256, random() * 64, 2 + random() * 3, 2);
    }
  }
  g.fillStyle = 'rgba(90,70,30,0.9)';
  g.fillRect(0, 0, 5, 64);
  g.fillRect(251, 0, 5, 64);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  g.fillRect(0, 0, 256, 10);
  return texture(c, true);
}

/** Network of polygonal cells for a bit of plant tissue. */
function tissueTexture(random: () => number) {
  const [c, g] = canvas(256, 256);
  g.fillStyle = '#c8b27a';
  g.fillRect(0, 0, 256, 256);
  const pts = Array.from({ length: 90 }, () => [random() * 256, random() * 256]);
  g.strokeStyle = 'rgba(92,64,28,0.8)';
  g.lineWidth = 2;
  for (let y = 0; y < 256; y += 6) {
    for (let x = 0; x < 256; x += 6) {
      let d1 = 1e9, d2 = 1e9;
      for (const [px, py] of pts) {
        const d = Math.hypot(x - px, y - py);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
      }
      if (d2 - d1 < 3.5) g.strokeRect(x, y, 2, 2);
    }
  }
  return texture(c);
}

const tube = (points: Vector3[], radius: number, segments: number, closed = false) =>
  new TubeGeometry(new CatmullRomCurve3(points, closed), segments, radius, 10, closed);

/** Builds a Pediastrum colony: a flat disc of cells, each outer cell with two tapering horns. */
function pediastrum(outer: number, u: number, random: () => number) {
  const cellR = 7.5 * u;            // 15 µm cells
  const ring = 13.5 * u;            // distance of the ring cells from the centre
  const horn = 9 * u;
  const flat = 0.42;                // colonies lie flat on the slide
  const cells: BufferGeometry[] = [];
  const horns: BufferGeometry[] = [];
  const cell = (x: number, z: number, scale = 1) => {
    const g = new SphereGeometry(cellR * scale, 20, 12);
    g.scale(1, flat, 1);
    g.translate(x, cellR * flat, z);
    cells.push(g);
  };
  cell(0, 0, 0.95);
  for (let i = 0; i < outer; i++) {
    const a = (i / outer) * Math.PI * 2;
    const x = Math.cos(a) * ring, z = Math.sin(a) * ring;
    cell(x, z, 0.92 + random() * 0.12);
    // Two horns that diverge slightly, tapering to a point.
    for (const side of [-1, 1]) {
      const hn = new ConeGeometry(1.7 * u, horn, 8, 1, false).translate(0, horn / 2, 0);
      hn.rotateZ(-Math.PI / 2 + side * 0.28);       // point along +X
      hn.rotateY(-a);                               // rotate to the cell's outward direction
      hn.translate(x + Math.cos(a) * cellR * 0.75, cellR * flat * 0.9, z + Math.sin(a) * cellR * 0.75);
      horns.push(hn);
    }
  }
  return { cells: mergeGeometries(cells)!, horns: mergeGeometries(horns)! };
}

export function buildMicroscope({ world, settings: s, random, scatter, displaced }: MicroscopeContext) {
  const u = 1 / (s.micronsPerUnit ?? 10);       // scene units per µm
  const density = s.density;

  // --- Pediastrum colonies (≈ 60 µm across including the horns) ---
  const chloro = chloroplast(random);
  const cellMaterial = new MeshPhysicalMaterial({ map: chloro, color: '#d2dcae', roughness: 0.7, side: DoubleSide });
  const hornMaterial = new MeshStandardMaterial({ color: '#9c9a52', roughness: 0.6 });
  const rimMaterial = new MeshPhysicalMaterial({ color: '#8a6a2c', transparent: true, opacity: 0.22, roughness: 0.3, side: DoubleSide });
  const variants = [6, 7, 8].map((n) => pediastrum(n, u, random));
  const places: [number, number, number][] = [[-4.6, -3.2, 0], [5.2, 3.6, 0], [-6.2, 4.2, 0], [2.4, -6.4, 0], [6.4, -3.6, 0.8], [-1, 6.8, 0], [7, 7, 0.4], [-8, -1, 0.5]];
  places.slice(0, Math.max(2, Math.round(places.length * Math.min(1, density)))).forEach(([x, z, lift], i) => {
    const v = variants[i % variants.length];
    const colony = new Group();
    const cells = new Mesh(v.cells, cellMaterial);
    const rim = new Mesh(v.cells.clone().scale(1.05, 1.05, 1.05), rimMaterial);
    colony.add(cells, rim, new Mesh(v.horns, hornMaterial));
    colony.position.set(x + (random() - 0.5), lift, z + (random() - 0.5));
    colony.rotation.set((random() - 0.5) * 0.12, random() * Math.PI * 2, (random() - 0.5) * 0.12);
    colony.traverse((o) => { o.castShadow = false; });
    world.add(colony);
  });

  // --- Filamentous algae ---
  const filaments: [('spirogyra' | 'oedogonium' | 'oscillatoria'), number, number, number][] = [
    ['spirogyra', 10, 80, 3], ['spirogyra', 10, 75, 2], ['oedogonium', 5, 42, 4], ['oedogonium', 5, 38, 3], ['oscillatoria', 3, 20, 3],
  ];
  const textures = new Map<string, CanvasTexture>();
  const clear = 4;
  filaments.forEach(([kind, width, cellLen, count]) => {
    const tex = textures.get(kind) ?? filamentTexture(kind, random);
    textures.set(kind, tex);
    const n = Math.max(1, Math.round(count * Math.min(1, density) * 0.8));
    for (let k = 0; k < n; k++) {
      let a = random() * Math.PI * 2;
      const start = 16 + random() * 4;
      let x = Math.cos(a) * start, z = Math.sin(a) * start;
      a += Math.PI + (random() - 0.5) * 1.4;
      const y0 = (width * u) / 2 + (random() < 0.35 ? random() * 2.5 : 0);
      const pts: Vector3[] = [];
      for (let i = 0; i < 24; i++) {
        a += (random() - 0.5) * 0.7;
        x += Math.cos(a) * 3.5;
        z += Math.sin(a) * 3.5;
        const d = Math.hypot(x, z);
        if (d < clear) { x *= clear / d; z *= clear / d; }
        pts.push(new Vector3(x, y0 + Math.sin(i * 0.5 + k) * 0.15, z));
      }
      const radius = (width * u) / 2;
      const curve = new CatmullRomCurve3(pts);
      const length = curve.getLength();
      const material = tex.clone();
      material.needsUpdate = true;
      material.repeat.set(length / (cellLen * u), 1);
      const mesh = new Mesh(
        new TubeGeometry(curve, 160, radius, 12, false),
        new MeshStandardMaterial({ map: material, roughness: 0.5, metalness: 0 }),
      );
      mesh.castShadow = false;
      world.add(mesh);
    }
  });

  // --- Organic debris, sand and bacteria ---
  const blob = (seed: number) => displaced(new IcosahedronGeometry(1, 2), 0.7, seed);
  scatter(blob(3), '#6a4f2c', { count: 45, size: [0.12, 0.7], clear: 3, radius: 13, flatten: 0.25, hue: 0.07, shadow: false });
  scatter(blob(9), '#8d7747', { count: 40, size: [0.1, 0.45], clear: 2.5, radius: 13, flatten: 0.3, hue: 0.06, shadow: false });
  scatter(blob(5), '#b9b4a6', { count: 10, size: [0.2, 0.8], clear: 3.5, radius: 13, flatten: 0.5, hue: 0.03, shadow: false }, new MeshPhysicalMaterial({ color: '#e0ddd2', roughness: 0.2, transparent: true, opacity: 0.85 }));
  const fiber = tube([new Vector3(-0.5, 0, 0), new Vector3(-0.2, 0.01, 0.08), new Vector3(0.2, 0, -0.06), new Vector3(0.5, 0.01, 0.04)], 0.012, 18);
  scatter(fiber, '#8b7a58', { count: 40, size: [1.2, 6], clear: 3, radius: 13, flatten: 1, tilt: 0, shadow: false });
  scatter(new SphereGeometry(1, 6, 4), '#4d3a1e', { count: 500, size: [0.03, 0.07], clear: 1.2, radius: 13, flatten: 0.8, shadow: false });
  scatter(new SphereGeometry(1, 8, 6), '#6f8a3a', { count: 60, size: [0.08, 0.25], clear: 2.2, radius: 13, flatten: 0.9, shadow: false, hue: 0.1 });

  // --- Plant tissue fragments ---
  const tissueMap = tissueTexture(random);
  const tissueMaterial = new MeshStandardMaterial({ map: tissueMap, roughness: 0.8, transparent: true, opacity: 0.9, side: DoubleSide });
  const fragments = Math.round(4 * Math.min(1.5, density));
  for (let i = 0; i < fragments; i++) {
    const m = new Mesh(new PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2), tissueMaterial);
    const a = random() * Math.PI * 2, d = 6 + random() * 8;
    m.position.set(Math.cos(a) * d, 0.01, Math.sin(a) * d);
    m.rotation.y = random() * Math.PI * 2;
    m.scale.set(4 + random() * 6, 1, 3 + random() * 4);
    world.add(m);
  }
}
