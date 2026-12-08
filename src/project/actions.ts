import { createDoc } from '../core/defaults';
import { downloadBlob, uid } from '../core/util';
import { engine, queueWeights } from '../engine/Engine';
import { detectLegs } from '../animation/gait';
import { modelBasis } from '../animation/basis';
import { importModel, MODEL_EXTENSIONS, type SourceFile } from '../model/loaders';
import { state, type Asset, type LoadedModel } from '../state/store';
import { loadSampleModel, makeDiatomModel, parseProject, PROJECT_EXTENSION, sampleRigFor, serialiseProject } from './files';
import type { ProjectDoc } from '../core/types';
import type { DiatomParams } from '../model/diatom';

const extension = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

const toSources = (files: File[]): Promise<SourceFile[]> =>
  Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));

async function busy(label: string, run: () => Promise<void> | void) {
  state().setUI({ busy: label, playing: false });
  // Give the browser a chance to paint the progress message.
  await new Promise((r) => setTimeout(r, 30));
  try {
    await run();
  } catch (err) {
    state().notify(message(err), 'error');
  } finally {
    state().setUI({ busy: null });
  }
}

const confirmDiscard = () => {
  const { ui, doc } = state();
  return !ui.dirty || !doc.rig.bones.length || window.confirm('Discard the current skeleton and animation? Save the project first if you want to keep them.');
};

/** Starts a project around a model, keeping the scene the user has set up. */
function adopt(model: LoadedModel, rig?: ProjectDoc['rig']) {
  const old = state().doc;
  const fresh = createDoc();
  const doc: ProjectDoc = {
    ...fresh,
    environment: old.environment,
    lighting: old.lighting,
    effects: old.effects,
    props: old.props,
    savedMaterials: old.savedMaterials,
    render: old.render,
    animation: { ...fresh.animation, duration: old.render.duration },
  };
  const skeleton = model.data.skeleton;
  if (rig) doc.rig = rig;
  else if (skeleton) {
    doc.rig = { ...doc.rig, bones: skeleton.bones };
    doc.rig.legs = detectLegs(skeleton.bones, modelBasis(doc.rig.front, doc.model.rotation));
    doc.skin = { ...doc.skin, useImported: true };
    const clip = skeleton.clips[0];
    if (clip) {
      const duration = Math.max(0.5, clip.duration);
      doc.animation = { ...doc.animation, duration, tracks: clip.tracks };
      doc.render = { ...doc.render, duration };
    }
  }
  // Diatoms lie along X, so that is their front (used for gliding and views).
  if (model.diatom) doc.rig = { ...doc.rig, front: '+x' };
  state().replaceProject(model, doc);
  engine?.setView('threeQuarter');
  state().setUI({ dirty: !!rig });
  model.data.warnings.forEach((w) => state().notify(w, 'warn'));
}

export async function openFiles(files: File[]) {
  if (!files.length) return;
  const project = files.find((f) => f.name.toLowerCase().endsWith(PROJECT_EXTENSION));
  if (project) return openProject(project);
  if (!files.some((f) => MODEL_EXTENSIONS.includes(extension(f.name)))) {
    if (files.every((f) => /\.(png|jpe?g|webp|svg)$/i.test(f.name))) return addAssets(files);
    return state().notify('Unsupported file. Import STL, OBJ (+MTL and textures), GLB or GLTF, or open an .mforge project.', 'error');
  }
  if (!confirmDiscard()) return;
  await busy('Importing model…', async () => {
    const sources = await toSources(files);
    const data = await importModel(sources);
    adopt({ data, files: sources, sample: false, key: uid('model') });
    state().notify(
      data.skeleton ? `Imported ${data.info.name} with its skeleton. You can animate it right away.` : `Imported ${data.info.name}. Next: open Rig and draw bones.`,
    );
  });
}

export async function openSample(rigged: boolean) {
  if (!confirmDiscard()) return;
  await busy('Building the sample ant…', () => {
    const model = loadSampleModel();
    adopt(model, rigged ? sampleRigFor(model.data) : undefined);
    state().setMode(rigged ? 'animate' : 'rig');
  });
}

/** Starts a new project around a generated diatom. */
export function createDiatom(params: DiatomParams) {
  const { model } = state();
  if (model && !model.diatom && !window.confirm('This replaces your main model with the diatom. To keep your model and add the diatom next to it, press Cancel and use "Add as extra object". Replace the main model?')) return;
  if (!confirmDiscard()) return;
  adopt(makeDiatomModel(params));
}

/** Rebuilds the current diatom after its parameters changed; rig, motion and scene stay. */
export function updateDiatom(params: DiatomParams) {
  state().swapModel(makeDiatomModel(params));
}

export function newProject() {
  if (!confirmDiscard()) return;
  state().replaceProject(null, createDoc(), []);
}

export function saveProject() {
  const { doc, model, assets, setUI, notify } = state();
  try {
    const data = serialiseProject(doc, model, assets, engine?.weights ?? null);
    const name = (doc.render.filename || 'project').replace(/[^\w\- ]+/g, '_');
    downloadBlob(new Blob([data.slice()], { type: 'application/zip' }), name + PROJECT_EXTENSION);
    setUI({ dirty: false });
    notify('Project saved to your downloads.');
  } catch (err) {
    notify(`Saving failed: ${message(err)}`, 'error');
  }
}

export async function openProject(file: File) {
  if (!confirmDiscard()) return;
  await busy('Opening project…', async () => {
    const project = await parseProject(new Uint8Array(await file.arrayBuffer()));
    queueWeights(project.weights);
    state().replaceProject(project.model, project.doc, project.assets);
    state().notify(`Opened ${file.name}.`);
  });
}

export async function addAssets(files: File[]) {
  const images = files.filter((f) => /\.(png|jpe?g|webp|svg)$/i.test(f.name));
  const model = files.find((f) => MODEL_EXTENSIONS.includes(extension(f.name)));
  await busy('Adding to the library…', async () => {
    const { addAsset, notify } = state();
    const added: Asset[] = [];
    if (model) {
      const sources = await toSources(files);
      await importModel(sources);
      added.push({ id: uid('asset'), name: model.name, kind: 'model', files: sources });
    } else {
      for (const image of images) added.push({ id: uid('asset'), name: image.name, kind: 'image', files: await toSources([image]) });
    }
    if (!added.length) return notify('Add a 3D model (STL, OBJ, GLB, GLTF) or a PNG, JPEG or WebP image.', 'warn');
    added.forEach(addAsset);
    // Pictures go straight into the scene as objects, like the built-in arrows.
    const pics = added.filter((a) => a.kind === 'image');
    if (pics.length) state().edit((d) => ({ props: [...d.props, ...pics.map((a, i) => ({ id: uid('prop'), assetId: a.id, position: [i * 1.2, 0, 0] as [number, number, number], rotationY: 0, scale: 1 }))] }));
    notify(`Added ${added.length} item(s) to the library.`);
  });
}
