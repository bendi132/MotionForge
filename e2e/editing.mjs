/**
 * Browser test of the editing tools, plus an export from the production build.
 * Start `npm run dev` (port 5173) and `npm run build && npm run preview` (port 4173) first.
 */
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync, crc32 } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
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
const get = (fn, arg) => page.evaluate(fn, arg);
const doc = () => get(() => window.__mf.store.getState().doc);
const idle = () => page.waitForFunction(() => {
  const m = window.__mf, s = m.store.getState();
  return !s.ui.busy && !s.ui.skinning && (!s.model || (m.engine.weights && !m.engine.model.busy));
});
const frame = () => page.waitForTimeout(900);
const nav = (name) => page.locator('nav.sidebar button', { hasText: name }).click();
const project = (p) => get((p) => {
  const e = window.__mf.engine;
  const v = e.camera.position.clone().set(...p).applyMatrix4(e.modelRoot.matrix).project(e.camera);
  const r = e.renderer.domElement.getBoundingClientRect();
  return [((v.x + 1) / 2) * r.width + r.left, ((1 - v.y) / 2) * r.height + r.top];
}, p);

await page.goto(process.env.APP_URL ?? 'http://localhost:5173/', { waitUntil: 'networkidle' });
await nav('Scene');
await page.locator('.swatches button', { hasText: 'Dark studio' }).click();
await nav('Model');
await page.getByRole('button', { name: 'Without bones' }).click();
await page.waitForFunction(() => window.__mf.store.getState().model);
await idle();
await get(() => window.__mf.engine.setView('top'));
await frame();

// Body bone, then a mirrored leg drawn as a chain.
const rig = await get(async () => {
  const { sampleRigFor } = await import('/src/project/files.ts');
  return sampleRigFor(window.__mf.store.getState().model.data);
});
const byName = (n) => rig.bones.find((b) => b.name === n);
const click = async (p) => page.mouse.click(...(await project(p)));
await click(byName('Thorax').head);
await click(byName('Thorax').tail);
await idle();
await page.getByRole('button', { name: 'Chain', exact: true }).click();
await page.getByText('Symmetry: draw both sides').click();
const leg = ['Coxa', 'Femur', 'Tibia', 'Tarsus'].map((s) => byName(`Middle ${s} L`));
await click(leg[0].head);
for (const b of leg) {
  await page.waitForTimeout(250);
  await click(b.tail);
}
await page.keyboard.press('Escape');
await idle();
let d = await doc();
const lefts = d.rig.bones.filter((b) => / L$/.test(b.name));
check('Chain tool with symmetry builds both legs', d.rig.bones.length === 9 && lefts.length === 4, d.rig.bones.map((b) => b.name).join(', '));
const parents = lefts.map((b) => d.rig.bones.find((p) => p.id === b.parentId)?.name);
check('Chain is connected to the body', parents[0] === 'Bone 1' && parents.slice(1).every((n, i) => n === lefts[i].name), parents.join(' | '));
await page.screenshot({ path: path.join(out, '09-chain.png') });

// Weight painting.
await get(() => window.__mf.store.getState().setUI({ selectedBone: window.__mf.store.getState().doc.rig.bones[0].id }));
await page.getByRole('button', { name: 'Paint', exact: true }).click();
const spot = await project([0, byName('Thorax').head[1], 0]);
await page.mouse.move(...spot);
await page.mouse.down();
await page.mouse.move(spot[0] + 5, spot[1] + 30, { steps: 5 });
await page.mouse.up();
await idle();
check('Weight painting adds corrections', (await doc()).skin.paint.length > 0, `${(await doc()).skin.paint.length} strokes`);
await page.screenshot({ path: path.join(out, '10-weights.png') });
await get(() => window.__mf.store.getState().undo());
check('A paint stroke is one undo step', (await doc()).skin.paint.length === 0);

// Rotation gizmo.
await nav('Animate');
await get(() => {
  const s = window.__mf.store.getState();
  s.setUI({ selectedBone: s.doc.rig.bones.find((b) => b.name.endsWith(' L')).id });
  window.__mf.engine.setView('threeQuarter');
});
await frame();
const origin = await project((await get(() => {
  const s = window.__mf.store.getState();
  return s.doc.rig.bones.find((b) => b.id === s.ui.selectedBone).head;
})));
let grabbed = null;
for (let r = 25; r < 140 && !grabbed; r += 4) {
  for (let a = 0; a < 6.28 && !grabbed; a += 0.5) {
    const p = [origin[0] + Math.cos(a) * r, origin[1] + Math.sin(a) * r];
    await page.mouse.move(...p);
    if (await get(() => !!window.__mf.engine.gizmo.axis)) grabbed = p;
  }
}
if (grabbed) {
  await page.mouse.down();
  await page.mouse.move(grabbed[0] + 40, grabbed[1] + 40, { steps: 6 });
  await page.mouse.up();
}
const edits = await get(() => Object.values(window.__mf.store.getState().ui.edits));
check('Rotation rings turn the selected bone', !!grabbed && edits.length === 1 && Math.abs(edits[0].r[3]) < 0.9999, JSON.stringify(edits[0]?.r));

