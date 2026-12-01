import { BackSide, BufferGeometry, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, SphereGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type DiatomKind = 'pennate' | 'centric';

/** Everything that describes a procedural diatom frustule. Lengths are relative to a cell length of 1. */
export interface DiatomParams {
  name: string;
  kind: DiatomKind;
  /** Pennate: width / length. */
  width: number;
  /** Side shape: about 2 is elliptic, higher is linear (parallel sides). */
  sideShape: number;
  /** 0.5 gives rounded ends, about 1 gives pointed (lanceolate) ends. */
  tipSharpness: number;
  /** Constriction in front of the ends (rostrate / capitate). */
  apexNeck: number;
  /** Swollen head at the ends (capitate). */
  apexHead: number;
  /** Thickness relative to half the width (pennate) or radius (centric). */
  thickness: number;
  /** Box-likeness of the cross-section: 2 is round, 8 is nearly rectangular. */
  roundness: number;
  /** Height of the girdle band. */
  girdle: number;
  /** Banana-like curvature (dorsiventral, as in Cymbella). */
  bend: number;
  /** S-shaped curvature (as in Gyrosigma). */
  sigmoid: number;
  /** Pennate: striae along the whole valve. */
  striae: number;
  striaDepth: number;
  /** Groove width as a fraction of the stria spacing. */
  striaDuty: number;
  /** Positive: striae fan out (radiate); negative: they lean toward the centre (convergent). */
  radiate: number;
  poreStyle: 'lines' | 'pores';
  /** Pores per stria between the axial area and the margin. */
  poreRows: number;
  axialWidth: number;
  centralArea: number;
  raphe: 'none' | 'both' | 'top';
  rapheWidth: number;
  rapheDepth: number;
  rapheShift: number;
  nodule: number;
  polarNodule: number;
  /** Nitzschia: dots (fibulae) along the keel next to the raphe, counted over the whole length. 0 is none. */
  fibulae: number;
  /** Brown-golden chloroplasts (fucoxanthin) seen through the glassy frustule. 0 is none. */
  chloroplast: number;
  /** 0 golden yellow, 1 deep brown. */
  chloroTone: number;
  /** Centric: radial ribs or pores around the disc. */
  ribs: number;
  /** Centric: concentric pore rows. */
  rows: number;
  /** Centric: smooth central area (fraction of the radius). */
  annulus: number;
  dome: number;
}

export const defaultDiatom = (): DiatomParams => ({
  name: 'Navicula', kind: 'pennate', width: 0.26, sideShape: 2.4, tipSharpness: 0.75, apexNeck: 0.15, apexHead: 0,
  thickness: 0.55, roundness: 4, girdle: 0.25, bend: 0, sigmoid: 0,
  striae: 44, striaDepth: 0.7, striaDuty: 0.45, radiate: 0.35, poreStyle: 'lines', poreRows: 8,
  axialWidth: 0.06, centralArea: 0.12,
  raphe: 'both', rapheWidth: 0.03, rapheDepth: 0.9, rapheShift: 0, nodule: 0.8, polarNodule: 0.6, fibulae: 0, chloroplast: 0, chloroTone: 0.5,
  ribs: 80, rows: 12, annulus: 0.1, dome: 0.1,
});

const make = (patch: Partial<DiatomParams>): DiatomParams => ({ ...defaultDiatom(), ...patch });

export const DIATOM_PRESETS: Record<string, { label: string; params: DiatomParams }> = {
  navicula: { label: 'Navicula (boat-shaped, raphe)', params: make({}) },
  pinnularia: {
    label: 'Pinnularia (linear, coarse striae)',
    params: make({ name: 'Pinnularia', width: 0.2, sideShape: 8, tipSharpness: 0.5, apexNeck: 0, striae: 26, radiate: 0.15, axialWidth: 0.1, centralArea: 0.3, nodule: 1, polarNodule: 0.8, thickness: 0.6 }),
  },
  gyrosigma: {
    label: 'Gyrosigma (S-shaped)',
    params: make({ name: 'Gyrosigma', width: 0.085, sideShape: 2.1, tipSharpness: 1, apexNeck: 0, sigmoid: 1, striae: 70, striaDepth: 0.45, radiate: 0, axialWidth: 0.04, centralArea: 0.05, rapheWidth: 0.02, nodule: 0.5, polarNodule: 0.4, thickness: 0.45 }),
  },
  nitzschia: {
    label: 'Nitzschia palea (keel with fibulae)',
    params: make({ name: 'Nitzschia palea', width: 0.12, sideShape: 2.3, tipSharpness: 0.7, apexNeck: 0.32, apexHead: 0.1, striae: 72, striaDepth: 0.35, striaDuty: 0.4, radiate: 0, axialWidth: 0.03, centralArea: 0.02, raphe: 'both', rapheShift: 0.9, rapheWidth: 0.014, rapheDepth: 0.8, nodule: 0.2, polarNodule: 0.3, fibulae: 40, thickness: 0.5 }),
  },
  fragilaria: {
    label: 'Fragilaria (no raphe)',
    params: make({ name: 'Fragilaria', width: 0.12, sideShape: 9, tipSharpness: 0.5, apexNeck: 0.1, striae: 55, radiate: 0, raphe: 'none', axialWidth: 0.12, centralArea: 0, thickness: 0.6 }),
  },
  cymbella: {
    label: 'Cymbella (curved)',
    params: make({ name: 'Cymbella', width: 0.3, sideShape: 2.2, tipSharpness: 0.8, apexNeck: 0.2, bend: 0.22, striae: 36, radiate: 0.4, rapheShift: -0.25, axialWidth: 0.05, centralArea: 0.1 }),
  },
  porous: {
    label: 'Navicula with pores',
    params: make({ name: 'Navicula (pores)', poreStyle: 'pores', poreRows: 9, striae: 40, striaDuty: 0.5, striaDepth: 0.8 }),
  },
  coscinodiscus: {
    label: 'Coscinodiscus (centric, pores)',
    params: make({ name: 'Coscinodiscus', kind: 'centric', thickness: 0.4, roundness: 5, girdle: 0.3, poreStyle: 'pores', ribs: 90, rows: 14, annulus: 0.08, striaDuty: 0.55, striaDepth: 0.8, dome: 0.12 }),
  },
  cyclotella: {
    label: 'Cyclotella (centric, marginal striae)',
    params: make({ name: 'Cyclotella', kind: 'centric', thickness: 0.3, roundness: 5, girdle: 0.35, poreStyle: 'lines', ribs: 70, rows: 8, annulus: 0.55, striaDuty: 0.4, striaDepth: 0.9, dome: 0 }),
  },
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** 1 at integer phases, 0 between; `duty` widens the band. */
const groove = (phase: number, duty: number) => {
  const c = 0.5 + 0.5 * Math.cos(2 * Math.PI * phase);
  const threshold = 1 - clamp(duty, 0.1, 0.95);
  return smooth(threshold, Math.min(1, threshold + 0.3), c);
};

interface Grid {
  ni: number;
  nj: number;
  wrapI: boolean;
  wrapJ: boolean;
  /** Rows or columns that shrink to a single point. */
  collapse: { i0?: boolean; i1?: boolean; j0?: boolean; j1?: boolean };
  point(i: number, j: number): [number, number, number];
  /** Inward displacement in [-1, 1]; negative raises the surface. */
  depth(i: number, j: number): number;
  scale: number;
}

/** Builds a closed, welded mesh from a parametric grid, then carves the surface pattern along the normals. */
function assemble(g: Grid): BufferGeometry {
  const { ni, nj, collapse: c } = g;
  const ids = new Int32Array(ni * nj);
  const pos: number[] = [];
  const ij: number[] = [];
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      let id = -1;
      if (c.i0 && i === 0 && j > 0) id = ids[0];
      else if (c.i1 && i === ni - 1 && j > 0) id = ids[(ni - 1) * nj];
      else if (c.j0 && j === 0 && i > 0) id = ids[0];
      else if (c.j1 && j === nj - 1 && i > 0) id = ids[nj - 1];
      if (id < 0) {
        id = pos.length / 3;
        pos.push(...g.point(i, j));
        ij.push(i, j);
      }
      ids[i * nj + j] = id;
    }
  }
  const index: number[] = [];
  const tri = (a: number, b: number, d: number) => {
    if (a !== b && b !== d && a !== d) index.push(a, b, d);
  };
  for (let i = 0; i < (g.wrapI ? ni : ni - 1); i++) {
    for (let j = 0; j < (g.wrapJ ? nj : nj - 1); j++) {
      const i2 = (i + 1) % ni, j2 = (j + 1) % nj;
      const a = ids[i * nj + j], b = ids[i2 * nj + j], d = ids[i * nj + j2], e = ids[i2 * nj + j2];
      tri(a, b, d);
      tri(b, e, d);
    }
  }
  // Make the winding point outwards regardless of how the grid was laid out.
  let volume = 0;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, d = index[t + 2] * 3;
    volume += pos[a] * (pos[b + 1] * pos[d + 2] - pos[b + 2] * pos[d + 1])
      - pos[a + 1] * (pos[b] * pos[d + 2] - pos[b + 2] * pos[d])
      + pos[a + 2] * (pos[b] * pos[d + 1] - pos[b + 1] * pos[d]);
  }
  if (volume < 0) for (let t = 0; t < index.length; t += 3) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const n = geometry.getAttribute('normal');
  const p = geometry.getAttribute('position');
  for (let v = 0; v < p.count; v++) {
    const d = g.depth(ij[v * 2], ij[v * 2 + 1]) * g.scale;
    if (d !== 0) p.setXYZ(v, p.getX(v) - n.getX(v) * d, p.getY(v) - n.getY(v) * d, p.getZ(v) - n.getZ(v) * d);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const gauss = (v: number, centre: number, width: number) => Math.exp(-(((v - centre) / width) ** 2));

/** Cross-section loop: top valve face, girdle wall, bottom valve face, girdle wall. */
function crossSection(m: number, k: number) {
  const n = 2 * (m + 1) + 2 * k;
  const t = new Float64Array(n), side = new Int8Array(n), wall = new Float64Array(n), isWall = new Uint8Array(n);
  let j = 0;
  for (let q = 0; q <= m; q++, j++) { t[j] = Math.sin(-Math.PI / 2 + (Math.PI * q) / m); side[j] = 1; }
  for (let q = 1; q <= k; q++, j++) { t[j] = 1; isWall[j] = 1; wall[j] = 1 - (2 * q) / (k + 1); }
  for (let q = 0; q <= m; q++, j++) { t[j] = Math.sin(Math.PI / 2 - (Math.PI * q) / m); side[j] = -1; }
  for (let q = 1; q <= k; q++, j++) { t[j] = -1; isWall[j] = 1; wall[j] = -1 + (2 * q) / (k + 1); }
  return { n, t, side, wall, isWall };
}

function pennate(p: DiatomParams): BufferGeometry {
  const hw = p.width / 2;
  const T0 = Math.max(0.05, p.thickness) * hw;
  const G0 = Math.max(0.02, p.girdle) * T0;
  const exponent = clamp(p.roundness, 2, 10);
  // Enough samples across the face to resolve the raphe slit and the pore rows.
  const m = clamp(Math.round(Math.max(110, p.poreRows * 12)), 110, 150);
  const section = crossSection(m, 3);
  let ni = clamp(Math.round(p.striae * 8), 240, 900);
  while (ni * section.n > 320000 && ni > 120) ni -= 20;

  const xs = new Float64Array(ni), wn = new Float64Array(ni), shift = new Float64Array(ni);
  for (let i = 0; i < ni; i++) {
    const x = (i / (ni - 1)) * 2 - 1, ax = Math.abs(x);
    const base = Math.pow(Math.max(0, 1 - Math.pow(ax, clamp(p.sideShape, 1.2, 12))), clamp(p.tipSharpness, 0.4, 1.4));
    xs[i] = x;
    wn[i] = base * Math.max(0.15, 1 - p.apexNeck * gauss(ax, 0.78, 0.09) + p.apexHead * gauss(ax, 0.93, 0.05));
    shift[i] = p.bend * (x * x - 1 / 3) + p.sigmoid * 0.06 * Math.sin(Math.PI * x);
  }
  const hasRaphe = (side: number) => p.raphe === 'both' || (p.raphe === 'top' && side > 0);

  return assemble({
    ni, nj: section.n, wrapI: false, wrapJ: true, collapse: { i0: true, i1: true }, scale: 0.07 * hw,
    point(i, j) {
      const s = Math.sqrt(wn[i]);
      const t = section.t[j];
      const y = section.isWall[j]
        ? section.wall[j] * G0 * s
        : section.side[j] * (G0 * s + T0 * s * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), exponent)), 1 / exponent));
      return [xs[i] * 0.5, y, t * wn[i] * hw + shift[i]];
    },
    depth(i, j) {
      if (section.isWall[j]) return 0;
      const x = xs[i], ax = Math.abs(x), t = section.t[j], side = section.side[j];
      const dt = t - p.rapheShift, adt = Math.abs(dt);
      const axial = p.axialWidth + p.centralArea * Math.exp(-((x / 0.16) ** 2));
      const edge = 1 - smooth(0.965, 0.995, Math.abs(t));
      let d = 0;
      const mask = smooth(axial, axial + 0.06, adt) * (1 - smooth(0.9, 0.96, ax)) * edge;
      if (mask > 0 && p.striaDepth > 0) {
        // Striae are straight lines in the surface; radiate/convergent tilts them away from the axis.
        const x0 = x / Math.max(0.25, 1 + p.radiate * Math.abs(t));
        let s = groove((x0 * p.striae) / 2, p.striaDuty);
        if (p.poreStyle === 'pores') s *= groove(((adt - axial) / Math.max(0.05, 1 - axial)) * p.poreRows + 0.5, p.striaDuty);
        d += s * mask * p.striaDepth;
      }
      if (p.fibulae && p.raphe !== 'none' && hasRaphe(side)) {
        // A row of bright dots just inside the keel; the two central ones are set wider apart.
        const sign = p.rapheShift >= 0 ? 1 : -1;
        const tf = (p.rapheShift - sign * 0.11) - t;
        const dots = groove((x * p.fibulae) / 2 + 0.5, 0.3) * Math.exp(-((tf / 0.05) ** 2)) * (1 - Math.exp(-((x / 0.04) ** 2))) * (1 - smooth(0.88, 0.93, ax));
        d += dots * 1.1;
      }
      if (p.raphe !== 'none' && hasRaphe(side)) {
        d += Math.exp(-((adt / Math.max(0.01, p.rapheWidth)) ** 2)) * smooth(0.07, 0.11, ax) * (1 - smooth(0.87, 0.91, ax)) * edge * p.rapheDepth * 1.6;
        d -= p.nodule * 0.9 * Math.exp(-((x / 0.075) ** 2 + (dt / 0.3) ** 2));
        d -= p.polarNodule * 0.9 * Math.exp(-(((ax - 0.935) / 0.035) ** 2 + (dt / 0.25) ** 2));
      }
      return d;
    },
  });
}

