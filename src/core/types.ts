import type { DiatomParams } from '../model/diatom';
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];

export type BoneRole = 'body' | 'head' | 'abdomen' | 'tail' | 'antenna' | 'wing' | 'leg' | 'other';

/** A bone in rest pose. Coordinates are in model space (before the model transform). */
export interface BoneData {
  id: string;
  name: string;
  parentId: string | null;
  head: Vec3;
  tail: Vec3;
  /** Which body part this bone belongs to; animation presets use it. */
  role?: BoneRole;
  /** Skinning: influence radius multiplier. */
  radius: number;
  /** Skinning: weight strength multiplier. */
  strength: number;
}

/** Pose of one bone, relative to its parent. Rotation pivots about the bone head. */
export interface BonePose {
  r: Quat;
  t: Vec3;
  s: number;
}
export type Pose = Record<string, BonePose>;

export type Ease = 'linear' | 'smooth' | 'easeIn' | 'easeOut' | 'bezier';

export interface Keyframe extends BonePose {
  id: string;
  time: number;
  /** Interpolation used from this key to the next. */
  ease: Ease;
  bezier?: [number, number, number, number];
}

export interface CameraKey {
  id: string;
  time: number;
  position: Vec3;
  target: Vec3;
  fov: number;
  /** World point that is in sharp focus. Without it the camera target is. */
  focus?: Vec3;
  ease: Ease;
  bezier?: [number, number, number, number];
}

/** Constant movement of the whole model across the ground (world space). */
export interface Travel {
  enabled: boolean;
  /** World units per second. */
  speed: number;
  /** Degrees, 0 = model front direction. */
  heading: number;
}

/** Keyframe of the whole model (no skeleton needed): placement in the world. */
export interface ModelKey {
  id: string;
  time: number;
  position: Vec3;
  rotation: Quat;
  scale: number;
  ease: Ease;
  bezier?: [number, number, number, number];
}

export interface AnimationData {
  duration: number;
  loop: boolean;
  tracks: Record<string, Keyframe[]>;
  cameraKeys: CameraKey[];
  /** Rigid movement of the whole model: gliding, turning, tumbling. */
  modelKeys: ModelKey[];
  travel: Travel;
  /** Fades one material (for example a coating that is scraped off) between two times. */
  fade?: { material: number; start: number; end: number; from: number; to: number };
}

export type FrontAxis = '+z' | '-z' | '+x' | '-x';
export const LIMB_SLOTS = ['frontLeft', 'middleLeft', 'rearLeft', 'frontRight', 'middleRight', 'rearRight'] as const;
export type LimbSlot = (typeof LIMB_SLOTS)[number];

export interface RigData {
  bones: BoneData[];
  front: FrontAxis;
  /** Hip (first) bone of each leg. */
  legs: Partial<Record<LimbSlot, string>>;
}

export interface PaintStroke {
  boneId: string;
  point: Vec3;
  radius: number;
  strength: number;
}

export interface SkinSettings {
  mode: 'smooth' | 'rigid';
  /** Global influence radius multiplier; lower values keep influence local. */
  falloff: number;
  /** Number of smoothing passes along the mesh surface. */
  smoothness: number;
  paint: PaintStroke[];
  /** Rigid mode: part index -> bone id. */
  parts: Record<string, string>;
  /** Use the weights stored in an imported glTF skin. */
  useImported: boolean;
}

export interface MaterialSettings {
  color: string;
  roughness: number;
  metalness: number;
  opacity: number;
  emissive: string;
  emissiveIntensity: number;
  /** Id of an uploaded image (Assets tab) used as the colour texture of this part. */
  textureId?: string | null;
}

export interface ModelTransform {
  position: Vec3;
  rotation: Vec3;
  scale: number;
  autoGround: boolean;
  /** Only shown between these seconds. Undefined means always. */
  visible?: { from: number; until: number };
}

export interface EnvironmentSettings {
  preset: string;
  groundColor: string;
  skyTop: string;
  skyBottom: string;
  scale: number;
  density: number;
  roughness: number;
  fog: number;
  particles: number;
  /** Rainfall at full strength, 0 to 1. Rain is drawn as falling streaks; 0 or undefined means dry. */
  rain?: number;
  /** Second at which the rain begins and the seconds it takes to reach full strength. */
  rainStart?: number;
  rainRamp?: number;
  /** Height of the surface where rain splashes appear. */
  rainSplashY?: number;
  seed: number;
  groundTexture: string | null;
  backgroundImage: string | null;
  /** Real size of one scene unit in micrometres (microscope scenes). */
  micronsPerUnit?: number;
  /** Shape of the backdrop: a gradient, one flat colour, or a soft glow in the middle. */
  sky?: 'gradient' | 'solid' | 'glow';
}

export interface LightingSettings {
  preset: string;
  sunColor: string;
  sunIntensity: number;
  sunAzimuth: number;
  sunElevation: number;
  ambient: number;
  envIntensity: number;
  rim: number;
  point: number;
  pointColor: string;
  spot: number;
  exposure: number;
  shadows: boolean;
  shadowSoftness: number;
}

export interface EffectSettings {
  ao: boolean;
  dof: boolean;
  /** Aperture strength. */
  aperture: number;
  bloom: number;
  /** Dark rim of a microscope's field of view, 0 = off. */
  vignette?: number;
}