// Rigid mode, camera keyframes, own assets.
await nav('Rig');
await page.getByLabel('Method').selectOption('rigid');
await idle();
check('Rigid parts mode gives full weights', await get(() => window.__mf.engine.weights.weights.every((w) => w === 0 || w === 1)));
await nav('Camera');
await page.getByRole('button', { name: 'Add camera keyframe' }).click();
await get(() => window.__mf.store.getState().setTime(2));
await page.getByRole('button', { name: 'Top', exact: true }).click();
await page.getByRole('button', { name: 'Add camera keyframe' }).click();
const mid = await get(async () => {
  const { cameraAt } = await import('/src/scene/camera.ts');
  const s = window.__mf.store.getState();
  return [0, 1, 2].map((t) => cameraAt(s.doc, window.__mf.engine.bounds, t).position.y);
});
check('Camera keyframes interpolate', mid[0] < mid[1] && mid[1] < mid[2], mid.map((v) => v.toFixed(2)).join(' '));
await page.getByRole('button', { name: 'Cinematic tracking shot' }).click();
check('Cinematic shot creates camera keys', (await doc()).animation.cameraKeys.length === 7);

const png = (() => {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const b = Buffer.alloc(8 + body.length);
    b.writeUInt32BE(data.length, 0);
    body.copy(b, 4);
    b.writeUInt32BE(crc32(body), 4 + body.length);
    return b;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(8, 0);
  head.writeUInt32BE(8, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const raw = Buffer.concat(Array.from({ length: 8 }, (_, y) => Buffer.from([0, ...Array.from({ length: 8 }, (_, x) => ((x + y) % 2 ? [220, 80, 40] : [40, 60, 200])).flat()])));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
})();
writeFileSync(path.join(out, 'checker.png'), png);
writeFileSync(path.join(out, 'prop.obj'), 'v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n');
await nav('Assets');
await page.locator('.panel input[type=file]').setInputFiles(path.join(out, 'checker.png'));
await page.getByRole('button', { name: 'Ground texture' }).click();
await page.locator('.panel input[type=file]').setInputFiles(path.join(out, 'prop.obj'));
await page.getByRole('button', { name: 'Add to scene' }).click();
await get(() => window.__mf.engine.ready());
await frame();
d = await doc();
check('Own texture and prop are added', !!d.environment.groundTexture && d.props.length === 1);
await page.screenshot({ path: path.join(out, '11-assets.png') });
const roundTrip = await get(async () => {
  const { serialiseProject, parseProject } = await import('/src/project/files.ts');
  const s = window.__mf.store.getState();
  const p = await parseProject(serialiseProject(s.doc, s.model, s.assets, window.__mf.engine.weights));
  return p.assets.length === 2 && JSON.stringify(p.doc) === JSON.stringify(s.doc);
});
check('Assets survive saving and loading', roundTrip);

for (const name of ['Mossy forest floor', 'Underwater', 'Tropical rainforest', 'Abstract cinematic']) {
  await nav('Scene');
  await page.locator('.swatches button', { hasText: name }).click();
  await get(() => window.__mf.store.getState().edit((x) => ({ environment: { ...x.environment, groundTexture: null }, props: [], camera: { ...x.camera, mode: 'free' } })));
  await get(() => window.__mf.engine.setView('threeQuarter'));
  await page.waitForTimeout(2000);
  await page.screenshot({ path: path.join(out, `12-${name.split(' ')[0].toLowerCase()}.png`) });
}
check('No page errors (development)', errors.length === 0, errors.slice(0, 5).join('\n'));

// The production build: worker, both encoders' assets and the export dialog.
errors.length = 0;
await get(() => window.__mf.store.getState().setUI({ dirty: false }));
await page.goto(process.env.PREVIEW_URL ?? 'http://localhost:4173/', { waitUntil: 'networkidle' });
await page.getByRole('button', { name: 'Try the sample ant' }).click();
await page.getByRole('button', { name: 'Walk', exact: true }).click();
await page.getByRole('button', { name: 'Export MP4' }).click();
await page.getByLabel('Resolution').selectOption('720p');
await page.getByLabel('Frames per second').selectOption('24');
await page.getByLabel('Duration (s)').fill('0.5');
await page.getByLabel('Duration (s)').press('Enter');
const [download] = await Promise.all([
  page.waitForEvent('download', { timeout: 300000 }),
  page.getByRole('button', { name: 'Render and export' }).click(),
]);
await download.saveAs(path.join(out, 'production.mp4'));
check('Production build exports an MP4', download.suggestedFilename().endsWith('.mp4'));
check('Software encoder asset is served', await get(async () => {
  const text = await (await fetch(document.querySelector('script[type=module]').src)).text();
  const name = text.match(/h264-mp4-encoder\.web-[\w-]+\.js/)?.[0];
  return !!name && (await fetch(`./assets/${name}`)).ok;
}));
check('No page errors (production)', errors.length === 0, errors.slice(0, 5).join('\n'));
await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
