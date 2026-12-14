/**
 * Builds the "10 000 ants vs. 100 soldiers" project from three GLB files and renders it.
 *   node e2e/battle.mjs ant.glb soldier.glb napoleon.glb [frame times… | video | frames width height]
 * Needs `npm run dev` and Google Chrome.
 */
import { chromium } from 'playwright-core';
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'e2e', 'out');
const tmp = path.join(root, 'public', '_battle');
mkdirSync(out, { recursive: true });
mkdirSync(tmp, { recursive: true });
const [ant, soldier, napoleon, ...what] = process.argv.slice(2);
[['ant', ant], ['soldier', soldier], ['napoleon', napoleon]].forEach(([n, f]) => copyFileSync(f, path.join(tmp, `${n}.glb`)));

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
    const { battleDoc } = await import('/src/battle/defaults.ts');
    const assets = [];
    for (const name of ['ant', 'soldier', 'napoleon']) {
      const data = new Uint8Array(await (await fetch(`/_battle/${name}.glb`)).arrayBuffer());
      assets.push({ id: `battle_${name}`, name: `${name}.glb`, kind: 'model', files: [{ name: `${name}.glb`, data }] });
    }
    const zip = serialiseProject(battleDoc({ ant: 'battle_ant', soldier: 'battle_soldier', general: 'battle_napoleon' }), null, assets, null);
    let s = '';
    for (let i = 0; i < zip.length; i += 32768) s += String.fromCharCode(...zip.subarray(i, i + 32768));
    return btoa(s);
  });
  const project = path.join(out, '10000-hangya-vs-100-katona.mforge');
  writeFileSync(project, Buffer.from(bytes, 'base64'));
  await page.locator('input[type=file]').first().setInputFiles(project);
  await page.waitForFunction(() => window.__mf.store.getState().doc.battle && !window.__mf.store.getState().ui.busy);
  await page.evaluate(() => window.__mf.engine.ready());

  if (what[0] === 'frames') {
    // Resumable JPEG sequence: `frames 1080 1920`, for machines without a fast video encoder.
    const [width, height] = [Number(what[1] ?? 1080), Number(what[2] ?? 1920)];
    const dir = path.join(out, `frames-${width}`);
    mkdirSync(dir, { recursive: true });
    await page.evaluate(([w, h]) => window.__mf.engine.beginExport(w, h), [width, height]);
    const started = Date.now();
    let done = 0;
    for (let i = 0; i < 750; i++) {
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
      a.download = 'battle.mp4';
      window.__download = a;
      return r.blob.size;
    });
    const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.__download.click())]);
    await download.saveAs(path.join(out, '10000-hangya-vs-100-katona.mp4'));
    console.log('video', size, 'bytes in', (Date.now() - t0) / 1000, 's');
  } else {
    for (const time of what.map(Number)) {
      const started = Date.now();
      const url = await page.evaluate((t) => {
        const e = window.__mf.engine;
        e.beginExport(540, 960);
        const u = e.renderFrame(t).toDataURL('image/png');
        e.endExport();
        return u;
      }, time);
      writeFileSync(path.join(out, `battle-${time}.png`), Buffer.from(url.split(',')[1], 'base64'));
      console.log('frame', time, (Date.now() - started) / 1000, 's');
    }
  }
} finally {
  await browser.close();
  rmSync(tmp, { recursive: true, force: true });
}