export type CameraMode = 'free' | 'keyframes' | 'track' | 'orbit';

export interface CameraSettings {
  mode: CameraMode;
  position: Vec3;
  target: Vec3;
  fov: number;
  /** Degrees per second for the orbit shot. */
  orbitSpeed: number;
  /** World point in sharp focus for still, follow and orbit shots. */
  focus?: Vec3;
}

export interface WaterContainer {
  id: string;
  /** Centre of the bottom of the tube. */
  position: Vec3;
  radius: number;
  height: number;
  /** Current liquid height above the bottom. */
  level: number;
}

export interface WaterSettings {
  enabled: boolean;
  /** Where drops come from: a fixed point, or an added object (e.g. the toothbrush tip). */
  source: { kind: 'point'; position: Vec3 } | { kind: 'prop'; id: string };
  /** Drops per second. */
  rate: number;
  /** Downward acceleration in scene units per second squared. */
  gravity: number;
  /** Height of the ground that drops land on. */
  floor: number;
  /** How much one drop raises the liquid in a tube, in scene units. */
  dropRise: number;
  seed: number;
  /** Let the water land on the main model (for example a stone) and run along it. Default on. */
  flowOnModel?: boolean;
  /** Changes when the user asks to scan the model's shape again. */
  scan?: number;
  containers: WaterContainer[];
}

/** A built-in organism from the library, drawn by the app instead of loaded from a file. */
export interface BioSpec {
  kind: 'merismopedia' | 'oscillatoria';
  /** Oscillatoria: number of filaments. Merismopedia: cells per side divided by two. */
  count: number;
  /** Oscillatoria gliding speed in scene units per second (forwards, never turning). */
  speed: number;
  seed: number;
}

/** A line of text shown on screen between `start` and `start + duration` seconds. */
export interface TextItem {
  id: string;
  text: string;
  /** Name of an installed font family, e.g. "Georgia". */
  font: string;
  /** Height of the letters, in percent of the frame height. */
  size: number;
  color: string;
  bold: boolean;
  italic?: boolean;
  x: 'left' | 'center' | 'right';
  y: 'top' | 'middle' | 'bottom';
  /** Extra shift from the anchor, in percent of the frame height: right and up. */
  ox?: number;
  oy?: number;
  start: number;
  duration: number;
  /** Seconds to fade in and out. */
  fade: number;
}

/** From `start` seconds on, the video continues in another location (its own backdrop, light and effects). */
export interface Shot {
  id: string;
  name: string;
  start: number;
  environment: EnvironmentSettings;
  lighting: LightingSettings;
  effects: EffectSettings;
}

export interface SceneProp {
  id: string;
  assetId: string;
  bio?: BioSpec;
  /** A procedural diatom (see the Diatom tab) added as an extra object. */
  diatom?: DiatomParams;
  position: Vec3;
  rotationY: number;
  scale: number;
  /** Picture props only: lay the picture flat on the ground instead of standing upright. */
  flat?: boolean;
  /** Picture props only: stretches the picture along its length (its x axis) without changing its thickness. 1 = original. */
  stretch?: number;
  /** Keyframed movement of this object (same format as the main model's motion keys). */
  keys?: ModelKey[];
  /** The object moves (follows its keys and plays its own animation) only between these seconds; before it waits at its first pose, after it stays where it stopped. Undefined means it moves the whole time. */
  moving?: { from: number; until: number };
  /** Only shown between these seconds. Undefined means always. */
  visible?: { from: number; until: number };
}

/** A crowd battle: thousands of ants against a line of soldiers, all computed from these numbers. */
export interface BattleSettings {
  antAsset: string;
  soldierAsset: string;
  generalAsset: string;
  ants: number;
  soldiers: number;
  /** Body length of a worker in metres. */
  antLength: number;
  seed: number;
}

/** A candle-lit study: Napoleon at his desk, writing. Everything is built from these ids and the numbers in the code. */
export interface StudySettings {
  generalAsset: string;
  candleAsset: string;
  seed: number;
}

/** Macro close-up: a fire ant climbs onto a soldier's face and stings. */
export interface StingSettings {
  antAsset: string;
  soldierAsset: string;
  seed: number;
}

export interface RenderSettings {
  /** 9:16 instead of 16:9. */
  portrait?: boolean;
  resolution: '720p' | '1080p' | '1440p' | '4k';
  fps: 24 | 30 | 60;
  quality: 'draft' | 'good' | 'high';
  duration: number;
  filename: string;
}

/** Everything that is undoable and saved in a project (model geometry is stored separately). */
export interface ProjectDoc {
  rig: RigData;
  skin: SkinSettings;
  animation: AnimationData;
  model: ModelTransform;
  materials: Record<string, MaterialSettings>;
  environment: EnvironmentSettings;
  lighting: LightingSettings;
  effects: EffectSettings;
  camera: CameraSettings;
  props: SceneProp[];
  /** Text lines shown over the scene for a set time. */
  texts: TextItem[];
  /** Location changes after the opening location (which is `environment` / `lighting` / `effects`). */
  shots: Shot[];
  /** Water physics (drips, gravity, test tubes). Undefined means no water. */
  water?: WaterSettings;
  battle?: BattleSettings;
  study?: StudySettings;
  sting?: StingSettings;
  savedMaterials: { name: string; settings: MaterialSettings }[];
  render: RenderSettings;
}
