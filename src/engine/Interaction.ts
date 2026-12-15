import { DoubleSide, Matrix4, Plane, Quaternion, Raycaster, Vector2, Vector3, type Material, type Object3D, type Side } from 'three';
import type { BoneData, Pose, Vec3 } from '../core/types';
import { applyPose, currentPose } from '../animation/actions';
import { addBone, dragJoint } from '../rig/actions';
import { limbChain, solveIK } from '../rig/ik';
import { arr, poseOf, posedEnds, rotationOf, v3 } from '../rig/skeleton';
import { state } from '../state/store';
import { basePlacement, placementNow, writePlacement, motionTarget, moveTarget, targetBase } from '../animation/motion';
import { setFocus } from '../scene/actions';
import type { Engine } from './Engine';

interface Pick {
  bone: BoneData;
  part: 'head' | 'tail' | 'body';
}

interface Anchor {
  point: Vector3;
  parent: string | null;
}

type Drag =
  | { type: 'draw'; start: Anchor; x: number; y: number; wasPending: boolean }
  | { type: 'joint'; bone: string; end: 'head' | 'tail'; plane: Plane }
  | { type: 'ik'; bone: string; plane: Plane; pose: Pose }
  | { type: 'fk' | 'move'; bone: string; plane: Plane; pose: Pose; grab: Vector3 }
  | { type: 'paint'; last: Vector3 | null }
  | { type: 'shift'; x: number; y: number; id: string; p0: Vector3; keyed: boolean; flat: boolean; perPixel: number }
  | { type: 'spin'; x: number; y: number; q0: Quaternion; p0: Vector3; scale: number; keyed: boolean };

const HANDLE_PX = 12;
const LINE_PX = 9;

/** Mouse and keyboard editing directly in the viewport. All points are handled in model space. */
export class Interaction {
  active = false;
  private drag: Drag | null = null;
  /** First point of a bone being placed with two clicks, or the end of the current chain. */
  private pending: Anchor | null = null;
  private ray = new Raycaster();
  private context = '';

  constructor(private engine: Engine) {
    engine.container.addEventListener('pointerdown', this.down, true);
    window.addEventListener('pointermove', this.move);
    window.addEventListener('pointerup', this.up);
    engine.container.addEventListener('dblclick', this.finishChain);
    window.addEventListener('keydown', this.key);
  }

  dispose() {
    this.engine.container.removeEventListener('pointerdown', this.down, true);
    this.engine.container.removeEventListener('dblclick', this.finishChain);
    window.removeEventListener('pointermove', this.move);
    window.removeEventListener('pointerup', this.up);
    window.removeEventListener('keydown', this.key);
  }

