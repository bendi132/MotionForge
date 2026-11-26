/**
 * End-to-end test of the essential workflow in a real browser.
 * Start `npm run dev` first. Needs Google Chrome or Chromium; ffprobe is used when available.
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(out, { recursive: true });
const URL_ = process.env.APP_URL ?? 'http://localhost:5173/';
const executablePath = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';

const browser = await chromium.launch({
  executablePath,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 860 }, acceptDownloads: true });
page.setDefaultTimeout(120000);
const errors = [];
page.on('pageerror', (e) => errors.push(e.stack));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());

let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};
const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`) });
const get = (fn, arg) => page.evaluate(fn, arg);
const idle = () => page.waitForFunction(() => {
  const m = window.__mf;
  const s = m.store.getState();
  return !s.ui.busy && !s.ui.skinning && (!s.model || (m.engine.weights && !m.engine.model.busy));
});
const frame = () => page.waitForTimeout(900);
const nav = (name) => page.locator('nav.sidebar button', { hasText: name }).click();
/** Screen position of a model-space point. */
const project = (p) => get((p) => {
  const e = window.__mf.engine;
  const v = e.camera.position.clone().set(...p).applyMatrix4(e.modelRoot.matrix).project(e.camera);
  const r = e.renderer.domElement.getBoundingClientRect();
  return [((v.x + 1) / 2) * r.width + r.left, ((1 - v.y) / 2) * r.height + r.top];
}, p);
const drag = async (a, b) => {
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 });
  await page.mouse.move(...b, { steps: 4 });
  await page.mouse.up();
};
/** Largest distance any skinned vertex is from its rest position. */
const deformation = () => get(() => {
  const e = window.__mf.engine;
  e.model.updateBounds();
  let max = 0;
  const v = e.camera.position.clone(), r = v.clone();
  for (const mesh of e.model.meshes) {
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      r.fromBufferAttribute(p, i);
      mesh.applyBoneTransform(i, v.copy(r));
      max = Math.max(max, v.distanceTo(r));
    }
  }
  return max;
});

await page.goto(URL_, { waitUntil: 'networkidle' });
await shot('01-start');

// 1. Import a real STL file: an arm-like bar built as a closed binary STL.
function barStl() {
  const tris = [];
  const ring = (x) => Array.from({ length: 12 }, (_, k) => {
    const a = (k / 12) * Math.PI * 2;
    return [x, 2 + Math.cos(a) * 2, Math.sin(a) * 2];
  });
  const n = 40;
  for (let i = 0; i < n; i++) {
    const a = ring((i / n) * 40 - 20), b = ring(((i + 1) / n) * 40 - 20);
    for (let k = 0; k < 12; k++) {
      const m = (k + 1) % 12;
      tris.push([a[k], a[m], b[k]], [a[m], b[m], b[k]]);
    }
  }
  const a = ring(-20), b = ring(20);
  for (let k = 0; k < 12; k++) {
    const m = (k + 1) % 12;
    tris.push([[-20, 2, 0], a[m], a[k]], [[20, 2, 0], b[k], b[m]]);
  }
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => t.flat().forEach((v, j) => buf.writeFloatLE(v, 84 + i * 50 + 12 + j * 4)));
  return buf;
}
const stl = path.join(out, 'bar.stl');
writeFileSync(stl, barStl());
await page.locator('.topbar input[type=file]').first().setInputFiles(stl);
await page.waitForFunction(() => window.__mf.store.getState().model);
await idle();
const info = await get(() => window.__mf.store.getState().model.data.info);
check('STL import', info.triangles === 984 && Math.abs(info.dimensions[0] - 40) < 0.01, JSON.stringify(info.dimensions));

// 2. Draw bones with the mouse.
await nav('Rig');
await get(() => window.__mf.engine.setView('side'));
await frame();
const y = 0.1;
await drag(await project([-0.95, y, 0]), await project([0, y, 0]));
await idle();
await frame();
// Second bone starts on the end dot of the first.
await drag(await project((await get(() => window.__mf.store.getState().doc.rig.bones[0].tail))), await project([0.95, y, 0]));
await idle();
let bones = await get(() => window.__mf.store.getState().doc.rig.bones);
check('Draw two connected bones', bones.length === 2 && bones[1].parentId === bones[0].id, `${bones.length} bones`);
check('Joints sit inside the model', Math.abs(bones[0].head[2]) < 0.04, `z=${bones[0]?.head[2]?.toFixed(3)}`);
const weights = await get(() => {
  const w = window.__mf.engine.weights;
  let bad = 0, used = new Set();
  for (let i = 0; i < w.weights.length; i += 4) {
    const s = w.weights[i] + w.weights[i + 1] + w.weights[i + 2] + w.weights[i + 3];
    if (Math.abs(s - 1) > 1e-4) bad++;
    for (let k = 0; k < 4; k++) if (w.weights[i + k] > 0.9) used.add(w.indices[i + k]);
  }
  return { bad, used: used.size };
});
check('Automatic weights are normalised and use both bones', weights.bad === 0 && weights.used === 2, JSON.stringify(weights));
await shot('02-rig');

