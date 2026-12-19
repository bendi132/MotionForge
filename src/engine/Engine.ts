import {
  ACESFilmicToneMapping, Box3, Color, DirectionalLight, Group, HalfFloatType, HemisphereLight, Matrix4, Mesh,
  Object3D, PCFShadowMap, PerspectiveCamera, PMREMGenerator, PointLight, Raycaster, RingGeometry, Scene, SpotLight, SRGBColorSpace,
  DoubleSide, MeshBasicMaterial, PlaneGeometry, Texture, TextureLoader, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { BokehPass } from 'three/examples/jsm/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Pose, ProjectDoc, Vec3, WaterSettings } from '../core/types';
import { samplePose, sampleModel } from '../animation/interpolate';
import { WaterView } from '../scene/waterView';
import { TextView } from '../scene/textView';
import { lookAt, type Look } from '../scene/shots';
import { buildDiatom } from '../model/diatom';

const assets0 = (_e: unknown, p: { assetId: string }) => state().assets.find((a) => a.id === p.assetId)?.kind === 'image';
const propKey = (p: ProjectDoc['props'][number]) => `${p.id}:${p.assetId}:${p.flat ? 'F' : ''}:${p.bio ? JSON.stringify(p.bio) : ''}${p.diatom ? JSON.stringify(p.diatom) : ''}`;
import { animateBio, bioFootprint, buildBio } from '../scene/organisms';
import { animateCilia } from '../scene/cilia';
import { buildHeightField, type HeightField } from '../scene/waterSim';
import { currentPose } from '../animation/actions';
import { computeDeltas } from '../rig/skeleton';
import { chainFromRoot } from '../rig/ik';
import { buildEnvironment, type Environment } from '../scene/environment';
import { cameraAt, frameView, modelMatrix, subjectAt, type ModelBounds, type ViewName } from '../scene/camera';
import { modelQuaternion } from '../animation/basis';
import { loadProp } from '../model/loaders';
import { BattleView } from '../battle/view';
import { StudyView } from '../study/view';
import { StingView } from '../sting/view';
import { CrowdBokehPass } from '../battle/dof';
import { state, useStore, type Asset } from '../state/store';
import { ModelView, type Weights } from './ModelView';
import { SkeletonOverlay } from './SkeletonOverlay';
import { Interaction } from './Interaction';

const vec = (v: Vector3): Vec3 => [v.x, v.y, v.z];

/** Owns the WebGL scene and keeps it in step with the application state. */
/** True on phones and small touch tablets. */
const MOBILE = typeof window !== 'undefined' && (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 700);

export class Engine {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly overlayScene = new Scene();
  readonly overlayRoot = new Group();
  private textView = new TextView();
  /** Text is drawn after the post-processing, so depth of field and bloom do not blur or blacken it. */
  private textScene = new Scene();
  readonly modelRoot = new Group();
  readonly camera = new PerspectiveCamera(35, 16 / 9, 0.02, 600);
  readonly orbit: OrbitControls;
  readonly gizmo: TransformControls;
  readonly gizmoProxy = new Object3D();
  readonly skeleton = new SkeletonOverlay();
  model: ModelView | null = null;
  deltas = new Map<string, Matrix4>();
  bounds: ModelBounds = { center: new Vector3(0, 0.5, 0), radius: 1.2, minY: 0 };

  private composer: EffectComposer;
  private ao: GTAOPass;
  private bokeh: BokehPass;
  private vignette: ShaderPass;
  private bloom: UnrealBloomPass;
  private environment: Environment | null = null;
  private sun = new DirectionalLight();
  private rim = new DirectionalLight();
  private ambient = new HemisphereLight();
  private point = new PointLight();
  private spot = new SpotLight();
  readonly propRoot = new Group();
  private propCache = new Map<string, Promise<Group>>();
  private textures = new Map<string, Promise<Texture>>();
  private interaction: Interaction;
  private frame = 0;
  private lastTick = 0;
  private dirty = true;
  private syncCamera = true;
  private exporting = false;
  private applied: Partial<ProjectDoc> & { modelKey?: string } = {};
  private envLoading: Promise<void> = Promise.resolve();
  private envVersion = 0;
  private unsubscribe: () => void;
  private resizer: ResizeObserver;

  constructor(readonly container: HTMLElement) {
    this.renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    const pmrem = new PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(MOBILE ? 1024 : 2048, MOBILE ? 1024 : 2048);
    this.sun.shadow.bias = -0.0002;
    this.sun.shadow.normalBias = 0.012;
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -5;
    s.right = s.top = 5;
    s.near = 0.1;
    s.far = 40;
    this.modelRoot.matrixAutoUpdate = false;
    this.overlayRoot.matrixAutoUpdate = false;
    this.scene.add(this.ambient, this.sun, this.sun.target, this.rim, this.rim.target, this.point, this.spot, this.spot.target, this.modelRoot, this.propRoot);
    this.textScene.add(this.textView.root);
    this.overlayRoot.add(this.skeleton.group, this.gizmoProxy);
    this.overlayScene.add(this.overlayRoot);

    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.ao = new GTAOPass(this.scene, this.camera, 1, 1);
    this.ao.updateGtaoMaterial({ radius: 0.18, distanceExponent: 1.4, thickness: 0.5, scale: 1 });
    this.bokeh = new CrowdBokehPass(this.scene, this.camera, { focus: 4, aperture: 0.002, maxblur: 0.008 });
    this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.3, 0.4, 0.9);
    // Circular field-of-view mask of a microscope eyepiece; only active when the scene asks for it.
    this.vignette = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, amount: { value: 0 }, aspect: { value: 16 / 9 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform sampler2D tDiffuse; uniform float amount; uniform float aspect; varying vec2 vUv;
        void main(){
          vec4 c = texture2D(tDiffuse, vUv);
          vec2 p = (vUv - 0.5) * vec2(aspect, 1.0) * 2.0;
          float r = length(p);
          float edge = 0.92 - 0.06 * amount;
          float mask = 1.0 - smoothstep(edge, edge + 0.015 + 0.04 * (1.0 - amount), r);
          float shade = 1.0 - 0.18 * amount * smoothstep(0.35, edge, r);
          gl_FragColor = vec4(mix(vec3(0.02), c.rgb * shade, mask), c.a);
        }`,
    });
    this.vignette.enabled = false;
    for (const pass of [new RenderPass(this.scene, this.camera), this.ao, this.bokeh, this.bloom, this.vignette, new OutputPass()]) {
      this.composer.addPass(pass);
    }

    // Registered on the container in the capture phase so it can pre-empt the camera controls.
    this.interaction = new Interaction(this);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.maxDistance = 60;
    this.orbit.minDistance = 0.15;
    this.orbit.maxPolarAngle = Math.PI * 0.93;
    this.orbit.addEventListener('change', () => (this.dirty = true));
    this.orbit.addEventListener('end', () => this.commitCamera());

    this.gizmo = new TransformControls(this.camera, this.renderer.domElement);
    this.gizmo.setSize(0.75);
    this.gizmo.addEventListener('change', () => (this.dirty = true));
    this.overlayScene.add(this.gizmo.getHelper());
    this.interaction.attachGizmo();

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(container);
    this.unsubscribe = useStore.subscribe(() => this.sync());
    this.resize();
    this.sync();
    this.frame = requestAnimationFrame(this.tick);
  }

  invalidate() {
    this.dirty = true;
  }

  /** Applies whatever changed in the store since the last call. */
  private sync() {
    if (this.exporting) return;
    const { doc, model, ui, assets } = state();
    const a = this.applied;
    if (a.modelKey !== (model?.key ?? '')) {
      if (this.model) {
        this.modelRoot.remove(this.model.group, this.model.debug);
        this.model.dispose();
        this.model = null;
      }
      if (model) {
        this.model = new ModelView(model.data);
        this.modelRoot.add(this.model.group, this.model.debug);
        if (queuedWeights) this.model.restore(queuedWeights);
        queuedWeights = null;
      }
      a.modelKey = model?.key ?? '';
      a.materials = a.model = a.rig = a.skin = undefined;
      this.syncCamera = true;
    }
    if (a.model !== doc.model) {
      this.updateBounds(doc);
      a.model = doc.model;
    }
    if (a.materials !== doc.materials || this.envAssets !== assets) {
      this.model?.setMaterials(doc.materials);
      a.materials = doc.materials;
      this.syncTextures(doc, assets);
    }
    if (this.model && (a.rig !== doc.rig || a.skin !== doc.skin)) {
      a.rig = doc.rig;
      a.skin = doc.skin;
      this.updateSkin(doc);
    }
    this.syncLook(ui.time);
    this.syncBattle(doc, assets);
    this.syncStudy(doc, assets);
    this.syncSting(doc, assets);
    this.envAssets = assets;
    if (a.props !== doc.props) {
      a.props = doc.props;
      // Only reload objects when the list or the files change; moving or keyframing just repositions them.
      const sig = doc.props.map(propKey).join('|') + `#${assets.length}`;
      if (sig !== this.propSig) {
        this.propSig = sig;
        this.rebuildProps(doc, assets);
      } else this.dirty = true;
    }
    if (a.camera !== doc.camera || a.animation !== doc.animation || this.lastTime !== ui.time) this.syncCamera = true;
    a.camera = doc.camera;
    a.animation = doc.animation;
    this.lastTime = ui.time;
    this.orbit.enabled = !this.interaction.active && !this.gizmo.dragging;
    this.dirty = true;
  }

  private envAssets: Asset[] | null = null;
  private look: Look | null = null;
  private lookAssets: Asset[] | null = null;
  private lookLighting: unknown = null;

  /** Applies the backdrop and lights of the location that is on screen at `time`. */
  private syncLook(time: number): Look {
    const { doc, assets } = state();
    const look = lookAt(doc, time);
    const envChanged = this.look?.environment !== look.environment;
    const assetsChanged = this.lookAssets !== assets;
    this.look = look;
    this.lookAssets = assets;
    if (envChanged || (assetsChanged && (look.environment.groundTexture || look.environment.backgroundImage))) this.rebuildEnvironment(look.environment, assets);
    if (envChanged || this.lookLighting !== look.lighting) {
      this.lookLighting = look.lighting;
      this.applyLighting(look);
    }
    return look;
  }
  private lastTime = -1;

  private updateSkin(doc: ProjectDoc) {
    const view = this.model!;
    const promise = view.skin(doc);
    if (view.busy && !state().ui.skinning) queueMicrotask(() => state().setUI({ skinning: true }));
    promise.then(
      () => {
        if (this.model === view && !view.busy) {
          this.dirty = true;
          if (state().ui.skinning) state().setUI({ skinning: false });
        }
      },
      (err: Error) => {
        state().setUI({ skinning: false });
        state().notify(`Skinning failed: ${err.message}`, 'error');
      },
    );
  }

  private updateBounds(doc: ProjectDoc) {
    const data = state().model?.data;
    if (!data) return;
    const rotation = new Matrix4().makeRotationFromQuaternion(modelQuaternion(doc.model.rotation));
    const box = new Box3(), rotated = new Box3(), p = new Vector3();
    for (const mesh of data.meshes) {
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        p.fromBufferAttribute(position, i);
        box.expandByPoint(p);
        rotated.expandByPoint(p.applyMatrix4(rotation));
      }
    }
    const size = box.getSize(new Vector3());
    const total = data.meshes.reduce((a, m) => a + m.geometry.getAttribute('position').count, 0);
    const stride = Math.max(1, Math.floor(total / 2500));
    const points: number[] = [];
    let n = 0;
    for (const mesh of data.meshes) {
      const position = mesh.geometry.getAttribute('position');
      for (let i = 0; i < position.count; i++, n++) if (n % stride === 0) points.push(position.getX(i), position.getY(i), position.getZ(i));
    }
    this.bounds = { center: box.getCenter(new Vector3()), radius: Math.max(size.length() * 0.45, 0.3), minY: rotated.min.y, points: new Float32Array(points) };
  }

  private texture(asset: Asset): Promise<Texture> {
    let t = this.textures.get(asset.id);
    if (!t) {
      const url = URL.createObjectURL(new Blob([asset.files[0].data.slice()], { type: /\.svg$/i.test(asset.files[0].name) ? 'image/svg+xml' : undefined }));
      t = new TextureLoader().loadAsync(url).then((tex) => {
        tex.colorSpace = SRGBColorSpace;
        URL.revokeObjectURL(url);
        return tex;
      });
      this.textures.set(asset.id, t);
    }
    return t;
  }

  private rebuildEnvironment(e: Look['environment'], assets: Asset[]) {
    const version = ++this.envVersion;
    const find = (id: string | null) => assets.find((a) => a.id === id);
    const ground = find(e.groundTexture);
    const backdrop = find(e.backgroundImage);
    const build = (groundTexture?: Texture, background?: Texture) => {
      if (version !== this.envVersion) return;
      if (this.environment) {
        this.scene.remove(this.environment.group);
        this.environment.dispose();
      }
      this.environment = buildEnvironment(e, { ground: groundTexture });
      this.scene.add(this.environment.group);
      this.scene.fog = this.environment.fog;
      this.scene.background = background ?? new Color(e.skyBottom);
      this.environment.group.getObjectByName('sky')!.visible = !background;
      if (this.look) this.applyLighting(this.look);
      this.dirty = true;
    };
    if (!ground && !backdrop) {
      build();
      this.envLoading = Promise.resolve();
      return;
    }
    this.envLoading = Promise.all([
      ground ? this.texture(ground).then((t) => t.clone()) : undefined,
      backdrop ? this.texture(backdrop) : undefined,
    ]).then(
      ([g, b]) => build(g, b),
      () => {
        state().notify('That image could not be read.', 'error');
        build();
      },
    );
  }

  private battle: BattleView | null = null;
  private battleKey = '';
  private battleLoading: Promise<unknown> = Promise.resolve();

  private syncBattle(doc: ProjectDoc, assets: Asset[]) {
    const b = doc.battle;
    const key = b ? JSON.stringify(b) + (assets.some((a) => a.id === b.antAsset) ? 1 : 0) : '';
    if (key === this.battleKey) return;
    this.battleKey = key;
    if (this.battle) {
      this.scene.remove(this.battle.group);
      this.battle.dispose();
      this.battle = null;
    }
    this.orbit.minDistance = b ? 0.02 : 0.15;
    if (!b) return;
    this.battleLoading = BattleView.load(b, assets).then(
      (view) => {
        if (this.battleKey !== key) return view.dispose();
        this.battle = view;
        this.scene.add(view.group);
        this.syncCamera = true;
        this.dirty = true;
      },
      (err: Error) => state().notify(`Could not build the battle: ${err.message}`, 'error'),
    );
  }

  private study: StudyView | null = null;
  private studyKey = '';
  private studyLoading: Promise<unknown> = Promise.resolve();

  private sting: StingView | null = null;
  private stingKey = '';
  private stingLoading: Promise<unknown> = Promise.resolve();

  private syncSting(doc: ProjectDoc, assets: Asset[]) {
    const b = doc.sting;
    const key = b ? JSON.stringify(b) + (assets.some((a) => a.id === b.antAsset) ? 1 : 0) : '';
    if (key === this.stingKey) return;
    this.stingKey = key;
    if (this.sting) {
      this.scene.remove(this.sting.group);
      this.sting.dispose();
      this.sting = null;
    }
    if (!b) return;
    this.orbit.minDistance = 0.05;
    this.stingLoading = StingView.load(b, assets).then(
      (view) => {
        if (this.stingKey !== key) return view.dispose();
        this.sting = view;
        this.scene.add(view.group);
        this.syncCamera = true;
        this.dirty = true;
      },
      (err: Error) => state().notify(`Could not build the close-up: ${err.message}`, 'error'),
    );
  }

  private syncStudy(doc: ProjectDoc, assets: Asset[]) {
    const b = doc.study;
    const key = b ? JSON.stringify(b) + (assets.some((a) => a.id === b.candleAsset) ? 1 : 0) : '';
    if (key === this.studyKey) return;
    this.studyKey = key;
    if (this.study) {
      this.scene.remove(this.study.group);
      this.study.dispose();
      this.study = null;
    }
    if (!b) return;
    this.orbit.minDistance = 0.05;
    this.studyLoading = StudyView.load(b, assets).then(
      (view) => {
        if (this.studyKey !== key) return view.dispose();
        this.study = view;
        this.scene.add(view.group);
        this.syncCamera = true;
        this.dirty = true;
      },
      (err: Error) => state().notify(`Could not build the study: ${err.message}`, 'error'),
    );
  }

  private textureKey = '';
  private water?: WaterView;
  /** Room taken up by library organisms at the current time, in world coordinates. */
  private bio: { x: number; z: number; r: number; top: number }[] = [];

  /**
   * How far the main model must be raised so it passes over the library organisms instead of through them.
   * Only the parts of the model that would touch an organism count, and the lift eases in near its edge.
   */
  private bioLift(matrix: Matrix4): number {
    const points = this.bounds.points;
    if (!this.bio.length || !points?.length) return 0;
    const v = new Vector3();
    const stride = Math.max(1, Math.floor(points.length / 3 / 700));
    let lift = 0;
    for (let i = 0; i < points.length; i += 3 * stride) {
      v.set(points[i], points[i + 1], points[i + 2]).applyMatrix4(matrix);
      for (const b of this.bio) {
        if (v.y >= b.top) continue;
        const d = Math.hypot(v.x - b.x, v.z - b.z);
        if (d > b.r * 3) continue;
        const t = Math.min(1, Math.max(0, 1 - (d - b.r) / (b.r * 2)));
        lift = Math.max(lift, (b.top - v.y) * t * t * (3 - 2 * t));
      }
    }
    return lift;
  }
  private field: HeightField | null = null;
  private fieldKey = '';

  /** Height map of the main model. It is scanned at the start of the animation and kept while it plays. */
  private waterField(w: WaterSettings, time: number): HeightField | null {
    const key = `${this.model ? 1 : 0}:${w.scan ?? 0}`;
    if (this.field && key === this.fieldKey && time > 0.02) return this.field;
    this.fieldKey = key;
    const model = this.model;
    if (!model) return (this.field = null);
    const positions: number[] = [];
    const index: number[] = [];
    const v = new Vector3();
    for (const mesh of this.raycastMeshes()) {
      mesh.updateWorldMatrix(true, false);
      const pos = mesh.geometry.getAttribute('position');
      const base = positions.length / 3;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
        positions.push(v.x, v.y, v.z);
      }
      const idx = mesh.geometry.getIndex();
      if (idx) for (let i = 0; i < idx.count; i++) index.push(idx.getX(i) + base);
      else for (let i = 0; i < pos.count; i++) index.push(base + i);
    }
    // Keep the same object when the shape did not change, so the simulation is not restarted for nothing.
    const next = buildHeightField(positions, index);
    const same = next && this.field && next.n === this.field.n && next.x0 === this.field.x0 && next.z0 === this.field.z0 && next.cell === this.field.cell && next.h.every((h, i) => h === this.field!.h[i]);
    return same ? this.field : (this.field = next);
  }

  /** Runs the water simulation for the current time (restarts when the time goes back). */
  private syncWater(time: number, rest: boolean) {
    const { doc } = state();
    const w = doc.water;
    if (!w?.enabled) return this.water?.hide();
    this.water ??= new WaterView(this.scene);
    const prop = w.source.kind === 'prop' ? doc.props.find((p) => w.source.kind === 'prop' && p.id === w.source.id) : undefined;
    const source = (t: number) => {
      if (w.source.kind === 'point') return w.source.position;
      if (!prop) return null;
      const placed = prop.keys?.length ? sampleModel({ ...doc.animation, modelKeys: prop.keys }, t) : null;
      return placed ? placed.position : prop.position;
    };
    this.water.update(w, rest ? 0 : time, source, w.flowOnModel === false ? null : this.waterField(w, time));
  }

  /** Positions every scene object: from its keyframes while animating, otherwise from its base placement. */
  private placeProps(time: number, rest: boolean) {
    const { doc } = state();
    this.bio = [];
    for (const o of this.propRoot.children) {
      const p = doc.props.find((x) => x.id === o.userData.propId);
      if (!p) continue;
      o.visible = rest || !p.visible || (time >= p.visible.from && time <= p.visible.until);
      const mt = p.moving ? Math.min(Math.max(time, p.moving.from), p.moving.until) : time;
      const placed = !rest && p.keys?.length ? sampleModel({ ...doc.animation, modelKeys: p.keys }, mt) : null;
      if (placed) {
        o.position.set(...placed.position);
        o.quaternion.set(...placed.rotation).normalize();
        o.scale.setScalar(placed.scale);
      } else {
        o.position.set(...p.position);
        o.rotation.set(0, (p.rotationY * Math.PI) / 180, 0);
        o.scale.setScalar(p.scale);
      }
      if (o.children[0] && o.children[0] instanceof Mesh && assets0(this, p)) o.children[0].scale.x = p.stretch ?? 1;
      animateCilia(o, rest ? 0 : mt);
      if (p.bio) {
        animateBio(o, rest ? 0 : mt);
        o.updateMatrixWorld(true);
        const s = o.scale.x;
        for (const f of bioFootprint(o)) {
          const w = new Vector3(f.x, 0, f.z).applyMatrix4(o.matrixWorld);
          this.bio.push({ x: w.x, z: w.z, r: f.r * s, top: o.position.y + f.top * s });
        }
      }
    }
  }

  /** Text lines are placed in front of the camera after the camera has moved. */
  private placeTexts(time: number) {
    this.textView.sync(state().doc.texts ?? []);
    this.textView.place(this.camera, time);
  }

  private drawText() {
    if (!this.textView.root.children.length) return;
    const r = this.renderer;
    const auto = r.autoClear;
    r.autoClear = false;
    r.render(this.textScene, this.camera);
    r.autoClear = auto;
  }

  /** Phones get fewer pixels. */
  private pixelRatio() {
    return Math.min(window.devicePixelRatio, MOBILE ? 1 : 1.75);
  }

  /** Puts each chosen image on its part; the image is decoded once and cached by asset id. */
  private syncTextures(doc: ProjectDoc, assets: Asset[]) {
    const wanted = Object.entries(doc.materials)
      .filter(([, m]) => m.textureId)
      .map(([i, m]) => `${i}:${m.textureId}`)
      .join('|');
    const model = this.model;
    if (!model || wanted === this.textureKey) return;
    this.textureKey = wanted;
    for (const [i, m] of Object.entries(doc.materials)) {
      const asset = assets.find((a) => a.id === m.textureId);
      if (!asset) { model.setMap(Number(i), null); continue; }
      this.texture(asset).then((t) => { if (this.model === model && this.textureKey === wanted) model.setMap(Number(i), t); });
    }
  }

  private propSig = '';
  private propLoading: Promise<unknown> = Promise.resolve();

  private rebuildProps(doc: ProjectDoc, assets: Asset[]) {
    this.propLoading = Promise.all(
      doc.props.map(async (prop) => {
        if (prop.diatom) {
          const raw = buildDiatom(prop.diatom);
          const box = new Box3().setFromObject(raw);
          const size = box.getSize(new Vector3());
          const k = 2 / Math.max(size.x, size.y, size.z, 1e-6);
          raw.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
          const wrap = new Group();
          wrap.add(raw);
          wrap.scale.setScalar(k);
          const holder = new Group();
          holder.add(wrap);
          holder.userData.propId = prop.id;
          return holder;
        }
        if (prop.bio) {
          const bio = buildBio(prop.bio);
          bio.userData.propId = prop.id;
          return bio;
        }
        const asset = assets.find((a) => a.id === prop.assetId);
        if (!asset) return null;
        if (asset.kind === 'image') {
          const tex = await this.texture(asset);
          const img = tex.image as { width: number; height: number };
          const k = 2 / Math.max(img.width, img.height, 1);
          const mat = new MeshBasicMaterial({ map: tex, transparent: true, side: DoubleSide, toneMapped: false, depthWrite: false, fog: false });
          const plane = new Mesh(new PlaneGeometry(img.width * k, img.height * k), mat);
          plane.renderOrder = 5;
          const holder = new Group();
          if (prop.flat) {
            plane.rotation.x = -Math.PI / 2;
            plane.position.y = 0.01;
          } else plane.position.y = (img.height * k) / 2;
          holder.add(plane);
          holder.userData.propId = prop.id;
          return holder;
        }
        let cached = this.propCache.get(asset.id);
        if (!cached) this.propCache.set(asset.id, (cached = loadProp(asset.files)));
        const object = (await cached).clone();
        object.userData.propId = prop.id;
        return object;
      }),
    ).then(
      (objects) => {
        if (this.propSig !== doc.props.map(propKey).join('|') + `#${assets.length}`) return;
        this.propRoot.clear();
        objects.forEach((o) => o && this.propRoot.add(o));
        this.dirty = true;
      },
      (err: Error) => state().notify(`Could not load a prop: ${err.message}`, 'error'),
    );
  }

  private applyLighting(doc: Look) {
    const l = doc.lighting;
    this.sun.color.set(l.sunColor);
    this.sun.intensity = l.sunIntensity;
    this.sun.castShadow = l.shadows;
    this.sun.shadow.radius = l.shadowSoftness;
    this.ambient.color.set(doc.environment.skyBottom).lerp(new Color('#ffffff'), 0.5);
    this.ambient.groundColor.set(doc.environment.groundColor);
    this.ambient.intensity = l.ambient;
    this.scene.environmentIntensity = l.envIntensity;
    this.rim.color.set(doc.environment.skyBottom).lerp(new Color('#ffffff'), 0.6);
    this.rim.intensity = l.rim;
    this.point.color.set(l.pointColor);
    this.point.intensity = l.point;
    this.point.visible = l.point > 0;
    this.spot.intensity = l.spot;
    this.spot.visible = l.spot > 0;
    this.spot.angle = 0.45;
    this.spot.penumbra = 0.8;
    this.renderer.toneMappingExposure = l.exposure;
  }

  /** Positions model, bones, lights, environment and effects for one moment in time. */
  private fading = false;
  private focusPoint: Vector3 | null = null;
  private focusMarker: Group | null = null;

  /** A small ring-and-ticks that shows where the lens is focused; never part of an export. */
  private markFocus(show: boolean) {
    if (!show || !this.focusPoint) return void (this.focusMarker && (this.focusMarker.visible = false));
    if (!this.focusMarker) {
      const mat = new MeshBasicMaterial({ color: '#ffc833', depthTest: false, depthWrite: false, transparent: true, opacity: 0.95, toneMapped: false });
      const g = new Group();
      g.add(new Mesh(new RingGeometry(0.8, 1, 40), mat), new Mesh(new RingGeometry(0, 0.1, 16), mat));
      for (let i = 0; i < 4; i++) {
        const tick = new Mesh(new PlaneGeometry(0.08, 0.5), mat);
        tick.position.set(Math.sin((i * Math.PI) / 2) * 1.2, Math.cos((i * Math.PI) / 2) * 1.2, 0);
        tick.rotation.z = (-i * Math.PI) / 2;
        g.add(tick);
      }
      g.traverse((o) => (o.renderOrder = 999));
      g.userData.noDepth = true;
      this.scene.add(g);
      this.focusMarker = g;
    }
    const g = this.focusMarker;
    g.visible = true;
    g.position.copy(this.focusPoint);
    g.quaternion.copy(this.camera.quaternion);
    g.scale.setScalar(this.camera.position.distanceTo(this.focusPoint) * 0.035);
  }

  /** Aims the lens at the first thing under the pointer. Returns false when only empty space was hit. */
  pickFocus(clientX: number, clientY: number): Vec3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.camera.updateMatrixWorld();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    this.model?.updateBounds();
    const hit = ray.intersectObject(this.scene, true).find((h) => {
      const o = h.object as Mesh;
      if (!o.isMesh || !o.visible || h.object.userData.noDepth || (h.object.parent && h.object.parent.userData.noDepth)) return false;
      return (o.material as { opacity?: number }).opacity !== 0 && !(o as unknown as { isSkyMesh?: boolean }).isSkyMesh && o.name !== 'sky';
    });
    return hit ? vec(hit.point) : null;
  }

  private pose(time: number, pose: Pose, rest: boolean, drive: boolean) {
    const look = this.syncLook(time);
    this.placeProps(time, rest);
    this.syncWater(time, rest);
    const fade = state().doc.animation.fade;
    if (this.model && fade && !rest) {
      const u = Math.min(1, Math.max(0, (time - fade.start) / Math.max(0.001, fade.end - fade.start)));
      this.model.setFade(fade.material, fade.from + (fade.to - fade.from) * u);
      this.fading = true;
    } else if (this.model && this.fading) {
      this.model.setMaterials(state().doc.materials);
      this.fading = false;
    }
    const doc = state().doc;
    this.deltas = computeDeltas(doc.rig.bones, rest ? {} : pose);
    this.model?.setPose(this.deltas);
    const matrix = modelMatrix(doc, this.bounds, time, !rest);
    const lift = this.bioLift(matrix);
    if (lift > 0) matrix.premultiply(new Matrix4().makeTranslation(0, lift, 0));
    this.modelRoot.matrix.copy(matrix);
    this.modelRoot.matrixWorldNeedsUpdate = true;
    const vis = doc.model.visible;
    this.modelRoot.visible = rest || !vis || (time >= vis.from && time <= vis.until);
    this.overlayRoot.matrix.copy(this.modelRoot.matrix);
    this.overlayRoot.matrixWorldNeedsUpdate = true;
    this.environment?.update(time);

    const subject = rest ? this.bounds.center.clone().applyMatrix4(this.modelRoot.matrix) : subjectAt(doc, this.bounds, time);
    const l = look.lighting;
    const az = (l.sunAzimuth * Math.PI) / 180, el = (l.sunElevation * Math.PI) / 180;
    const dir = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    this.sun.position.copy(subject).addScaledVector(dir, 15);
    this.sun.target.position.copy(subject);
    this.rim.position.copy(subject).add(new Vector3(-dir.x * 8, 4, -dir.z * 8 - 3));
    this.rim.target.position.copy(subject);
    this.point.position.copy(subject).add(new Vector3(-1.8, 1.4, 1.2));
    this.spot.position.copy(subject).add(new Vector3(1.5, 4.5, 2));
    this.spot.target.position.copy(subject);

    this.focusPoint = cameraAt(doc, this.bounds, time).focus ?? null;
    if (drive) {
      const view = cameraAt(doc, this.bounds, time);
      this.camera.position.copy(view.position);
      this.orbit.target.copy(view.target);
      this.camera.fov = view.fov;
      this.camera.lookAt(view.target);
      this.camera.updateProjectionMatrix();
    }

    // The battle brings its own terrain; only the sky of the environment stays.
    if (this.environment) for (const o of this.environment.group.children) if (o.name !== 'sky') o.visible = !doc.battle && !doc.study && !doc.sting;
    const shadow = this.sun.shadow.camera;
    const reach = doc.sting ? 9 : doc.study ? 6.5 : doc.battle ? Math.min(9, Math.max(0.5, this.camera.position.distanceTo(this.orbit.target) * 0.85)) : 5;
    if (shadow.right !== reach) {
      shadow.left = shadow.bottom = -reach;
      shadow.right = shadow.top = reach;
      this.sun.shadow.normalBias = Math.min(0.012, reach * 0.0012);
      shadow.updateProjectionMatrix();
    }
    if (doc.battle) {
      this.sun.position.copy(this.orbit.target).addScaledVector(dir, 15);
      this.sun.target.position.copy(this.orbit.target);
      this.battle?.update(time, this.camera, this.renderer.domElement.height);
    }

    if (doc.sting) {
      this.sun.position.set(0, 0, 0).addScaledVector(dir, 30);
      this.sun.target.position.set(0, 0, 0);
      this.sting?.update(time);
    }

    if (doc.study) {
      this.sun.position.set(0, 1, 0).addScaledVector(dir, 15);
      this.sun.target.position.set(0, 1, 0);
      this.study?.update(time, this.camera, this.renderer.domElement.height);
    }

    const fx = look.effects;
    this.ao.enabled = fx.ao && !MOBILE;
    this.bokeh.enabled = fx.dof && !MOBILE;
    const uniforms = this.bokeh.uniforms as Record<string, { value: number }>;
    const forward = this.camera.getWorldDirection(new Vector3());
    const focus = this.focusPoint
      ? Math.max(0.05, this.focusPoint.clone().sub(this.camera.position).dot(forward))
      : this.camera.position.distanceTo(this.orbit.target);
    this.markFocus(!this.exporting && !state().ui.preview && state().ui.mode === 'camera');
    uniforms.focus.value = focus;
    uniforms.aperture.value = fx.aperture * 0.012 / Math.max(1, focus * 0.4);
    // Close-ups of ants need the depth of field of a macro lens.
    if (doc.battle && focus < 1) uniforms.aperture.value = fx.aperture * 0.02 / Math.max(0.25, focus);
    if (doc.sting) uniforms.aperture.value = fx.aperture * 0.03 / Math.max(0.5, focus);
    uniforms.maxblur.value = 0.004 + fx.aperture * 0.01;
    this.vignette.enabled = (fx.vignette ?? 0) > 0;
    this.vignette.uniforms.amount.value = fx.vignette ?? 0;
    this.vignette.uniforms.aspect.value = this.camera.aspect;
    this.bloom.enabled = fx.bloom > 0;
    this.bloom.strength = fx.bloom;
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (now - this.lastTick) / 1000 || 0);
    this.lastTick = now;
    if (this.exporting) return;
    const { ui, doc, setUI, setTime } = state();
    if (ui.playing) {
      let t = ui.time + dt;
      if (t >= doc.animation.duration) {
        if (doc.animation.loop) t %= doc.animation.duration;
        else {
          t = doc.animation.duration;
          setUI({ playing: false });
        }
      }
      setTime(t);
    }
    if (this.orbit.enabled) this.orbit.update();
    if (!this.dirty) return;
    this.dirty = false;
    this.draw();
  };

  draw() {
    const { ui, doc } = state();
    const rest = ui.mode === 'rig' || ui.mode === 'model' || ui.mode === 'diatom';
    const drive = this.syncCamera && (!rest || doc.camera.mode === 'free' || ui.preview);
    this.syncCamera = false;
    this.pose(ui.time, ui.playing ? samplePose(doc.animation, ui.time) : currentPose(), rest && !ui.preview, drive);
    this.model?.showWeights(ui.selectedBone, ui.showWeights && ui.mode === 'rig' && !ui.preview);

    const overlay = !ui.preview && ui.showSkeleton && (ui.mode === 'rig' || ui.mode === 'animate');
    this.skeleton.group.visible = overlay;
    if (overlay) {
      const legs = new Set(Object.values(doc.rig.legs).flatMap((id) => chainFromRoot(doc.rig.bones, id!).map((b) => b.id)));
      this.skeleton.update(doc.rig.bones, this.deltas, ui.selectedBone, legs, 2);
    }
    this.interaction.placeGizmo(overlay);
    this.placeTexts(ui.time);

    this.composer.render();
    this.drawText();
    if (!ui.preview) {
      const auto = this.renderer.autoClear;
      this.renderer.autoClear = false;
      this.renderer.clearDepth();
      this.renderer.render(this.overlayScene, this.camera);
      this.renderer.autoClear = auto;
    }
  }

  resize() {
    if (this.exporting) return;
    const w = Math.max(2, this.container.clientWidth), h = Math.max(2, this.container.clientHeight);
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.syncCamera = true;
    this.dirty = true;
  }

  /** Stores a viewpoint chosen with the mouse. */
  private commitCamera() {
    const { doc, ui, patch } = state();
    if (doc.camera.mode === 'keyframes') return;
    const position = this.camera.position.clone(), target = this.orbit.target.clone();
    if (position.distanceTo(new Vector3(...doc.camera.position)) < 1e-5 && target.distanceTo(new Vector3(...doc.camera.target)) < 1e-5) return;
    if (doc.camera.mode !== 'free') {
      const rest = (ui.mode === 'rig' || ui.mode === 'model' || ui.mode === 'diatom') && !ui.preview;
      const time = rest ? 0 : ui.time;
      const move = subjectAt(doc, this.bounds, time).sub(subjectAt(doc, this.bounds, 0));
      target.sub(move);
      position.sub(move);
      if (doc.camera.mode === 'orbit') {
        const angle = (-doc.camera.orbitSpeed * time * Math.PI) / 180;
        position.sub(target).applyAxisAngle(new Vector3(0, 1, 0), angle).add(target);
      }
    }
    patch(() => ({ camera: { ...doc.camera, position: vec(position), target: vec(target) } }));
    state().setUI({ dirty: true });
  }

  /** The camera exactly as it is on screen. */
  currentView() {
    return {
      position: vec(this.camera.position), target: vec(this.orbit.target), fov: this.camera.fov,
      ...(this.focusPoint ? { focus: vec(this.focusPoint) } : {}),
    };
  }

  setView(name: ViewName) {
    const { doc, ui, edit } = state();
    const rest = ui.mode === 'rig' || ui.mode === 'model' || ui.mode === 'diatom';
    const view = frameView(doc, this.bounds, name, rest ? 0 : ui.time);
    // In keyframed mode a preset only moves the viewport, ready to be stored as a key.
    if (doc.camera.mode === 'keyframes') {
      this.camera.position.set(...view.position);
      this.orbit.target.set(...view.target);
      this.camera.lookAt(this.orbit.target);
      this.dirty = true;
      return;
    }
    const move = subjectAt(doc, this.bounds, rest ? 0 : ui.time).sub(subjectAt(doc, this.bounds, 0));
    const shift = (p: Vec3): Vec3 => (doc.camera.mode === 'free' ? p : [p[0] - move.x, p[1] - move.y, p[2] - move.z]);
    edit((d) => ({ camera: { ...d.camera, position: shift(view.position), target: shift(view.target) } }));
    this.syncCamera = true;
    if (rest) {
      this.camera.position.set(...view.position);
      this.orbit.target.set(...view.target);
      this.camera.lookAt(this.orbit.target);
    }
  }

  get weights() {
    return this.model?.weights ?? null;
  }

  /** Resolves once weights, textures and props match the document. */
  async ready() {
    const doc = state().doc;
    await Promise.all([this.model?.skin(doc), this.envLoading, this.propLoading, this.battleLoading, this.studyLoading, this.stingLoading]);
  }

  get maxSize() {
    return this.renderer.capabilities.maxTextureSize;
  }

  beginExport(width: number, height: number) {
    this.exporting = true;
    this.orbit.enabled = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(1);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.model?.showWeights(null, false);
  }

  /** Renders one deterministic frame of the finished animation (no editor overlays). */
  renderFrame(time: number): HTMLCanvasElement {
    const doc = state().doc;
    this.pose(time, samplePose(doc.animation, time), false, true);
    this.placeTexts(time);
    this.composer.render();
    this.drawText();
    return this.renderer.domElement;
  }

  endExport() {
    this.exporting = false;
    this.orbit.enabled = true;
    this.resize();
    this.sync();
  }

  raycastMeshes(): Mesh[] {
    this.model?.updateBounds();
    return this.model?.meshes ?? [];
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.unsubscribe();
    this.resizer.disconnect();
    this.interaction.dispose();
    this.orbit.dispose();
    this.gizmo.dispose();
    this.model?.dispose();
    this.environment?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

let queuedWeights: Weights | null = null;
/** Saved skin weights to apply to the next model that gets loaded. */
export const queueWeights = (w: Weights | null) => (queuedWeights = w);

export let engine: Engine | null = null;
export const setEngine = (e: Engine | null) => (engine = e);
