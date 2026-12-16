import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import type { ProjectDoc } from '../core/types';
import { createDoc } from '../core/defaults';
import { processScene, importModel, type ImportedModel, type SourceFile } from '../model/loaders';
import { createSampleAnt, createSampleRig } from '../model/sample';
import { buildDiatom, type DiatomParams } from '../model/diatom';
import type { Weights } from '../engine/ModelView';
import type { Asset, LoadedModel } from '../state/store';
import { uid } from '../core/util';

export const PROJECT_EXTENSION = '.mforge';
const VERSION = 1;

interface Manifest {
  app: 'motionforge3d';
  version: number;
  doc: ProjectDoc;
  model: { sample: boolean; name: string; files: string[]; skeletonIds: string[]; diatom?: DiatomParams } | null;
  assets: { id: string; name: string; kind: Asset['kind']; files: string[] }[];
  weights: { boneIds: string[]; signature: string } | null;
}

/** A procedural diatom as a model; its parameters are kept so it stays editable. */
export function makeDiatomModel(params: DiatomParams): LoadedModel {
  const data = processScene(buildDiatom(params), params.name || 'Diatom');
  return { data, files: [], sample: false, key: uid('model'), diatom: params };
}

export function loadSampleModel(): LoadedModel {
  const data = processScene(createSampleAnt(), 'Sample ant');
  return { data, files: [], sample: true, key: uid('model') };
}

/** The sample ant's skeleton, moved into the normalised space of the loaded model. */
export function sampleRigFor(model: ImportedModel) {
  const rig = createSampleRig();
  const map = (p: [number, number, number]) => {
    const e = model.normalise.elements;
    return [p[0] * e[0] + e[12], p[1] * e[5] + e[13], p[2] * e[10] + e[14]] as [number, number, number];
  };
  return { ...rig, bones: rig.bones.map((b) => ({ ...b, head: map(b.head), tail: map(b.tail) })) };
}

export function serialiseProject(
  doc: ProjectDoc, model: LoadedModel | null, assets: Asset[], weights: Weights | null,
): Uint8Array {
  const zip: Zippable = {};
  const manifest: Manifest = {
    app: 'motionforge3d',
    version: VERSION,
    doc,
    model: model && {
      sample: model.sample,
      diatom: model.diatom,
      name: model.data.info.name,
      files: model.files.map((f) => f.name),
      skeletonIds: model.data.skeleton?.bones.map((b) => b.id) ?? [],
    },
    assets: assets.map((a) => ({ id: a.id, name: a.name, kind: a.kind, files: a.files.map((f) => f.name) })),
    weights: weights && { boneIds: weights.boneIds, signature: weights.signature },
  };
  model?.files.forEach((f, i) => (zip[`model/${i}`] = f.data));
  assets.forEach((a) => a.files.forEach((f, i) => (zip[`assets/${a.id}/${i}`] = f.data)));
  if (weights) {
    const bytes = (a: Uint16Array | Float32Array | Uint32Array) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    zip['weights/indices'] = bytes(weights.indices);
    zip['weights/values'] = bytes(weights.weights);
    zip['weights/parts'] = bytes(weights.parts);
  }
  zip['project.json'] = strToU8(JSON.stringify(manifest));
  return zipSync(zip, { level: 5 });
}

/** Fills in anything a project file does not provide, and rejects unusable structures. */
function checkDoc(input: unknown): ProjectDoc {
  const base = createDoc() as unknown as Record<string, unknown>;
  if (!input || typeof input !== 'object') throw new Error('The project data is missing.');
  const source = input as Record<string, unknown>;
  for (const [key, value] of Object.entries(base)) {
    const given = source[key];
    if (given === undefined) continue;
    if (Array.isArray(value)) {
      if (Array.isArray(given)) base[key] = given;
    } else if (given && typeof given === 'object') base[key] = { ...(value as object), ...given };
  }
  // Optional parts that the default document does not contain.
  if (source.water && typeof source.water === 'object') base.water = source.water;
  if (source.battle && typeof source.battle === 'object') base.battle = source.battle;
  if (source.study && typeof source.study === 'object') base.study = source.study;
  if (source.sting && typeof source.sting === 'object') base.sting = source.sting;
  const doc = base as unknown as ProjectDoc;
  const finite = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!Array.isArray(doc.rig.bones) || doc.rig.bones.some((b) => !b.id || !finite(b.head) || !finite(b.tail))) {
    throw new Error('The skeleton in this project is damaged.');
  }
  if (!(doc.animation.duration > 0)) throw new Error('The animation in this project is damaged.');
  return doc;
}

export interface OpenedProject {
  doc: ProjectDoc;
  model: LoadedModel | null;
  assets: Asset[];
  weights: Weights | null;
}

export async function parseProject(data: Uint8Array): Promise<OpenedProject> {
  let zip: Record<string, Uint8Array>;
  let manifest: Manifest;
  try {
    zip = unzipSync(data);
    manifest = JSON.parse(strFromU8(zip['project.json']));
  } catch {
    throw new Error('This is not a MotionForge project file, or it is damaged.');
  }
  if (manifest.app !== 'motionforge3d') throw new Error('This is not a MotionForge project file.');
  if (manifest.version > VERSION) throw new Error('This project was made with a newer version of MotionForge.');
  const doc = checkDoc(manifest.doc);
  const read = (path: string) => {
    const f = zip[path];
    if (!f) throw new Error(`The project is missing "${path}".`);
    return f;
  };

  let model: LoadedModel | null = null;
  if (manifest.model) {
    if (manifest.model.sample) model = loadSampleModel();
    else if (manifest.model.diatom) model = makeDiatomModel(manifest.model.diatom);
    else {
      const files: SourceFile[] = manifest.model.files.map((name, i) => ({ name, data: read(`model/${i}`) }));
      model = { data: await importModel(files), files, sample: false, key: uid('model') };
    }
    // Imported skeletons get fresh ids on every load; restore the ones the project refers to.
    const skeleton = model.data.skeleton;
    if (skeleton) {
      const ids = new Map(skeleton.bones.map((b, i) => [b.id, manifest.model!.skeletonIds[i] ?? b.id]));
      skeleton.bones = skeleton.bones.map((b) => ({ ...b, id: ids.get(b.id)!, parentId: b.parentId && ids.get(b.parentId)! }));
      skeleton.clips = skeleton.clips.map((c) => ({
        ...c, tracks: Object.fromEntries(Object.entries(c.tracks).map(([id, keys]) => [ids.get(id)!, keys])),
      }));
    }
  }
  const assets: Asset[] = (manifest.assets ?? []).map((a) => ({
    id: a.id, name: a.name, kind: a.kind,
    files: a.files.map((name, i) => ({ name, data: read(`assets/${a.id}/${i}`) })),
  }));
  let weights: Weights | null = null;
  if (manifest.weights && zip['weights/indices']) {
    const buffer = (path: string) => read(path).slice().buffer as ArrayBuffer;
    weights = {
      ...manifest.weights,
      indices: new Uint16Array(buffer('weights/indices')),
      weights: new Float32Array(buffer('weights/values')),
      parts: new Uint32Array(buffer('weights/parts')),
    };
  }
  return { doc, model, assets, weights };
}
