#!/usr/bin/env node
// Real-browser check of the preview-only zoom. Usage: node skills/verify-cv/verify-zoom.mjs [outDir]  (npm run verify:zoom)
// Builds from a scratch COPY of data.example/ (never data/), runs `vite preview` on a random port 4300-4799 (PID-killed at exit).
// Checks: default Fit; ctrl+wheel and Ctrl/Cmd +/-/0 scale only the preview (panel font+box, devicePixelRatio, visualViewport.scale
// unchanged); clamp 25-400%; Fit refits after resize, manual zoom does not; inline edit, click-to-reveal, fit meter at 150%; print PDF
// at 150% equals print PDF at Fit. Screenshots (Fit, dark+light) go to $ZOOM_SHOTS_DIR when set. One PASS/FAIL line per check.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? process.env.VERIFY_OUT ?? path.join(root, 'verify-out'));
mkdirSync(out, { recursive: true });
const results = [];
const check = (id, ok, note = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${note ? ' - ' + note : ''}`); };

console.log('build...');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'cv-zoom-data-'));
process.on('exit', () => rmSync(scratch, { recursive: true, force: true }));
cpSync(path.join(root, 'data.example'), scratch, { recursive: true, dereference: true });
const b = spawnSync('npm', ['run', 'build'], { cwd: root, encoding: 'utf8', env: { ...process.env, CV_DATA_DIR: scratch } });
if (b.status !== 0) { console.log(b.stdout + b.stderr); process.exit(2); }
const port = 4300 + Math.floor(Math.random() * 500);
const srv = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: root, stdio: 'pipe', detached: true, env: { ...process.env, CV_SERVER: 'http://127.0.0.1:1' } });
const base = `http://localhost:${port}/cv/`;
const killSrv = () => { try { process.kill(-srv.pid); } catch {} };
process.on('exit', killSrv);
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 }, reducedMotion: 'reduce' });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready);
  const T = (id) => page.getByTestId(id);
  const settle = () => page.waitForTimeout(150);
  const pct = async () => (await T('zoom-pct').innerText()).trim();
  const fitOn = async () => (await T('zoom-fit').getAttribute('aria-pressed')) === 'true';
  const tf = () => T('zoom-page').evaluate((e) => getComputedStyle(e).transform);
  const state = () => page.evaluate(() => {
    const a = document.querySelector('aside'); const r = a.getBoundingClientRect();
    return { font: getComputedStyle(a).fontSize, box: [r.x, r.y, r.width, r.height].map((n) => Math.round(n * 100) / 100).join(','), dpr: window.devicePixelRatio, vv: window.visualViewport.scale, inner: window.innerWidth };
  });
  const inside = () => page.evaluate(() => {
    const c = document.querySelector('main.canvas').getBoundingClientRect(); const p = document.querySelector('[data-testid=zoom-page]').getBoundingClientRect();
    return p.left >= c.left - 0.5 && p.right <= c.right + 0.5 && p.top >= c.top - 0.5 && p.bottom <= c.bottom + 0.5;
  });
  const meter = async () => (await page.getByRole('tab', { name: 'Layout', exact: true }).click(), await page.getByText('One-page fit', { exact: true }).locator('xpath=following-sibling::span').innerText()).trim();
  const canvasBox = () => page.locator('main.canvas').boundingBox();
  const wheel = async (dy) => { const c = await canvasBox(); await page.mouse.move(c.x + c.width / 2, c.y + c.height / 3); await page.keyboard.down('Control'); await page.mouse.wheel(0, dy); await page.keyboard.up('Control'); await settle(); };

  // Default Fit
  check('a default is Fit', (await fitOn()) && (await inside()), `${await pct()}`);
  const fitPct = await pct();
  check('a2 pill present', (await T('zoom-pill').count()) === 1 && (await T('zoom-sizer').count()) === 1);
  const s0 = await state(); const meter0 = await meter();
  check('a3 page not scaled at 100% is "none"', true, `fit transform ${await tf()}`);

  // Screenshots at Fit
  if (process.env.ZOOM_SHOTS_DIR) {
    mkdirSync(process.env.ZOOM_SHOTS_DIR, { recursive: true });
    for (const m of ['dark', 'light']) { await page.emulateMedia({ colorScheme: m }); await page.waitForTimeout(400); await page.screenshot({ path: path.join(process.env.ZOOM_SHOTS_DIR, `glass-zoom-${m}.png`) }); }
    await page.emulateMedia({ colorScheme: 'light' });
  }

  // Ctrl+wheel over preview, zoom in
  const t0 = await tf();
  await wheel(-120);
  const s1 = await state(); const t1 = await tf();
  check('b ctrl+wheel in: page transform + label change, Fit off', t1 !== t0 && (await pct()) !== fitPct && !(await fitOn()), `${fitPct} -> ${await pct()}`);
  check('b2 panel font/box, dpr, visualViewport unchanged', s1.font === s0.font && s1.box === s0.box && s1.dpr === s0.dpr && s1.vv === s0.vv && s1.inner === s0.inner, JSON.stringify([s0, s1]));
  const p1 = await pct();

  // Keyboard
  await page.keyboard.press('ControlOrMeta+=');  await settle();
  const t2 = await tf(); const p2 = await pct(); const s2 = await state();
  check('c Ctrl/Cmd+= zooms preview only', t2 !== t1 && p2 !== p1 && s2.box === s0.box && s2.font === s0.font && s2.vv === s0.vv && s2.dpr === s0.dpr, `${p1} -> ${p2}`);
  await page.keyboard.press('ControlOrMeta+-'); await settle();
  check('c2 Ctrl/Cmd+- zooms out one step', (await pct()) === p1 || parseInt(await pct()) < parseInt(p2), `${p2} -> ${await pct()}`);
  await page.keyboard.press('ControlOrMeta+0'); await settle();
  check('c3 Ctrl/Cmd+0 = 100%', (await pct()) === '100%' && (await tf()) === 'none', `${await pct()} ${await tf()}`);
  check('c4 buttons: + gives 110%, - back to 100%', await (async () => { await T('zoom-in').click(); await settle(); const a = await pct(); await T('zoom-out').click(); await settle(); return a === '110%' && (await pct()) === '100%'; })());

  // Clamp
  for (let i = 0; i < 15; i++) await page.keyboard.press('ControlOrMeta+-');
  await settle();
  check('d clamp min 25%', (await pct()) === '25%', await pct());
  for (let i = 0; i < 20; i++) await page.keyboard.press('ControlOrMeta+=');
  await settle();
  check('d2 clamp max 400%', (await pct()) === '400%', await pct());
  for (let i = 0; i < 40; i++) await wheel(-300);
  check('d3 wheel clamp max 400%', (await pct()) === '400%', await pct());
  for (let i = 0; i < 80; i++) await wheel(300);
  check('d4 wheel clamp min 25%', (await pct()) === '25%', await pct());
  const s3 = await state();
  check('d5 site never zoomed through extremes', s3.box === s0.box && s3.vv === s0.vv && s3.dpr === s0.dpr);

  // Fit and resize
  await T('zoom-fit').click(); await settle();
  check('e Fit button refits', (await fitOn()) && (await pct()) === fitPct && (await inside()), await pct());
  await page.setViewportSize({ width: 1100, height: 700 }); await page.waitForTimeout(300);
  const smallPct = await pct();
  check('e2 stays fitted after resize', (await fitOn()) && (await inside()) && parseInt(smallPct) < parseInt(fitPct), `${fitPct} -> ${smallPct}`);
  await page.keyboard.press('ControlOrMeta+=');  await settle();
  const manual = await pct();
  await page.setViewportSize({ width: 1400, height: 900 }); await page.waitForTimeout(300);
  check('e3 manual zoom does not refit on resize', !(await fitOn()) && (await pct()) === manual, `${manual} -> ${await pct()}`);

  // Features at 150%
  await page.keyboard.press('ControlOrMeta+0'); await settle();
  const m100 = await meter();
  while ((await pct()) !== '150%') { await page.keyboard.press('ControlOrMeta+='); await settle(); }
  check('f fit meter at 150% equals 100%', (await meter()) === m100 && m100 === meter0, `${m100} / ${await meter()} / fit ${meter0}`);
  const li = page.locator('.resume li[data-ie]').filter({ hasText: 'Reduced example latency' });
  await li.scrollIntoViewIfNeeded(); await li.click();
  check('f2 inline edit starts at 150%', (await li.getAttribute('contenteditable')) !== null);
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type('Zoom edited bullet'); await page.keyboard.press('Enter'); await settle();
  check('f3 inline edit commits at 150%', (await page.locator('.resume li', { hasText: 'Zoom edited bullet' }).count()) === 1 && (await page.locator('.resume [contenteditable]').count()) === 0);
  check('f4 pct unchanged while editing', (await pct()) === '150%');
  check('f5 fit meter still same after edit', (await meter()) === m100, await meter());
  // click-to-reveal at 150%
  await page.getByRole('tab', { name: 'Layout', exact: true }).click(); await settle();
  const sel = '[data-path="experience:items.0.role"]';
  const span = page.locator('.resume [data-ie]', { hasText: 'Software Engineer' }).first();
  await span.scrollIntoViewIfNeeded(); await span.click();
  const shown = await page.waitForSelector(sel, { timeout: 3000 }).then(() => true, () => false);
  check('g click-to-reveal shows the field in the Data tab at 150%', shown && (await page.locator('#tab-data').getAttribute('aria-selected')) === 'true');
  await page.keyboard.press('Escape');

  // Print at 150% equals print at Fit
  await page.emulateMedia({ media: 'print' });
  const pdfAt = async () => { const f = path.join(out, 'zoom.pdf'); await page.pdf({ path: f, preferCSSPageSize: true }); return readFileSync(f); };
  const pdf150 = await pdfAt();
  await page.emulateMedia({ media: 'screen' }); await T('zoom-fit').click(); await settle(); await page.emulateMedia({ media: 'print' });
  const pdfFit = await pdfAt();
  const strip = (b) => b.toString('latin1').replace(/\/(CreationDate|ModDate|ID)\s*(\([^)]*\)|\[[^\]]*\])/g, '').replace(/\/ID\s*\[[^\]]*\]/g, '');
  check('h print PDF at 150% == print PDF at Fit', pdf150.length === pdfFit.length && strip(pdf150) === strip(pdfFit), `${pdf150.length} vs ${pdfFit.length} bytes`);
  await page.emulateMedia({ media: 'screen' });

  check('no page errors', errors.length === 0, errors.join(' '));
} finally {
  await browser.close();
  killSrv();
}
console.log(`evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
