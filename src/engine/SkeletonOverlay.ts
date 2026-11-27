import {
  CylinderGeometry, Group, Matrix4, Mesh, MeshBasicMaterial, OctahedronGeometry, Quaternion, SphereGeometry, Vector3,
} from 'three';
import type { BoneData, BoneRole } from '../core/types';
import { ROLE_COLORS } from '../rig/roles';
import { posedEnds } from '../rig/skeleton';

const bodyGeometry = new OctahedronGeometry(1, 0).scale(1, 0.5, 1).translate(0, 0.5, 0);
const jointGeometry = new SphereGeometry(1, 14, 10);
const lineGeometry = new CylinderGeometry(1, 1, 1, 6).translate(0, 0.5, 0);

const material = (color: string, opacity: number) =>
  new MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false });

const roleLooks = new Map<BoneRole, readonly [MeshBasicMaterial, MeshBasicMaterial]>();
const roleLook = (r: BoneRole) => {
  let l = roleLooks.get(r);
  if (!l) roleLooks.set(r, (l = [material(ROLE_COLORS[r], 0.65), material('#ffffff', 0.9)] as const));
  return l;
};

const looks = {
  normal: [material('#4fd1c5', 0.55), material('#d8fffb', 0.9)],
  leg: [material('#8b9dff', 0.6), material('#dfe4ff', 0.9)],
  selected: [material('#ffb020', 0.9), material('#fff0cc', 1)],
  ghost: [material('#ffffff', 0.7), material('#ffffff', 0.9)],
} as const;

interface Item {
  group: Group;
  body: Mesh;
  head: Mesh;
  tail: Mesh;
}

/** Bones drawn on top of the model. */
export class SkeletonOverlay {
  readonly group = new Group();
  private items = new Map<string, Item>();
  private preview: Mesh;

  constructor() {
    this.preview = new Mesh(lineGeometry, looks.ghost[0]);
    this.preview.visible = false;
    this.preview.renderOrder = 12;
    this.group.add(this.preview);
  }

  update(bones: BoneData[], deltas: Map<string, Matrix4>, selected: string | null, legs: Set<string>, size: number) {
    void legs;
    const seen = new Set<string>();
    for (const bone of bones) {
      seen.add(bone.id);
      let item = this.items.get(bone.id);
      if (!item) {
        const group = new Group();
        item = { group, body: new Mesh(bodyGeometry), head: new Mesh(jointGeometry), tail: new Mesh(jointGeometry) };
        item.body.renderOrder = 10;
        item.head.renderOrder = item.tail.renderOrder = 11;
        group.add(item.body, item.head, item.tail);
        this.group.add(group);
        this.items.set(bone.id, item);
      }
      const look = bone.id === selected ? looks.selected : bone.role ? roleLook(bone.role) : legs.has(bone.id) ? looks.leg : looks.normal;
      item.body.material = look[0];
      item.head.material = item.tail.material = look[1];
      const { head, tail } = posedEnds(bone, deltas.get(bone.id) ?? new Matrix4());
      const direction = tail.clone().sub(head);
      const length = direction.length() || 1e-4;
      const width = Math.min(length * 0.18, size * 0.016);
      item.body.position.copy(head);
      item.body.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize());
      item.body.scale.set(width, length, width);
      const joint = size * (bone.id === selected ? 0.011 : 0.007);
      item.head.position.copy(head);
      item.tail.position.copy(tail);
      item.head.scale.setScalar(joint);
      item.tail.scale.setScalar(joint);
    }
    for (const [id, item] of this.items) {
      if (!seen.has(id)) {
        this.group.remove(item.group);
        this.items.delete(id);
      }
    }
  }

  /** Dashed-in line shown while a new bone is being drawn. */
  setPreview(from: Vector3 | null, to: Vector3 | null, size: number) {
    this.preview.visible = !!from && !!to;
    if (!from || !to) return;
    const d = to.clone().sub(from);
    const length = d.length();
    this.preview.position.copy(from);
    this.preview.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()));
    this.preview.scale.set(size * 0.004, Math.max(length, 1e-4), size * 0.004);
  }
}
