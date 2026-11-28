import {
  CanvasTexture, CylinderGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, MeshPhysicalMaterial,
  Object3D, Quaternion, RepeatWrapping, SRGBColorSpace, SphereGeometry, Vector3,
} from 'three';
import type { BioSpec } from '../core/types';
import { rng } from './waterSim';

/**
 * Library organisms. Sizes are in scene units at prop scale 1 and match the microscope scene (1 unit = 10 µm):
 * a Merismopedia colony is about 40 µm wide, an Oscillatoria filament 8 µm wide and about 150 µm long.
 */
export const OSC_RADIUS = 0.4;
export const OSC_LENGTH = 15;
const CELL_LENGTH = 0.4;

export interface Footprint { x: number; z: number; r: number; top: number }

function wallTexture(random: () => number) {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#3f8c74';
  g.fillRect(0, 0, 64, 64);
  g.fillStyle = 'rgba(255,255,255,0.12)';
  g.fillRect(0, 0, 64, 14);
  // Granules next to the cross walls, as in the reference photographs.
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(215,238,210,${0.35 + random() * 0.4})`;
    g.beginPath();
    g.arc(random() * 64, 6 + random() * 9, 1 + random() * 1.8, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(25,70,55,0.75)';
  g.fillRect(0, 62, 64, 2);
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
}

/** A group of straight, parallel filaments that glide forwards (+X) without ever turning. */
function oscillatoria(spec: BioSpec) {
  const random = rng(spec.seed);
  const group = new Group();
  const base = wallTexture(random);
  const n = Math.max(1, Math.round(spec.count));
  const pitch = OSC_RADIUS * 2.15;
  for (let k = 0; k < n; k++) {
    const length = OSC_LENGTH * (0.75 + random() * 0.5);
    const tex = base.clone();
    tex.needsUpdate = true;
    tex.repeat.set(2, length / CELL_LENGTH);
    const mat = new MeshStandardMaterial({ map: tex, roughness: 0.55 });
    const body = new Mesh(new CylinderGeometry(OSC_RADIUS, OSC_RADIUS, length, 14, 1, true).rotateZ(-Math.PI / 2), mat);
    const cap = new Mesh(new SphereGeometry(OSC_RADIUS, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(-Math.PI / 2).translate(length / 2, 0, 0), new MeshStandardMaterial({ color: '#8cc8b0', roughness: 0.5 }));
    const filament = new Object3D();
    filament.add(body, cap);
    const lateral = (k - (n - 1) / 2) * pitch;
    filament.position.set((random() - 0.5) * OSC_LENGTH * 0.5, OSC_RADIUS, lateral);
    filament.rotation.y = (random() - 0.5) * 0.06;
    filament.userData.glide = { x0: filament.position.x, speed: spec.speed * (0.85 + random() * 0.3), length };
    group.add(filament);
  }
  return group;
}

/** A flat, square colony of cells in groups of four, in a gelatinous sheath. */
function merismopedia(spec: BioSpec) {
  const random = rng(spec.seed);
  const group = new Group();
  const side = Math.max(4, Math.round(spec.count) * 2);
  const radius = 0.06;
  const pitch = radius * 2.1;
  const gap = radius * 0.9;
  const cells: Vector3[] = [];
  for (let i = 0; i < side; i++) {
    for (let j = 0; j < side; j++) {
      if (random() < 0.025) continue;
      cells.push(new Vector3(
        (Math.floor(i / 2) * (pitch * 2 + gap) + (i % 2) * pitch) - (side / 4) * (pitch * 2 + gap),
        radius * 0.55 + random() * 0.004,
        (Math.floor(j / 2) * (pitch * 2 + gap) + (j % 2) * pitch) - (side / 4) * (pitch * 2 + gap),
      ));
    }
  }
  const mesh = new InstancedMesh(new SphereGeometry(radius, 12, 8), new MeshPhysicalMaterial({ color: '#5fb39c', roughness: 0.4, clearcoat: 0.4 }), cells.length);
  const m = new Matrix4();
  const q = new Quaternion();
  cells.forEach((p, i) => {
    m.compose(p, q, new Vector3(1, 0.62, 1));
    mesh.setMatrixAt(i, m);
  });
  mesh.frustumCulled = false;
  const half = (side / 4) * (pitch * 2 + gap);
  const sheath = new Mesh(
    new CylinderGeometry(half * 1.55, half * 1.55, 0.04, 4, 1).rotateY(Math.PI / 4),
    new MeshStandardMaterial({ color: '#d9ead8', transparent: true, opacity: 0.12, roughness: 0.3, side: DoubleSide, depthWrite: false }),
  );
  sheath.position.y = 0.02;
  group.add(sheath, mesh);
  group.userData.cells = cells;
  return group;
}

export function buildBio(spec: BioSpec): Group {
  return spec.kind === 'oscillatoria' ? oscillatoria(spec) : merismopedia(spec);
}

/** Moves each filament forwards for the given time. Straight lines, constant speed. */
export function animateBio(object: Object3D, time: number) {
  for (const child of object.children) {
    const g = child.userData.glide as { x0: number; speed: number } | undefined;
    if (g) child.position.x = g.x0 + g.speed * time;
  }
}

/** Where the organism takes up room, in the object's own coordinates (used to keep models above it). */
export function bioFootprint(object: Object3D): Footprint[] {
  const out: Footprint[] = [];
  const cells = object.userData.cells as Vector3[] | undefined;
  if (cells) {
    // One sample per group of four cells keeps this cheap.
    for (let i = 0; i < cells.length; i += 4) out.push({ x: cells[i].x, z: cells[i].z, r: 0.18, top: 0.1 });
    return out;
  }
  for (const child of object.children) {
    const g = child.userData.glide as { length: number } | undefined;
    if (!g) continue;
    for (let s = -g.length / 2; s <= g.length / 2; s += OSC_RADIUS * 2) {
      out.push({ x: child.position.x + s, z: child.position.z, r: OSC_RADIUS, top: OSC_RADIUS * 2 });
    }
  }
  return out;
}