function centric(p: DiatomParams): BufferGeometry {
  const R = 0.5;
  const T0 = Math.max(0.05, p.thickness) * R;
  const G0 = Math.max(0.02, p.girdle) * T0;
  const exponent = clamp(p.roundness, 2, 10);
  const M = clamp(Math.round(p.rows * 12), 60, 200);
  const k = 3;
  const nj = 2 * (M + 1) + k;
  const ni = clamp(Math.round(p.ribs * 8), 240, 720);
  const rho = new Float64Array(nj), side = new Int8Array(nj), wall = new Float64Array(nj), isWall = new Uint8Array(nj);
  let j = 0;
  for (let q = 0; q <= M; q++, j++) { rho[j] = Math.sin((Math.PI / 2) * (q / M)); side[j] = 1; }
  for (let q = 1; q <= k; q++, j++) { rho[j] = 1; isWall[j] = 1; wall[j] = 1 - (2 * q) / (k + 1); }
  for (let q = 0; q <= M; q++, j++) { rho[j] = Math.sin((Math.PI / 2) * (1 - q / M)); side[j] = -1; }

  return assemble({
    ni, nj, wrapI: true, wrapJ: false, collapse: { j0: true, j1: true }, scale: 0.024 * R * 2,
    point(i, jj) {
      const a = (i / ni) * Math.PI * 2, r = rho[jj];
      const y = isWall[jj]
        ? wall[jj] * G0
        : side[jj] * (G0 + T0 * Math.pow(Math.max(0, 1 - Math.pow(r, exponent)), 1 / exponent) + p.dome * T0 * (1 - r * r));
      return [r * R * Math.cos(a), y, r * R * Math.sin(a)];
    },
    depth(i, jj) {
      if (isWall[jj] || p.striaDepth <= 0) return 0;
      const r = rho[jj];
      const mask = smooth(p.annulus, p.annulus + 0.05, r) * (1 - smooth(0.93, 0.985, r));
      if (mask <= 0) return 0;
      let phase = (i / ni) * p.ribs;
      if (p.poreStyle === 'pores') {
        // Alternate rows are shifted by half a pore, which packs the pores hexagonally.
        const rowPos = ((r - p.annulus) / Math.max(0.05, 0.95 - p.annulus)) * p.rows;
        phase += 0.5 * Math.floor(rowPos);
        return groove(phase, p.striaDuty) * groove(rowPos + 0.5, p.striaDuty) * mask * p.striaDepth;
      }
      return groove(phase, p.striaDuty) * mask * p.striaDepth;
    },
  });
}