  private key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && state().ui.pickFocus) state().setUI({ pickFocus: false });
    if (e.key === 'Escape' || e.key === 'Enter') this.finishChain();
  };

  private finishChain = () => {
    this.pending = null;
    this.engine.skeleton.setPreview(null, null, 2);
    this.engine.invalidate();
  };

  private screen(model: Vector3): Vector2 {
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    const p = model.clone().applyMatrix4(this.engine.modelRoot.matrix).project(this.engine.camera);
    return new Vector2(((p.x + 1) / 2) * rect.width + rect.left, ((1 - p.y) / 2) * rect.height + rect.top);
  }

  private setRay(e: PointerEvent) {
    const rect = this.engine.renderer.domElement.getBoundingClientRect();
    this.engine.camera.updateMatrixWorld();
    this.ray.setFromCamera(
      new Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1),
      this.engine.camera,
    );
  }

  /** Nearest bone joint or bone line under the cursor, measured in screen pixels. */
  private pick(e: PointerEvent): Pick | null {
    const mouse = new Vector2(e.clientX, e.clientY);
    const selected = state().ui.selectedBone;
    let best: (Pick & { score: number }) | null = null;
    for (const bone of state().doc.rig.bones) {
      const ends = posedEnds(bone, this.engine.deltas.get(bone.id) ?? new Matrix4());
      const a = this.screen(ends.head), b = this.screen(ends.tail);
      const bias = bone.id === selected ? 3 : 0;
      const consider = (part: Pick['part'], distance: number, limit: number, rank: number) => {
        if (distance > limit) return;
        const score = distance + rank - bias;
        if (!best || score < best.score) best = { bone, part, score };
      };
      consider('tail', mouse.distanceTo(b), HANDLE_PX, 0);
      consider('head', mouse.distanceTo(a), HANDLE_PX, 1);
      const ab = b.clone().sub(a);
      const t = Math.max(0, Math.min(1, mouse.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq())));
      consider('body', mouse.distanceTo(a.addScaledVector(ab, t)), LINE_PX, HANDLE_PX);
    }
    return best;
  }

  /** Point on the model under the cursor (model space), optionally centred inside it. */
  private surface(e: PointerEvent, inside: boolean) {
    this.setRay(e);
    const meshes = this.engine.raycastMeshes();
    const sides = new Map<Material, Side>();
    meshes.forEach((m) => (Array.isArray(m.material) ? m.material : [m.material]).forEach((mat) => {
      if (!sides.has(mat)) sides.set(mat, mat.side);
      mat.side = DoubleSide;
    }));
    this.engine.modelRoot.updateMatrixWorld(true);
    const hits = this.ray.intersectObjects(meshes, false);
    sides.forEach((side, mat) => (mat.side = side));
    if (!hits.length) return null;
    const first = hits[0];
    const exit = inside ? hits.find((h) => h.object === first.object && h.distance > first.distance + 1e-4) : undefined;
    const world = exit ? first.point.clone().lerp(exit.point, 0.5) : first.point.clone();
    return {
      point: world.applyMatrix4(this.engine.modelRoot.matrix.clone().invert()),
      surface: first.point.clone().applyMatrix4(this.engine.modelRoot.matrix.clone().invert()),
      mesh: meshes.indexOf(first.object as (typeof meshes)[number]),
      vertex: first.face?.a ?? 0,
    };
  }

  /** A plane through a model-space point, facing the camera. */
  private planeAt(point: Vector3): Plane {
    const world = point.clone().applyMatrix4(this.engine.modelRoot.matrix);
    return new Plane().setFromNormalAndCoplanarPoint(this.engine.camera.getWorldDirection(new Vector3()), world);
  }

  private onPlane(e: PointerEvent, plane: Plane): Vector3 | null {
    this.setRay(e);
    const hit = this.ray.ray.intersectPlane(plane, new Vector3());
    return hit ? hit.applyMatrix4(this.engine.modelRoot.matrix.clone().invert()) : null;
  }

  /** Where a new bone end should go: snapped to a joint, else on or inside the model. */
  private anchor(e: PointerEvent, from?: Vector3): Anchor | null {
    const { ui, doc } = state();
    const hit = this.pick(e);
    if (hit && hit.part !== 'body') {
      const parent = hit.part === 'tail' ? hit.bone.id : hit.bone.parentId;
      return { point: v3(hit.bone[hit.part]), parent };
    }
    const onModel = this.surface(e, ui.insideMesh);
    const point = onModel?.point ?? (from ? this.onPlane(e, this.planeAt(from)) : null);
    if (!point) return null;
    let parent: string | null = null;
    if (hit) parent = hit.bone.id;
    else if (ui.autoAttach && doc.rig.bones.length) {
      // Loose limbs hang from the closest body bone (a root or one of its direct children).
      const byId = new Map(doc.rig.bones.map((b) => [b.id, b]));
      const body = doc.rig.bones.filter((b) => !b.parentId);
      const pool = body.length ? body : [...byId.values()];
      const distance = (b: BoneData) => {
        const a = v3(b.head), d = v3(b.tail).sub(a);
        const t = Math.max(0, Math.min(1, point.clone().sub(a).dot(d) / Math.max(1e-9, d.lengthSq())));
        return a.addScaledVector(d, t).distanceTo(point);
      };
      parent = pool.sort((a, b) => distance(a) - distance(b))[0].id;
    }
    return { point, parent };
  }

  private down = (e: PointerEvent) => {
    if (e.button !== 0 || e.target !== this.engine.renderer.domElement) return;
    const { ui, doc, setUI, notify } = state();
    // Focus picking: the click chooses what is sharp and does nothing else.
    if (ui.pickFocus) {
      e.stopPropagation();
      e.preventDefault();
      const point = this.engine.pickFocus(e.clientX, e.clientY);
      setUI({ pickFocus: false });
      if (point) setFocus(point);
      else notify('Nothing to focus on there. Click on the model or the scene.', 'error');
      return;
    }
    // In Model, Diatom and Motion mode, dragging an object moves it (or turns it, see the toolbar); empty space orbits.
    const editing = !ui.preview && (ui.mode === 'model' || ui.mode === 'diatom' || ui.mode === 'motion') && state().model;
    if (editing && (ui.dragTool ?? 'move') === 'move') {
      this.setRay(e);
      this.engine.propRoot.updateMatrixWorld(true);
      let id: string | null = null;
      const propHit = this.ray.intersectObject(this.engine.propRoot, true)[0];
      if (propHit) for (let o: Object3D | null = propHit.object; o && !id; o = o.parent) id = (o.userData.propId as string | undefined) ?? null;
      if (!id && this.surface(e, false)) id = 'model';
      if (!id) return;
      const keyed = ui.mode === 'motion';
      if (keyed) setUI({ motionTarget: id });
      const p = id === 'model' ? (keyed ? placementNow() : basePlacement()) : keyed ? placementNow() : targetBase(id);
      const camera = this.engine.camera;
      const dist = camera.position.distanceTo(new Vector3(...p.position));
      const perPixel = (2 * dist * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, this.engine.renderer.domElement.clientHeight);
      state().beginGesture();
      this.drag = { type: 'shift', x: e.clientX, y: e.clientY, id, p0: new Vector3(...p.position), keyed, flat: id === 'model' && doc.model.autoGround, perPixel };
      this.active = true;
      this.engine.orbit.enabled = false;
      return;
    }
    if (editing && (ui.mode !== 'motion' || motionTarget() === 'model')) {
      if (this.surface(e, false)) {
        const keyed = ui.mode === 'motion';
        const p = keyed ? placementNow() : basePlacement();
        state().beginGesture();
        this.drag = { type: 'spin', x: e.clientX, y: e.clientY, q0: new Quaternion(...p.rotation), p0: new Vector3(...p.position), scale: p.scale, keyed };
        this.active = true;
        this.engine.orbit.enabled = false;
      }
      return;
    }
    if (ui.preview || (ui.mode !== 'rig' && ui.mode !== 'animate')) return;
    if (this.engine.gizmo.object && this.engine.gizmo.axis) return;
    this.syncContext();
    const take = (drag: Drag) => {
      this.drag = drag;
      this.active = true;
      this.engine.orbit.enabled = false;
    };

    if (ui.mode === 'rig' && (ui.rigTool === 'draw' || ui.rigTool === 'chain')) {
      if (!state().model) return notify('Import a model first.', 'warn');
      const anchor = this.anchor(e, this.pending?.point);
      if (!anchor) return;
      take({ type: 'draw', start: this.pending ?? anchor, x: e.clientX, y: e.clientY, wasPending: !!this.pending });
      return;
    }

    if (ui.mode === 'rig' && ui.rigTool === 'paint') {
      const hit = this.surface(e, false);
      if (!hit) return;
      if (!ui.selectedBone) return notify('Select a bone first, then paint the area it should move.', 'warn');
      state().beginGesture();
      if (doc.skin.useImported) notify('Switched to automatic weights so your corrections apply.');
      if (doc.skin.mode === 'rigid') {
        const part = this.engine.model!.partOf(hit.mesh, hit.vertex);
        state().edit((d) => ({ skin: { ...d.skin, useImported: false, parts: { ...d.skin.parts, [part]: ui.selectedBone! } } }));
        notify('Part assigned to the selected bone.');
        state().endGesture();
        return take({ type: 'paint', last: null });
      }
      take({ type: 'paint', last: null });
      this.paint(hit.surface);
      return;
    }

    const hit = this.pick(e);
    if (!hit) {
      // Clicking empty space clears the selection; the camera still orbits.
      if (ui.selectedBone && !this.surface(e, false)) setUI({ selectedBone: null });
      return;
    }
    setUI({ selectedBone: hit.bone.id, selectedKey: null });
    const ends = posedEnds(hit.bone, this.engine.deltas.get(hit.bone.id) ?? new Matrix4());
    if (ui.mode === 'rig') {
      if (hit.part === 'body') return take({ type: 'paint', last: new Vector3(Infinity) });
      state().beginGesture();
      take({ type: 'joint', bone: hit.bone.id, end: hit.part, plane: this.planeAt(ends[hit.part]) });
      return;
    }
    setUI({ playing: false });
    const pose = currentPose();
    state().beginGesture();
    if (hit.part === 'tail' || (hit.part === 'body' && ui.drag === 'fk')) {
      const plane = this.planeAt(ends.tail);
      if (ui.drag === 'ik') take({ type: 'ik', bone: hit.bone.id, plane, pose });
      else take({ type: 'fk', bone: hit.bone.id, plane, pose, grab: this.onPlane(e, plane) ?? ends.tail });
    } else if (hit.part === 'head' && !hit.bone.parentId) {
      const plane = this.planeAt(ends.head);
      take({ type: 'move', bone: hit.bone.id, plane, pose, grab: this.onPlane(e, plane) ?? ends.head });
    } else {
      state().endGesture();
      take({ type: 'paint', last: new Vector3(Infinity) });
    }
  };

  private paint(point: Vector3) {
    const { ui, edit } = state();
    const radius = ui.brushRadius;
    edit((d) => ({
      skin: {
        ...d.skin,
        useImported: false,
        paint: [...d.skin.paint, { boneId: ui.selectedBone!, point: arr(point), radius, strength: ui.brushStrength }],
      },
    }));
  }

  /** Drops half-finished input when the mode or tool changed. */
  private syncContext() {
    const { ui, model } = state();
    const context = `${ui.mode}/${ui.rigTool}/${model?.key}`;
    if (context !== this.context) {
      this.context = context;
      this.finishChain();
    }
  }

  private move = (e: PointerEvent) => {
    const { ui, doc } = state();
    this.syncContext();
    const d = this.drag;
    if (!d) {
      if (this.pending && ui.mode === 'rig' && e.target === this.engine.renderer.domElement) this.previewTo(e, this.pending);
      return;
    }
    if (d.type === 'draw') this.previewTo(e, d.start);
    else if (d.type === 'paint') {
      if (ui.rigTool !== 'paint' || doc.skin.mode === 'rigid' || (d.last && !Number.isFinite(d.last.x))) return;
      const hit = this.surface(e, false);
      if (hit && (!d.last || d.last.distanceTo(hit.surface) > ui.brushRadius * 0.5)) {
        d.last = hit.surface;
        this.paint(hit.surface);
      }
    } else if (d.type === 'shift') {
      const camera = this.engine.camera;
      camera.updateMatrixWorld();
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      const dx = (e.clientX - d.x) * d.perPixel;
      const dy = (e.clientY - d.y) * d.perPixel;
      const next = d.p0.clone().addScaledVector(right, dx);
      if (d.flat) {
        // On the ground: dragging up moves the object away from the viewer.
        const away = new Vector3().setFromMatrixColumn(camera.matrixWorld, 2).negate();
        away.y = 0;
        if (away.lengthSq() < 1e-6) away.set(0, 0, -1);
        next.addScaledVector(away.normalize(), -dy);
        next.y = d.p0.y;
      } else {
        next.addScaledVector(new Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize(), -dy);
      }
      moveTarget(d.id, arr(next), d.keyed);
    } else if (d.type === 'spin') {
      const camera = this.engine.camera;
      camera.updateMatrixWorld();
      const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      const q = new Quaternion()
        .setFromAxisAngle(new Vector3(0, 1, 0), (e.clientX - d.x) * 0.01)
        .multiply(new Quaternion().setFromAxisAngle(right, (e.clientY - d.y) * 0.01))
        .multiply(d.q0)
        .normalize();
      // Turn about the middle of the model, not about its base.
      const c = this.engine.bounds.center;
      const shift = c.clone().applyQuaternion(d.q0).sub(c.clone().applyQuaternion(q)).multiplyScalar(d.scale);
      if (doc.model.autoGround) shift.y = 0;
      writePlacement({ position: arr(d.p0.clone().add(shift)), rotation: [q.x, q.y, q.z, q.w], scale: d.scale }, d.keyed);
    } else if (d.type === 'joint') {
      const inside = ui.insideMesh ? this.surface(e, true)?.point : null;
      const point = inside ?? this.onPlane(e, d.plane);
      if (point) dragJoint(d.bone, d.end, arr(point) as Vec3);
    } else {
      const point = this.onPlane(e, d.plane);
      const bone = doc.rig.bones.find((b) => b.id === d.bone);
      if (!point || !bone) return;
      if (d.type === 'ik') {
        const chain = limbChain(doc.rig.bones, bone.id);
        const solved = solveIK(doc.rig.bones, d.pose, chain, point, 20);
        applyPose(Object.fromEntries(chain.map((b) => [b.id, solved[b.id]])));
        d.pose = solved;
        return;
      }
      const parent = bone.parentId ? this.engine.deltas.get(bone.parentId) : undefined;
      const inverse = parent?.clone().invert() ?? new Matrix4();
      const start = poseOf(d.pose, bone.id);
      if (d.type === 'move') {
        const delta = point.clone().applyMatrix4(inverse).sub(d.grab.clone().applyMatrix4(inverse));
        applyPose({ [bone.id]: { ...start, t: arr(v3(start.t).add(delta)) } });
      } else {
        // Rotate about the bone head so the bone follows the cursor.
        const pivot = v3(bone.head).add(v3(start.t));
        const a = d.grab.clone().applyMatrix4(inverse).sub(pivot).normalize();
        const b = point.clone().applyMatrix4(inverse).sub(pivot).normalize();
        const q = new Quaternion().setFromUnitVectors(a, b).multiply(new Quaternion(...start.r)).normalize();
        applyPose({ [bone.id]: { ...start, r: [q.x, q.y, q.z, q.w] } });
      }
    }
  };

  private previewTo(e: PointerEvent, from: Anchor) {
    const to = this.anchor(e, from.point);
    this.engine.skeleton.setPreview(from.point, to?.point ?? null, 2);
    this.engine.invalidate();
  }

  private up = (e: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.active = false;
    this.engine.orbit.enabled = true;
    if (d.type !== 'draw') {
      state().endGesture();
      return;
    }
    const dragged = Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6;
    const chain = state().ui.rigTool === 'chain';
    // First click of a click-click placement (or of a chain): remember the point.
    if (!d.wasPending && !dragged) {
      this.pending = d.start;
      return;
    }
    const end = this.anchor(e, d.start.point);
    if (!end || end.point.distanceTo(d.start.point) < 0.01) return;
    const id = addBone(arr(d.start.point), arr(end.point), d.start.parent);
    this.pending = chain && id ? { point: end.point, parent: id } : null;
    this.engine.skeleton.setPreview(null, null, 2);
    this.engine.invalidate();
  };

  /** Rotation rings and move arrows for the selected bone. */
  attachGizmo() {
    const gizmo = this.engine.gizmo;
    gizmo.addEventListener('dragging-changed', (event) => {
      this.engine.orbit.enabled = !event.value;
      if (event.value) {
        state().setUI({ playing: false });
        state().beginGesture();
      } else state().endGesture();
    });
    gizmo.addEventListener('objectChange', () => {
      const { doc, ui } = state();
      const bone = doc.rig.bones.find((b) => b.id === ui.selectedBone);
      if (!bone) return;
      const proxy = this.engine.gizmoProxy;
      const parent = (bone.parentId && this.engine.deltas.get(bone.parentId)) || new Matrix4();
      const current = poseOf(currentPose(), bone.id);
      if (gizmo.mode === 'rotate') {
        const q = rotationOf(parent).invert().multiply(proxy.quaternion).normalize();
        applyPose({ [bone.id]: { ...current, r: [q.x, q.y, q.z, q.w] } });
      } else {
        const t = proxy.position.clone().applyMatrix4(parent.clone().invert()).sub(v3(bone.head));
        applyPose({ [bone.id]: { ...current, t: arr(t) } });
      }
    });
  }

  placeGizmo(visible: boolean) {
    const { ui, doc } = state();
    const gizmo = this.engine.gizmo;
    const bone = doc.rig.bones.find((b) => b.id === ui.selectedBone);
    if (!visible || ui.mode !== 'animate' || ui.gizmo === 'none' || !bone || ui.playing) {
      if (gizmo.object) gizmo.detach();
      return;
    }
    if (!gizmo.dragging) {
      const delta = this.engine.deltas.get(bone.id) ?? new Matrix4();
      this.engine.gizmoProxy.position.copy(posedEnds(bone, delta).head);
      this.engine.gizmoProxy.quaternion.copy(rotationOf(delta));
      gizmo.setMode(ui.gizmo);
      gizmo.setSpace(ui.gizmo === 'rotate' ? 'local' : 'world');
    }
    if (gizmo.object !== this.engine.gizmoProxy) gizmo.attach(this.engine.gizmoProxy);
  }
}
