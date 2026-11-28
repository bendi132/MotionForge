import { chromium } from 'playwright-core';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
const page = await b.newPage({ viewport: { width: 1300, height: 800 } });
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('dialog', d => d.accept());
await page.goto('http://localhost:5173/', { waitUntil: 'networkidle' });
await page.locator('nav.sidebar button', { hasText: 'Diatom' }).click();
await page.getByRole('button', { name: /Create this diatom/ }).click();
await page.waitForTimeout(2000);
await page.locator('nav.sidebar button', { hasText: 'Scene' }).click();
await page.locator('.swatches button', { hasText: 'Microscope' }).click();
await page.waitForTimeout(1500);
await page.locator('nav.sidebar button', { hasText: 'Assets' }).click();
await page.getByText('Oscillatoria group (6)').locator('..').getByRole('button', { name: 'Add to scene' }).click();
await page.getByText('Merismopedia colony').first().locator('..').getByRole('button', { name: 'Add to scene' }).click();
await page.evaluate(() => window.__mf.store.getState().edit((d) => ({
  model: { ...d.model, scale: 2 },
  props: d.props.map((p, i) => i === 1 ? { ...p, position: [-9, 0, -8] } : p),
})));
const y = async (t) => { await page.evaluate((t) => window.__mf.store.getState().setTime(t), t); await page.waitForTimeout(600); return page.evaluate(() => ({ lift: +window.__mf.engine.modelRoot.matrix.elements[13].toFixed(3), x: +window.__mf.engine.propRoot.children[0].children[0].position.x.toFixed(2), x2: +window.__mf.engine.propRoot.children[0].children[1].position.x.toFixed(2), rotY: +window.__mf.engine.propRoot.children[0].children[0].rotation.y.toFixed(3) })); };
console.log('t0', await y(0)); console.log('t3', await y(3));
await page.screenshot({ path: 'e2e/out/bio.png' });
await page.evaluate(() => window.__mf.store.getState().edit((d) => ({ camera: { ...d.camera, position: [-9, 9, -7.7], target: [-9, 0, -8] } })));
await page.waitForTimeout(1500);
await page.screenshot({ path: 'e2e/out/bio2.png' });
console.log('fatal', await page.getByText('Something went wrong').count(), 'errors', errs.length, errs.slice(0,2));
await b.close();