const widthAt = (p: DiatomParams, x: number) => {
  const ax = Math.abs(x);
  const base = Math.pow(Math.max(0, 1 - Math.pow(ax, clamp(p.sideShape, 1.2, 12))), clamp(p.tipSharpness, 0.4, 1.4));
  return base * Math.max(0.15, 1 - p.apexNeck * gauss(ax, 0.78, 0.09) + p.apexHead * gauss(ax, 0.93, 0.05));
};

/** Two lobed plate chloroplasts lying along the girdle, as in Navicula. */
function chloroPennate(p: DiatomParams): BufferGeometry {
  const hw = p.width / 2;
  const T0 = Math.max(0.05, p.thickness) * hw;
  const G0 = Math.max(0.02, p.girdle) * T0;
  const ni = 140, nj = 28;
  const parts = [-1, 1].map((side) => assemble({
    ni, nj, wrapI: false, wrapJ: true, collapse: { i0: true, i1: true }, scale: 0, depth: () => 0,
    point(i, j) {
      const u = (i / (ni - 1)) * 2 - 1, x = u * 0.84;
      const wn = widthAt(p, x), s = Math.sqrt(wn);
      const shift = p.bend * (x * x - 1 / 3) + p.sigmoid * 0.06 * Math.sin(Math.PI * x);
      const taper = Math.sqrt(Math.max(0, 1 - u * u));
      const lobe = 1 + 0.2 * Math.sin(u * 15 + side * 1.4) + 0.08 * Math.sin(u * 37 + side);
      const a = (j / nj) * Math.PI * 2;
      const rz = 0.3 * wn * hw * lobe * taper, ry = 0.5 * (G0 + T0) * s * taper;
      const gap = side * (p.raphe !== 'none' ? 0.5 : 0.45) * wn * hw;
      return [x * 0.5, ry * Math.sin(a), gap + shift + rz * Math.cos(a)];
    },
  }));
  return mergeGeometries(parts, false)!;
}