// 3. Animate: key, move playhead, drag the bone end, key.
await nav('Animate');
await frame();
await page.getByRole('button', { name: 'Add keyframe' }).click();
const lanes = await page.locator('.lanes').boundingBox();
await page.mouse.click(lanes.x + lanes.width * 0.5, lanes.y + 8);
await frame();
const end = await project(bones[1].tail);
await drag(end, [end[0] - 80, end[1] - 150]);
await frame();
check('Dragging a bone end deforms the mesh', (await deformation()) > 0.1, (await deformation()).toFixed(3));
await page.getByRole('button', { name: 'Add keyframe' }).click();
await frame();
await shot('03-posed');
const keys = await get(() => Object.values(window.__mf.store.getState().doc.animation.tracks).map((k) => k.map((x) => +x.time.toFixed(2))));
check('Two keyframes per bone', keys.length === 2 && keys.every((k) => k.join() === '0,2'), JSON.stringify(keys));
const at = async (t) => {
  await get((t) => window.__mf.store.getState().setTime(t), t);
  await frame();
  return deformation();
};
const d0 = await at(0), d1 = await at(1), d2 = await at(2), d3 = await at(3);
check('Interpolates and loops smoothly', d0 < 0.01 && d1 > 0.02 && d1 < d2 && d3 > 0.02 && d3 < d2, [d0, d1, d2, d3].map((v) => v.toFixed(3)).join(' '));

// Drag a keyframe on the timeline.
const key = await page.locator('.lane').first().locator('.key').nth(1).boundingBox();
await drag([key.x + 5, key.y + 5], [lanes.x + lanes.width * 0.625, key.y + 5]);
const moved = await get(() => Object.values(window.__mf.store.getState().doc.animation.tracks)[0].map((x) => +x.time.toFixed(2)));
check('Keyframes can be dragged', Math.abs(moved[1] - 2.5) < 0.1, moved.join());
await page.keyboard.press('Control+z');
const undone = await get(() => Object.values(window.__mf.store.getState().doc.animation.tracks)[0].map((x) => +x.time.toFixed(2)));
await page.keyboard.press('Control+y');
const redone = await get(() => Object.values(window.__mf.store.getState().doc.animation.tracks)[0].map((x) => +x.time.toFixed(2)));
check('Undo and redo', undone[1] === 2 && redone[1] === moved[1], `${undone} / ${redone}`);

// 4. Export MP4 through the dialog.
// A plain studio scene keeps this quick on machines without a graphics card.
await nav('Scene');
await page.locator('.swatches button', { hasText: 'Dark studio' }).click();
await get(() => window.__mf.store.getState().edit((d) => ({ render: { ...d.render, resolution: '720p', fps: 24, duration: 2, filename: 'e2e-bar' } })));
await page.getByRole('button', { name: 'Export MP4' }).click();
await page.getByText(/Encoder:/).waitFor();
const encoderText = await page.getByText(/Encoder:/).innerText();
const started = Date.now();
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 400000 }),
  page.getByRole('button', { name: 'Render and export' }).click(),
]);
const mp4 = path.join(out, 'e2e-bar.mp4');
await download.saveAs(mp4);
console.log('      ', encoderText, `export took ${((Date.now() - started) / 1000).toFixed(1)} s`);
function probe(file) {
  try {
    const json = execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames,avg_frame_rate:format=duration,format_name', '-of', 'json', file]).toString();
    const p = JSON.parse(json);
    return { ...p.streams[0], ...p.format };
  } catch (e) {
    return { error: String(e) };
  }
}
const p = probe(mp4);
check('Exported file is a real H.264 MP4', p.codec_name === 'h264' && p.width === 1280 && p.height === 720 && +p.nb_read_frames === 48 && p.format_name.includes('mp4'), JSON.stringify(p));
await shot('04-export');
await page.locator('.modal header button').click();

