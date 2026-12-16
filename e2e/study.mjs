/**
 * Builds the candle-lit study project from two GLB files and renders it.
 *   node e2e/study.mjs candle_holder.glb napoleon.glb [frame times… | video | frames width height]
 * Needs `npm run dev` and Google Chrome.
 */
import { chromium } from 'playwright-core';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'e2e', 'out');
const tmp = path.join(root, 'public', '_study');
mkdirSync(out, { recursive: true });
mkdirSync(tmp, { recursive: true });
const [candle, napoleon, ...what] = process.argv.slice(2);
[['candle', candle], ['napoleon', napoleon]].forEach(([n, f]) => copyFileSync(f, path.join(tmp, `${n}.glb`)));

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
page.setDefaultTimeout(0);
page.on('pageerror', (e) => console.log('PAGE', e.stack));
page.on('console', (m) => (m.type() === 'error' || m.text().startsWith('#')) && console.log(m.text().slice(0, 1500)));

try {
  await page.goto(process.env.APP_URL ?? 'http://localhost:5173/');
  await page.waitForFunction(() => window.__mf?.engine);
  // Build the .mforge, then open it the way a user would.
  const bytes = await page.evaluate(async () => {
    const { serialiseProject } = await import('/src/project/files.ts');
    const { studyDoc } = await import('/src/study/defaults.ts');
    const assets = [];
    for (const name of ['candle', 'napoleon']) {
      const data = new Uint8Array(await (await fetch(`/_study/${name}.glb`)).arrayBuffer());
      assets.push({ id: `study_${name}`, name: `${name}.glb`, kind: 'model', files: [{ name: `${name}.glb`, data }] });
    }
    const zip = serialiseProject(studyDoc({ candle: 'study_candle', general: 'study_napoleon' }), null, assets, null);
    let s = '';
    for (let i = 0; i < zip.length; i += 32768) s += String.fromCharCode(...zip.subarray(i, i + 32768));
    return btoa(s);
  });
  const project = path.join(out, 'napoleon-iroasztal.mforge');
  writeFileSync(project, Buffer.from(bytes, 'base64'));
  await page.locator('input[type=file]').first().setInputFiles(project);
  await page.waitForFunction(() => window.__mf.store.getState().doc.study && !window.__mf.store.getState().ui.busy);
  await page.evaluate(() => window.__mf.engine.ready());

  if (process.env.PICK) {
    // Real UI path: camera tab, "pick focus", click on the canvas, check the camera key at the playhead.
    await page.evaluate(() => { const st = window.__mf.store; st.getState().setMode('camera'); st.getState().setUI({ time: 3 }); });
    await page.getByText('Pick focus point').click();
    const box = await page.locator('canvas').first().boundingBox();
    const [fx, fy] = process.env.PICK.split(',').map(Number);
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    const res = await page.evaluate(() => { const d = window.__mf.store.getState().doc; return { pick: window.__mf.store.getState().ui.pickFocus, keys: d.animation.cameraKeys.map((k) => [k.time, k.focus]) }; });
    console.log('PICKED', JSON.stringify(res));
  }
  if (process.env.DBG) await page.evaluate((d) => { window.__dbg = JSON.parse(d); }, process.env.DBG);
  if (process.env.CAM) {
    const c = process.env.CAM.split(',').map(Number);
    await page.evaluate((c) => {
      const st = window.__mf.store, d = st.getState().doc;
      const k = { id: 'x', time: 0, position: c.slice(0, 3), target: c.slice(3, 6), fov: c[6], ease: 'bezier', bezier: [0.3, 0.08, 0.7, 0.92] };
      st.setState({ doc: { ...d, animation: { ...d.animation, cameraKeys: [k, { ...k, id: 'y', time: 16 }] } } });
    }, c);
  }
  if (what[0] === 'frames') {
    // Resumable JPEG sequence: `frames 1080 1920`, for machines without a fast video encoder.
    const [width, height] = [Number(what[1] ?? 1920), Number(what[2] ?? 1080)];
    const dir = path.join(out, `frames-${width}`);
    mkdirSync(dir, { recursive: true });
    await page.evaluate(([w, h]) => window.__mf.engine.beginExport(w, h), [width, height]);
    const started = Date.now();
    let done = 0;
    for (let i = 0; i < 480; i++) {
      const file = path.join(dir, `${String(i).padStart(4, '0')}.jpg`);
      if (existsSync(file)) continue;
      const url = await page.evaluate((t) => window.__mf.engine.renderFrame(t).toDataURL('image/jpeg', 0.93), i / 30);
      writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
      if (++done % 10 === 1) console.log(`frame ${i}: ${((Date.now() - started) / 1000 / done).toFixed(1)} s each`);
    }
  } else if (what[0] === 'video') {
    const t0 = Date.now();
    const size = await page.evaluate(async () => {
      const { exportVideo } = await import('/src/export/exporter.ts');
      const r = await exportVideo(window.__mf.engine, window.__mf.store.getState().doc.render,
        (p) => p.frame % 50 === 0 && console.log(`# frame ${p.frame}/${p.total}`), new AbortController().signal);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.blob);
      a.download = 'study.mp4';
      window.__download = a;
      return r.blob.size;
    });
    const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__download.click())]);
    await download.saveAs(path.join(out, 'napoleon-iroasztal.mp4'));
    console.log('video', size, 'bytes in', (Date.now() - t0) / 1000, 's');
  } else {
    for (const time of what.map(Number)) {
      const started = Date.now();
      const url = await page.evaluate((t) => {
        const e = window.__mf.engine;
        e.beginExport(960, 540);
        const u = e.renderFrame(t).toDataURL('image/png');
        e.endExport();
        return u;
      }, time);
      writeFileSync(path.join(out, `study-${time}.png`), Buffer.from(url.split(',')[1], 'base64'));
      console.log('frame', time, (Date.now() - started) / 1000, 's');
    }
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