/** A ring of small disc chloroplasts, as in centric diatoms. */
function chloroCentric(p: DiatomParams): BufferGeometry {
  const R = 0.5, T0 = Math.max(0.05, p.thickness) * R;
  const parts: BufferGeometry[] = [];
  const n = 22;
  for (let k = 0; k < n; k++) {
    const g = new SphereGeometry(1, 14, 9);
    g.deleteAttribute('uv');
    const r = R * (0.58 + 0.2 * (((k * 7) % 5) / 4)), a = (k / n) * Math.PI * 2 + 0.2 * Math.sin(k * 2.3);
    const rad = R * (0.11 + 0.03 * Math.sin(k * 1.7));
    g.scale(rad, 0.3 * T0, rad * 0.8);
    g.rotateY(-a);
    g.translate(r * Math.cos(a), 0.15 * T0 * Math.sin(k * 1.3), r * Math.sin(a));
    parts.push(g);
  }
  return mergeGeometries(parts, false)!;
}

/** Colours the chloroplasts: golden to brown, mottled, a little darker where the plate is thin. */
function tint(g: BufferGeometry, tone: number): BufferGeometry {
  const gold = new Color('#7a4c08'), brown = new Color('#2a1403');
  const base = gold.clone().lerp(brown, clamp(tone, 0, 1));
  const pos = g.getAttribute('position');
  const colors: number[] = [];
  for (let v = 0; v < pos.count; v++) {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    const m = 0.5 + 0.5 * Math.sin(70 * x + 23 * z) * Math.sin(51 * z - 17 * y) + 0.25 * Math.sin(130 * x - 90 * z);
    const f = 0.55 + 0.4 * clamp(m, 0, 1);
    colors.push(base.r * f, base.g * f, base.b * f);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}

/** A glassy, slightly golden frustule, optionally with chloroplasts inside. */
export function buildDiatom(p: DiatomParams): Group {
  const chloro = clamp(p.chloroplast ?? 0, 0, 1);
  const mesh = new Mesh(
    p.kind === 'centric' ? centric(p) : pennate(p),
    new MeshStandardMaterial({
      name: 'Frustule', color: chloro > 0 ? '#9c9170' : '#cdbf93', roughness: 0.35, metalness: 0.05,
      transparent: chloro > 0, opacity: chloro > 0 ? 0.35 : 1, depthWrite: chloro <= 0,
    }),
  );
  mesh.name = p.name || 'Diatom';
  mesh.renderOrder = 1;
  const group = new Group();
  group.name = mesh.name;
  if (chloro > 0) {
    const inner = new Mesh(
      tint(p.kind === 'centric' ? chloroCentric(p) : chloroPennate(p), p.chloroTone ?? 0.5),
      new MeshStandardMaterial({ name: 'Chloroplast', color: '#ffffff', vertexColors: true, roughness: 0.55, metalness: 0 }),
    );
    inner.name = 'Chloroplast';
    group.add(inner);
  }
  group.add(mesh);
  // A thin dark rim (inverted hull) so the outline of the shell reads clearly against the background.
  const rim = new Mesh(mesh.geometry, new MeshBasicMaterial({ color: '#4d452d', side: BackSide, transparent: true, opacity: 0.55 }));
  rim.name = 'Outline';
  rim.scale.setScalar(1.012);
  group.add(rim);
  return group;
}
