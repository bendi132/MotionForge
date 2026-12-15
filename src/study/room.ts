/** The room itself: floor, thick walls with a window and a door, panelling, rug, curtains, bookcase and the pinned papers. */
import {
  BoxGeometry, BufferGeometry, CylinderGeometry, DoubleSide, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, Shape, SphereGeometry, Color, type Material,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { antSketch, battlePlan, europeMap, paint, plaster, rng, rug, tally, texture, wood } from './textures';

export const ROOM = { x0: -3.4, x1: 3.4, z0: -2.8, z1: 3.6, h: 3.2, thick: 0.3 };
export const WINDOW = { x: 1.75, y0: 0.95, w: 1.05, h: 1.85 };
export const DOOR = { z: 1.9, w: 1.05, h: 2.25 };

class Batch {
  private parts = new Map<Material, BufferGeometry[]>();
  add(material: Material, g: BufferGeometry) {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv1' as never);
    const list = this.parts.get(material) ?? [];
    list.push(n);
    this.parts.set(material, list);
  }
  box(material: Material, w: number, h: number, d: number, x: number, y: number, z: number) {
    this.add(material, new BoxGeometry(w, h, d).translate(x, y, z));
  }
  build(group: Group) {
    for (const [material, list] of this.parts) {
      const mesh = new Mesh(mergeGeometries(list)!, material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
  }
}

type Hole = { x: number; y: number; w: number; h: number };

/** A wall slab whose inside face is the plane z = 0, facing +z, centred on x = 0. */
function slab(width: number, height: number, holes: Hole[], thick: number) {
  const s = new Shape();
  s.moveTo(-width / 2, 0); s.lineTo(width / 2, 0); s.lineTo(width / 2, height); s.lineTo(-width / 2, height); s.closePath();
  for (const h of holes) {
    const p = new Shape();
    p.moveTo(h.x, h.y); p.lineTo(h.x, h.y + h.h); p.lineTo(h.x + h.w, h.y + h.h); p.lineTo(h.x + h.w, h.y); p.closePath();
    s.holes.push(p);
  }
  const g = new ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick);
  const uv = g.getAttribute('uv'), pos = g.getAttribute('position'), n = g.getAttribute('normal');
  for (let i = 0; i < uv.count; i++) {
    const front = Math.abs(n.getZ(i)) > 0.5;
    uv.setXY(i, (front ? pos.getX(i) : pos.getZ(i)) / 2.5, pos.getY(i) / 2.5);
  }
  return g;
}

function curtain(seed: number, w: number, h: number) {
  const g = new PlaneGeometry(w, h, 48, 4);
  const p = g.getAttribute('position');
  const r = rng(seed);
  const f = 14 + r() * 3;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin((p.getX(i) / w) * f) * 0.045 + (1 - (p.getY(i) / h + 0.5)) * 0.01);
  g.computeVertexNormals();
  return g;
}

export function buildRoom(seed: number) {
  const group = new Group();
  const { x0, x1, z0, z1, h, thick } = ROOM;
  const W = x1 - x0, D = z1 - z0;

  const plasterMap = texture(plaster('#728370', seed + 1), [1, 1]);
  const wallMat = new MeshStandardMaterial({ map: plasterMap, roughness: 0.93, bumpMap: plasterMap, bumpScale: 0.8 });
  const ceilMat = new MeshStandardMaterial({ map: texture(plaster('#c9c1aa', seed + 2), [3, 3]), roughness: 0.95 });
  const floorTex = texture(wood('#6b4426', '#2e1a0c', '#9a6b3c', seed + 3, 1024, 1024, 8), [W / 2.4, D / 2.4]);
  const floorMat = new MeshStandardMaterial({ map: floorTex, bumpMap: floorTex, bumpScale: 0.6, roughness: 0.4 });
  const trimTex = texture(wood('#3d2717', '#150a04', '#6a4528', seed + 4, 512, 512), [1, 1]);
  const trim = new MeshStandardMaterial({ map: trimTex, bumpMap: trimTex, bumpScale: 0.5, roughness: 0.5 });
  const cream = new MeshStandardMaterial({ map: texture(plaster('#b9b39b', seed + 6, 256, 256)), roughness: 0.7 });
  const brass = new MeshStandardMaterial({ color: '#b08a3c', roughness: 0.3, metalness: 0.85 });

  const floor = new Mesh(new PlaneGeometry(W, D), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, (z0 + z1) / 2); floor.receiveShadow = true;
  const ceil = new Mesh(new PlaneGeometry(W, D), ceilMat);
  ceil.rotation.x = Math.PI / 2; ceil.position.set(0, h, (z0 + z1) / 2); ceil.receiveShadow = true;
  group.add(floor, ceil);

  // Each wall lives in a local frame: x along the wall, y up, z into the room.
  const frames: { name: string; width: number; x: number; z: number; rot: number; holes: Hole[]; gaps: [number, number][] }[] = [
    { name: 'back', width: W, x: 0, z: z0, rot: 0, holes: [{ x: WINDOW.x - WINDOW.w / 2, y: WINDOW.y0, w: WINDOW.w, h: WINDOW.h }], gaps: [[WINDOW.x - 0.9, WINDOW.x + 0.9]] },
    { name: 'front', width: W, x: 0, z: z1, rot: Math.PI, holes: [], gaps: [] },
    { name: 'left', width: D, x: x0, z: (z0 + z1) / 2, rot: Math.PI / 2, holes: [], gaps: [] },
    { name: 'right', width: D, x: x1, z: (z0 + z1) / 2, rot: -Math.PI / 2, holes: [{ x: DOOR.z - (z0 + z1) / 2 - DOOR.w / 2, y: 0, w: DOOR.w, h: DOOR.h }], gaps: [[DOOR.z - (z0 + z1) / 2 - 0.95, DOOR.z - (z0 + z1) / 2 + 0.95]] },
  ];
  const wallGroups: Record<string, Group> = {};
  for (const f of frames) {
    const g = new Group();
    g.position.set(f.x, 0, f.z);
    g.rotation.y = f.rot;
    const slabMesh = new Mesh(slab(f.width, h, f.holes, thick), wallMat);
    slabMesh.castShadow = slabMesh.receiveShadow = true;
    g.add(slabMesh);
    const b = new Batch();
    const half = f.width / 2;
    // Skirting, chair rail and a two-step cornice run the whole wall.
    b.box(trim, f.width, 0.16, 0.035, 0, 0.08, 0.0175);
    b.box(trim, f.width, 0.075, 0.06, 0, 0.98, 0.03);
    b.box(trim, f.width, 0.05, 0.03, 0, 0.93, 0.015);
    b.box(cream, f.width, 0.14, 0.07, 0, h - 0.07, 0.035);
    b.box(cream, f.width, 0.07, 0.13, 0, h - 0.16, 0.065);
    const blocked = (x0_: number, x1_: number) => f.gaps.some(([a, c]) => x1_ > a && x0_ < c);
    const n = Math.max(2, Math.round(f.width / 1.3)), pitch = f.width / n;
    for (let i = 0; i < n; i++) {
      const cx = -half + pitch * (i + 0.5), pw = pitch - 0.26;
      if (blocked(cx - pw / 2, cx + pw / 2)) continue;
      // Raised panel frames: a low one under the rail and a tall one above it.
      for (const [y0, y1, mat] of [[0.28, 0.84, trim], [1.28, 2.82, cream]] as const) {
        const ph = y1 - y0, t = 0.045;
        b.box(mat, pw, t, 0.022, cx, y0 + t / 2, 0.011);
        b.box(mat, pw, t, 0.022, cx, y1 - t / 2, 0.011);
        b.box(mat, t, ph, 0.022, cx - pw / 2 + t / 2, (y0 + y1) / 2, 0.011);
        b.box(mat, t, ph, 0.022, cx + pw / 2 - t / 2, (y0 + y1) / 2, 0.011);
      }
    }
    b.build(g);
    group.add(g);
    wallGroups[f.name] = g;
  }

  // Window: casing, mullions, faint glass and heavy curtains.
  {
    const g = wallGroups.back, b = new Batch(), { x, y0, w, h: wh } = WINDOW;
    const t = 0.09;
    b.box(trim, w + 2 * t, t, 0.1, x, y0 - t / 2, 0.05);
    b.box(trim, w + 2 * t, t, 0.1, x, y0 + wh + t / 2, 0.05);
    b.box(trim, t, wh, 0.1, x - w / 2 - t / 2, y0 + wh / 2, 0.05);
    b.box(trim, t, wh, 0.1, x + w / 2 + t / 2, y0 + wh / 2, 0.05);
    b.box(trim, 0.7 * w + 0.3, 0.07, 0.16, x, y0 - 0.03, 0.08);
    b.box(trim, 0.04, wh, 0.04, x, y0 + wh / 2, -0.15);
    for (const k of [0.33, 0.66]) b.box(trim, w, 0.035, 0.04, x, y0 + wh * k, -0.15);
    b.build(g);
    const glass = new Mesh(new PlaneGeometry(w, wh), new MeshBasicMaterial({ color: '#9fb4d6', transparent: true, opacity: 0.07, depthWrite: false }));
    glass.position.set(x, y0 + wh / 2, -0.16);
    g.add(glass);
    const cloth = new MeshStandardMaterial({ color: '#5b1b1d', roughness: 0.95, side: DoubleSide });
    for (const side of [-1, 1]) {
      const c = new Mesh(curtain(seed + side + 9, 0.62, 2.75), cloth);
      c.position.set(x + side * (w / 2 + 0.34), 1.82, 0.16);
      c.castShadow = c.receiveShadow = true;
      g.add(c);
    }
    const rod = new Mesh(new CylinderGeometry(0.018, 0.018, w + 1.6, 12), brass);
    rod.rotation.z = Math.PI / 2; rod.position.set(x, 3.0, 0.2);
    g.add(rod);
    for (const s of [-1, 1]) { const k = new Mesh(new SphereGeometry(0.04, 14, 10), brass); k.position.set(x + s * (w / 2 + 0.8), 3.0, 0.2); g.add(k); }
  }

  // Door in the right wall.
  {
    const g = wallGroups.right, b = new Batch(), lz = DOOR.z - (z0 + z1) / 2, t = 0.1;
    b.box(trim, DOOR.w + 2 * t, t, 0.1, lz, DOOR.h + t / 2, 0.05);
    b.box(trim, t, DOOR.h, 0.1, lz - DOOR.w / 2 - t / 2, DOOR.h / 2, 0.05);
    b.box(trim, t, DOOR.h, 0.1, lz + DOOR.w / 2 + t / 2, DOOR.h / 2, 0.05);
    b.box(trim, DOOR.w, DOOR.h, 0.05, lz, DOOR.h / 2, -0.1);
    for (const [py, ph] of [[0.55, 0.7], [1.5, 0.75], [1.95, 0.4]] as const) for (const s of [-1, 1]) b.box(cream, 0.36, ph, 0.02, lz + s * 0.24, py + (py < 1 ? 0 : 0.05), -0.07);
    b.build(g);
    const knob = new Mesh(new SphereGeometry(0.035, 16, 12), brass);
    knob.position.set(lz - DOOR.w / 2 + 0.1, 1.05, -0.03);
    g.add(knob);
  }

  // Rug.
  const rugTex = texture(rug(seed + 7), undefined);
  const carpet = new Mesh(new PlaneGeometry(2.7, 3.7), new MeshStandardMaterial({ map: rugTex, bumpMap: rugTex, bumpScale: 0.4, roughness: 1 }));
  carpet.rotation.x = -Math.PI / 2; carpet.position.set(0.05, 0.006, 0.4); carpet.receiveShadow = true;
  group.add(carpet);

  // Bookcase along the right wall.
  {
    const g = wallGroups.right, b = new Batch(), lz = -1.45 - (z0 + z1) / 2;
    const cw = 1.5, ch = 2.5, cd = 0.34;
    b.box(trim, 0.05, ch, cd, lz - cw / 2, ch / 2, cd / 2);
    b.box(trim, 0.05, ch, cd, lz + cw / 2, ch / 2, cd / 2);
    b.box(trim, cw, 0.06, cd, lz, ch, cd / 2);
    b.box(trim, cw, 0.14, cd, lz, 0.07, cd / 2);
    b.box(trim, cw, ch, 0.015, lz, ch / 2, 0.008);
    const levels = [0.14, 0.62, 1.1, 1.58, 2.06];
    levels.forEach((y) => b.box(trim, cw, 0.035, cd - 0.02, lz, y, cd / 2));
    b.build(g);
    const r = rng(seed + 11);
    const colours = ['#5a2018', '#2c3a2a', '#40301c', '#6b5230', '#1f2c46', '#7a3a24', '#3a2a22', '#8b7448'];
    const books = new Batch();
    const mats = colours.map((c) => new MeshStandardMaterial({ color: c, roughness: 0.7 }));
    for (const y of levels.slice(0, 4)) {
      let x = lz - cw / 2 + 0.05;
      while (x < lz + cw / 2 - 0.1) {
        const bw = 0.025 + r() * 0.035, bh = 0.24 + r() * 0.16, tilt = r() < 0.06;
        if (tilt) { x += 0.12; continue; }
        books.box(mats[Math.floor(r() * mats.length)], bw, bh, 0.22 + r() * 0.06, x + bw / 2, y + 0.0175 + bh / 2, 0.19);
        x += bw + 0.002;
        if (r() < 0.04) x += 0.12;
      }
    }
    books.build(g);
  }

  // Pinned papers.
  const pinsBy: Record<string, Batch> = { left: new Batch(), back: new Batch() };
  const pinMat = new MeshStandardMaterial({ color: '#8c1c14', roughness: 0.35, metalness: 0.2 });
  const sheet = (wallName: string, canvas: HTMLCanvasElement, x: number, y: number, w: number, rot: number) => {
    const g = wallGroups[wallName];
    const tex = texture(canvas);
    const hh = (w * canvas.height) / canvas.width;
    const m = new Mesh(new PlaneGeometry(w, hh), new MeshStandardMaterial({ map: tex, bumpMap: tex, bumpScale: 0.25, roughness: 0.92, side: DoubleSide }));
    m.position.set(x, y, 0.014);
    m.rotation.z = rot;
    m.castShadow = true; m.receiveShadow = true;
    g.add(m);
    for (const [sx, sy] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
      const px = x + Math.cos(rot) * sx * (w / 2 - 0.03) - Math.sin(rot) * sy * (hh / 2 - 0.03);
      const py = y + Math.sin(rot) * sx * (w / 2 - 0.03) + Math.cos(rot) * sy * (hh / 2 - 0.03);
      const pin = new SphereGeometry(0.011, 10, 8); pin.translate(px, py, 0.026);
      pinsBy[wallName].add(pinMat, pin);
    }
  };
  // The left wall is where he looks when he glances up; local x runs along -z there.
  sheet('left', europeMap(seed + 21), 0.6, 1.95, 1.75, 0.0);
  sheet('left', battlePlan(seed + 22), -1.15, 1.78, 0.68, 0.045);
  sheet('left', antSketch(seed + 23), 1.85, 1.72, 0.6, -0.05);
  sheet('left', tally(seed + 24), 2.6, 1.7, 0.42, 0.07);
  sheet('back', battlePlan(seed + 25), -0.95, 1.95, 0.95, -0.025);
  sheet('back', tally(seed + 26), 0.25, 1.75, 0.45, 0.04);
  sheet('back', antSketch(seed + 27), -2.3, 1.85, 0.62, 0.03);
  for (const n of ['left', 'back']) pinsBy[n].build(wallGroups[n]);
  return { group, trim, brass, cream };
}