// 5. Software encoder fallback and cancellation.
const fallback = await get(async () => {
  const { exportVideo } = await import('/src/export/exporter.ts');
  const s = window.__mf.store.getState().doc.render;
  const r = await exportVideo(window.__mf.engine, { ...s, duration: 0.5 }, () => {}, new AbortController().signal, 'wasm');
  return { data: Array.from(new Uint8Array(await r.blob.arrayBuffer())), encoder: r.encoder };
});
const wasmFile = path.join(out, 'e2e-wasm.mp4');
writeFileSync(wasmFile, Buffer.from(fallback.data));
const w = probe(wasmFile);
check('Software encoder fallback makes an H.264 MP4', fallback.encoder === 'wasm' && w.codec_name === 'h264' && +w.nb_read_frames === 12, JSON.stringify(w));
const cancelled = await get(async () => {
  const { exportVideo } = await import('/src/export/exporter.ts');
  const abort = new AbortController();
  try {
    await exportVideo(window.__mf.engine, window.__mf.store.getState().doc.render, (p) => p.frame === 3 && abort.abort(), abort.signal);
    return 'finished';
  } catch (e) {
    return e.message;
  }
});
check('Export can be cancelled', cancelled === 'Export cancelled.', cancelled);

// 6. Save and reopen.
const [saved] = await Promise.all([page.waitForEvent('download'), page.getByTitle('Save project (Ctrl+S)').click()]);
const project_ = path.join(out, 'e2e.mforge');
await saved.saveAs(project_);
const snapshot = () => get(() => {
  const s = window.__mf.store.getState();
  return JSON.stringify([s.doc.rig, s.doc.animation, s.doc.skin, s.doc.environment, s.doc.render, s.model.data.info, Array.from(window.__mf.engine.weights.weights.slice(0, 200))]);
});
const before = await snapshot();
await page.reload({ waitUntil: 'networkidle' });
await page.locator('.topbar input[type=file]').nth(1).setInputFiles(project_);
await page.waitForFunction(() => window.__mf.store.getState().model);
await idle();
await frame();
check('Project reopens identically', (await snapshot()) === before, `${statSync(project_).size} bytes`);

// 7. The defining use case: rigged ant walking across moss.
await nav('Model');
await page.getByRole('button', { name: 'Sample ant (rigged)' }).click();
await page.waitForFunction(() => window.__mf.store.getState().model?.sample);
await idle();
await nav('Animate');
await page.getByRole('button', { name: 'Walk', exact: true }).click();
await get(() => window.__mf.store.getState().setUI({ playing: false }));
const gait = await get(async () => {
  const { samplePose } = await import('/src/animation/interpolate.ts');
  const { computeDeltas, v3 } = await import('/src/rig/skeleton.ts');
  const { legChains } = await import('/src/animation/gait.ts');
  const s = window.__mf.store.getState();
  const { doc } = s;
  const legs = legChains(doc.rig);
  let lowest = 9, highest = -9, planted = 9;
  for (let i = 0; i < 80; i++) {
    const t = (i / 80) * doc.animation.duration;
    const d = computeDeltas(doc.rig.bones, samplePose(doc.animation, t));
    let down = 0;
    for (const l of legs) {
      const tip = l.chain.at(-1);
      const h = v3(tip.tail).applyMatrix4(d.get(tip.id)).y - tip.tail[1];
      lowest = Math.min(lowest, h);
      highest = Math.max(highest, h);
      if (h < 0.025) down++;
    }
    planted = Math.min(planted, down);
  }
  return { legs: legs.length, lowest, highest, planted, travel: doc.animation.travel };
});
check('Tripod gait: six legs, feet lift, at least three stay down', gait.legs === 6 && gait.highest > 0.06 && gait.lowest > -0.05 && gait.planted >= 3, JSON.stringify(gait));
await nav('Camera');
await page.getByRole('button', { name: 'Auto Camera' }).click();
for (const [i, t] of [0.3, 0.8].entries()) {
  await get((t) => window.__mf.store.getState().setTime(t), t);
  await frame();
  await shot(`05-walk-${i}`);
}
await page.getByRole('button', { name: 'Preview' }).click();
await page.waitForTimeout(1500);
await shot('06-preview');
await page.keyboard.press('Escape');
await get(() => window.__mf.store.getState().edit((d) => ({ render: { ...d.render, resolution: '720p', fps: 24, duration: 1 } })));
const antData = await get(async () => {
  const { exportVideo } = await import('/src/export/exporter.ts');
  const r = await exportVideo(window.__mf.engine, window.__mf.store.getState().doc.render, () => {}, new AbortController().signal);
  return Array.from(new Uint8Array(await r.blob.arrayBuffer()));
});
const antFile = path.join(out, 'ant-walk.mp4');
writeFileSync(antFile, Buffer.from(antData));
check('Ant walk exports', +probe(antFile).nb_read_frames === 24, `${statSync(antFile).size} bytes`);

