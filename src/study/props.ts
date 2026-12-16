/** Furniture and desk props: the old desk, the chair, the sheet being written on, the quill, ink and clutter. */
import {
  BoxGeometry, BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  IcosahedronGeometry, Mesh, MeshStandardMaterial, PlaneGeometry, Shape, ShapeGeometry, SphereGeometry, TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { featherTexture, paperBase, parchment, rng, texture, wood } from './textures';

export const DESK = { x: 0, z: 0.25, w: 1.7, d: 0.8, top: 0.76 };
export const PAPER = { x: -0.14, z: 0.2, w: 0.21, h: 0.297, rot: 0.13, canvasW: 1024, canvasH: 1448 };
export const INKWELL = { x: -0.5, z: 0.36 };
export const CANDLE = { x: 0.6, z: 0.4 };

const merge = (list: BufferGeometry[]) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv1' as never); return n; }))!;

function mesh(g: BufferGeometry, m: MeshStandardMaterial, cast = true) {
  const o = new Mesh(g, m);
  o.castShadow = cast; o.receiveShadow = true;
  return o;
}

export function buildProps(seed: number) {
  const group = new Group();
  const r = rng(seed + 50);
  const deskWoodTex = texture(wood('#4a2c18', '#1a0d05', '#7a4a28', seed + 31, 1024, 512), [1, 1]);
  const walnut = new MeshStandardMaterial({ map: deskWoodTex, bumpMap: deskWoodTex, bumpScale: 0.6, roughness: 0.38 });
  const walnutLegs = new MeshStandardMaterial({ map: texture(wood('#3f2514', '#150a04', '#6a4326', seed + 32, 256, 512), [1, 1]), roughness: 0.45 });
  const leather = new MeshStandardMaterial({ color: '#27402f', roughness: 0.6 });
  const brass = new MeshStandardMaterial({ color: '#b6903f', roughness: 0.28, metalness: 0.9 });
  const velvet = new MeshStandardMaterial({ color: '#6c1d22', roughness: 0.95 });

  // Desk: top, bevelled edge, leather inlay, tapered legs, apron with drawers.
  const { x, z, w, d, top } = DESK;
  const desk = new Group();
  desk.add(
    mesh(new BoxGeometry(w, 0.045, d).translate(x, top - 0.0225, z), walnut),
    mesh(new BoxGeometry(w - 0.04, 0.02, d - 0.04).translate(x, top - 0.055, z), walnut),
    mesh(new BoxGeometry(w - 0.3, 0.002, d - 0.2).translate(x, top, z), leather, false),
  );
  const legs: BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = x + sx * (w / 2 - 0.07), lz = z + sz * (d / 2 - 0.07);
    legs.push(new CylinderGeometry(0.036, 0.022, top - 0.07, 14).translate(lx, (top - 0.07) / 2, lz));
    legs.push(new SphereGeometry(0.04, 14, 10).scale(1, 0.55, 1).translate(lx, top - 0.18, lz));
    legs.push(new CylinderGeometry(0.03, 0.03, 0.012, 14).translate(lx, 0.006, lz));
  }
  desk.add(mesh(merge(legs), walnutLegs));
  const apron: BufferGeometry[] = [
    new BoxGeometry(w - 0.14, 0.11, 0.02).translate(x, top - 0.12, z - d / 2 + 0.3),
    new BoxGeometry(w - 0.14, 0.11, 0.02).translate(x, top - 0.12, z + d / 2 - 0.07),
    new BoxGeometry(0.02, 0.11, d - 0.14).translate(x - w / 2 + 0.07, top - 0.12, z),
    new BoxGeometry(0.02, 0.11, d - 0.14).translate(x + w / 2 - 0.07, top - 0.12, z),
  ];
  desk.add(mesh(merge(apron), walnut));
  const pulls: BufferGeometry[] = [];
  for (const dx of [-0.45, 0, 0.45]) {
    pulls.push(new BoxGeometry(0.2, 0.07, 0.006).translate(x + dx, top - 0.12, z - d / 2 + 0.288));
    pulls.push(new SphereGeometry(0.014, 12, 8).translate(x + dx, top - 0.12, z - d / 2 + 0.28));
  }
  desk.add(mesh(merge(pulls), brass));
  group.add(desk);

  // Chair with an upholstered seat and back.
  const chair = new Group();
  const cz = -0.39;
  const parts: BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    parts.push(new CylinderGeometry(0.03, 0.018, 0.46, 12).translate(sx * 0.24, 0.23, cz + 0.2));
    parts.push(new CylinderGeometry(0.03, 0.018, 0.46, 12).translate(sx * 0.24, 0.23, cz - 0.2));
    parts.push(new CylinderGeometry(0.026, 0.026, 0.9, 12).translate(sx * 0.24, 0.5 + 0.45, cz - 0.25));
  }
  parts.push(new BoxGeometry(0.54, 0.05, 0.5).translate(0, 0.43, cz));
  parts.push(new BoxGeometry(0.54, 0.07, 0.04).translate(0, 1.36, cz - 0.25));
  parts.push(new BoxGeometry(0.5, 0.035, 0.04).translate(0, 0.68, cz - 0.25));
  chair.add(mesh(merge(parts), walnutLegs));
  chair.add(
    mesh(new BoxGeometry(0.5, 0.06, 0.46).translate(0, 0.47, cz), velvet),
    mesh(new BoxGeometry(0.42, 0.5, 0.06).translate(0, 1.04, cz - 0.24), velvet),
  );
  const studs: BufferGeometry[] = [];
  for (let i = -3; i <= 3; i++) studs.push(new SphereGeometry(0.01, 8, 6).translate(i * 0.07, 0.46 + 0.02, cz + 0.232));
  chair.add(mesh(merge(studs), brass, false));
  group.add(chair);
  // Footstool.
  const stool = new Group();
  stool.add(mesh(new BoxGeometry(0.5, 0.07, 0.3).translate(0, 0.125, -0.03), velvet));
  const sl: BufferGeometry[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) sl.push(new CylinderGeometry(0.022, 0.014, 0.09, 10).translate(sx * 0.21, 0.045, -0.03 + sz * 0.11));
  stool.add(mesh(merge(sl), walnutLegs));
  group.add(stool);

  // The sheet being written on, drawn by the view as the quill moves.
  const [pc, pg] = paperBase(seed + 40, PAPER.canvasW, PAPER.canvasH);
  const paperTex = new CanvasTexture(pc);
  paperTex.colorSpace = 'srgb' as never;
  paperTex.anisotropy = 8;
  const sheetMesh = new Mesh(new PlaneGeometry(PAPER.w, PAPER.h), new MeshStandardMaterial({ map: paperTex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  sheetMesh.rotation.order = 'YXZ';
  sheetMesh.rotation.set(-Math.PI / 2, Math.PI + PAPER.rot, 0);
  sheetMesh.position.set(PAPER.x, top + 0.0065, PAPER.z);
  sheetMesh.receiveShadow = true;
  sheetMesh.updateMatrixWorld(true);
  group.add(sheetMesh);
  // Loose sheets under and beside it.
  for (const [dx, dz, rot, hh] of [[0.015, -0.01, 0.2, 0.0035], [-0.02, 0.03, 0.04, 0.0045], [0.3, 0.05, -0.35, 0.0025]] as const) {
    const [c2] = parchment(512, 724, seed + 60 + dx * 100, '#e9dbb5');
    const t = texture(c2);
    const p = new Mesh(new PlaneGeometry(PAPER.w, PAPER.h), new MeshStandardMaterial({ map: t, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    p.rotation.order = 'YXZ'; p.rotation.set(-Math.PI / 2, Math.PI + rot, 0);
    p.position.set(PAPER.x + dx, top + hh, PAPER.z + dz);
    p.receiveShadow = p.castShadow = true;
    group.add(p);
  }

  // Inkwell: pewter pot, black ink, brass lid ring.
  const pewter = new MeshStandardMaterial({ color: '#8d8f94', roughness: 0.35, metalness: 0.9 });
  const ink = new MeshStandardMaterial({ color: '#05040a', roughness: 0.1, metalness: 0.2 });
  const well = new Group();
  well.position.set(INKWELL.x, top, INKWELL.z);
  well.add(
    mesh(new CylinderGeometry(0.04, 0.046, 0.05, 28).translate(0, 0.025, 0), pewter),
    mesh(new TorusGeometry(0.03, 0.006, 10, 28).rotateX(Math.PI / 2).translate(0, 0.052, 0), pewter),
    mesh(new CylinderGeometry(0.027, 0.027, 0.004, 24).translate(0, 0.049, 0), ink, false),
  );
  group.add(well);
  // Quill pen: tapered shaft and a curved vane.
  const quill = new Group();
  const shaft = new CylinderGeometry(0.0012, 0.0026, 0.31, 8).translate(0, 0.155, 0);
  quill.add(mesh(shaft, new MeshStandardMaterial({ color: '#e7dcc0', roughness: 0.5 }), true));
  const nib = new CylinderGeometry(0.0003, 0.0021, 0.012, 8).translate(0, 0.006, 0);
  quill.add(mesh(nib, new MeshStandardMaterial({ color: '#1b1209', roughness: 0.5 }), false));
  const outline = new Shape();
  outline.moveTo(0, 0.0);
  outline.bezierCurveTo(0.03, 0.04, 0.034, 0.12, 0.004, 0.23);
  outline.bezierCurveTo(0.002, 0.18, -0.002, 0.18, -0.004, 0.23);
  outline.bezierCurveTo(-0.034, 0.12, -0.03, 0.04, 0, 0.0);
  const vane = new ShapeGeometry(outline, 14);
  const vp = vane.getAttribute('position'), uvs: number[] = [];
  for (let i = 0; i < vp.count; i++) {
    uvs.push(vp.getX(i) / 0.07 + 0.5, vp.getY(i) / 0.23);
    vp.setZ(i, Math.pow(Math.abs(vp.getX(i)) / 0.03, 1.5) * 0.006 - vp.getY(i) * vp.getY(i) * 0.05);
  }
  vane.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  vane.translate(0, 0.08, 0);
  vane.computeVertexNormals();
  const featherMap = new CanvasTexture(featherTexture());
  featherMap.colorSpace = 'srgb' as never;
  quill.add(mesh(vane, new MeshStandardMaterial({ map: featherMap, color: '#f4eede', roughness: 0.8, side: DoubleSide }), true));
  group.add(quill);

  // Crumpled drafts.
  const [pc2] = parchment(256, 256, seed + 70, '#e8dcb8');
  const crumpleMat = new MeshStandardMaterial({ map: texture(pc2), roughness: 0.95, flatShading: true });
  const crumple = (cx: number, cy: number, cz2: number, s: number) => {
    const g = new IcosahedronGeometry(1, 2);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const k = 0.7 + r() * 0.5;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    const m = mesh(g, crumpleMat);
    m.position.set(cx, cy + s * 0.8, cz2); m.scale.setScalar(s); m.rotation.set(r() * 3, r() * 3, r() * 3);
    group.add(m);
  };
  crumple(-0.62, top, 0.54, 0.035); crumple(-0.35, top, 0.58, 0.03); crumple(0.12, top, 0.52, 0.032);
  crumple(-0.52, 0, -0.12, 0.05); crumple(0.38, 0, -0.35, 0.045); crumple(-0.8, 0, 0.2, 0.04); crumple(0.0, 0.0, 0.62, 0.04);

  // A rolled map and a stack of books.
  const [rc] = parchment(128, 256, seed + 80, '#e3d09f');
  const roll = mesh(new CylinderGeometry(0.024, 0.024, 0.46, 24).rotateZ(Math.PI / 2), new MeshStandardMaterial({ map: texture(rc), roughness: 0.9 }));
  roll.position.set(-0.2, top + 0.024, 0.55); roll.rotation.y = 0.08;
  group.add(roll);
  const bookMats = ['#5a2018', '#243a2c', '#4a3820'].map((c) => new MeshStandardMaterial({ color: c, roughness: 0.65 }));
  const pages = new MeshStandardMaterial({ color: '#d9ceb0', roughness: 0.9 });
  [[0.0, 0.05, 0.25, 0.17, 0], [0.01, 0.045, 0.23, 0.16, 0.12], [-0.01, 0.035, 0.22, 0.15, -0.1]].reduce((y, [dx, hh, bw, bd, rot], i) => {
    const b = new Group();
    b.add(mesh(new BoxGeometry(bw, hh, bd), bookMats[i]), mesh(new BoxGeometry(bw - 0.01, hh - 0.012, bd - 0.01).translate(0.004, 0, 0.003), pages, false));
    b.position.set(0.5 + dx, top + y + hh / 2, 0.66); b.rotation.y = rot;
    group.add(b);
    return y + hh;
  }, 0);
  // Wax stick and seal.
  const wax = mesh(new CylinderGeometry(0.01, 0.01, 0.1, 12).rotateZ(Math.PI / 2), new MeshStandardMaterial({ color: '#7a1010', roughness: 0.3 }));
  wax.position.set(-0.78, top + 0.01, 0.44); wax.rotation.y = 0.5;
  group.add(wax);
  return { group, paper: { mesh: sheetMesh, canvas: pc, ctx: pg, texture: paperTex }, quill };
}