// 8. Every preset, environment and assistant request runs.
for (const name of ['Run', 'Crawl', 'Idle', 'Turn', 'Jump', 'Mechanical']) {
  await nav('Animate');
  await page.getByRole('button', { name, exact: true }).click();
  const n = await get(() => Object.keys(window.__mf.store.getState().doc.animation.tracks).length);
  check(`Preset ${name}`, n > 0, `${n} tracks`);
}
await get(() => window.__mf.store.getState().setUI({ playing: false }));
await nav('Scene');
const count = await page.locator('.swatches button').count();
for (let i = 0; i < count; i++) {
  await page.locator('.swatches button').nth(i).click();
  await page.waitForTimeout(1400);
  await shot(`07-env-${i}`);
}
check('All environments render', count === 10 && !errors.length, `${count}`);
await nav('Assistant');
await page.locator('textarea').fill('Make the ant walk slowly across the moss for 6 seconds and make the camera follow it');
await page.getByRole('button', { name: 'Plan it' }).click();
await page.getByRole('button', { name: 'Apply' }).click();
const asked = await get(() => { const d = window.__mf.store.getState().doc; return [d.environment.preset, d.animation.duration, d.camera.mode, d.animation.travel.enabled]; });
check('Offline assistant', asked.join() === 'forest,6,track,true', asked.join());
await get(() => window.__mf.store.getState().setUI({ playing: false }));

// 9. OBJ with MTL, and a skinned, animated GLB.
await get(() => window.__mf.store.getState().setUI({ dirty: false }));
const obj = path.join(out, 'tri.obj');
const mtl = path.join(out, 'tri.mtl');
writeFileSync(obj, 'mtllib tri.mtl\nv 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nusemtl red\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n');
writeFileSync(mtl, 'newmtl red\nKd 1 0 0\nmap_Kd missing.png\n');
await page.locator('.topbar input[type=file]').first().setInputFiles([obj, mtl]);
await page.waitForFunction(() => window.__mf.store.getState().model?.data.info.name === 'tri.obj');
const objResult = await get(() => { const m = window.__mf.store.getState().model.data; return [m.materials[0].name, m.materials[0].color.getHexString(), m.warnings.join()]; });
check('OBJ + MTL, missing texture tolerated', objResult[0] === 'red' && objResult[1] === 'ff0000' && /missing\.png/.test(objResult[2]), objResult.join(' | '));

const glb = await get(async () => {
  const T = await import('/node_modules/three/build/three.module.js');
  const { GLTFExporter } = await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
  const g = new T.CylinderGeometry(0.2, 0.2, 2, 12, 20).translate(0, 1, 0);
  const n = g.getAttribute('position').count;
  const si = [], sw = [];
  for (let i = 0; i < n; i++) {
    const upper = g.getAttribute('position').getY(i) > 1;
    si.push(upper ? 1 : 0, 0, 0, 0);
    sw.push(1, 0, 0, 0);
  }
  g.setAttribute('skinIndex', new T.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new T.Float32BufferAttribute(sw, 4));
  const a = new T.Bone(), b = new T.Bone();
  a.name = 'lower'; b.name = 'upper'; b.position.y = 1; a.add(b);
  const mesh = new T.SkinnedMesh(g, new T.MeshStandardMaterial({ color: 0x00ff00 }));
  mesh.add(a);
  const scene = new T.Scene(); scene.add(mesh); scene.updateMatrixWorld(true);
  mesh.bind(new T.Skeleton([a, b]));
  const q = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 0, 1), Math.PI / 2);
  const clip = new T.AnimationClip('bend', 1, [new T.QuaternionKeyframeTrack('upper.quaternion', [0, 1], [0, 0, 0, 1, q.x, q.y, q.z, q.w])]);
  const data = await new GLTFExporter().parseAsync(scene, { binary: true, animations: [clip] });
  return Array.from(new Uint8Array(data));
});
const glbFile = path.join(out, 'bend.glb');
writeFileSync(glbFile, Buffer.from(glb));
await get(() => window.__mf.store.getState().setUI({ dirty: false }));
await page.locator('.topbar input[type=file]').first().setInputFiles(glbFile);
await page.waitForFunction(() => window.__mf.store.getState().model?.data.info.name === 'bend.glb');
await idle();
await nav('Animate');
await get(() => window.__mf.store.getState().edit((d) => ({ animation: { ...d.animation, loop: false } })));
const bend0 = await at(0), bend1 = await at(1);
check('GLB skeleton, weights and animation preserved', bend0 < 0.02 && bend1 > 0.8, `${bend0.toFixed(3)} → ${bend1.toFixed(3)}`);
await shot('08-glb');

// 10. A broken file produces a message, not a crash.
const broken = path.join(out, 'broken.glb');
writeFileSync(broken, 'not a model');
await get(() => window.__mf.store.getState().setUI({ dirty: false }));
const expected = errors.length;
await page.locator('.topbar input[type=file]').first().setInputFiles(broken);
await page.locator('.notice.error').waitFor();
check('Invalid file is reported', await get(() => window.__mf.store.getState().model.data.info.name === 'bend.glb'));
errors.length = expected;

check('No page errors', errors.length === 0, errors.slice(0, 5).join('\n'));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
