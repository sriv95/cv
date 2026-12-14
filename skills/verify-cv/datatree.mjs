#!/usr/bin/env node
// Real-browser check of the Data tab accordion tree. Usage: node skills/verify-cv/datatree.mjs [outDir]  (npm run verify:datatree)
// Builds from a scratch COPY of data.example/ (never data/), runs `vite preview` on a random port 4300-4799 (PID-killed at exit).
// Checks: a show/hide (section, entry, bullet), b move up/down and drag, c preview click reveals the field in the Data tab,
// d picking a preset resets visibility and order, e open containers size to their content after reveal (motion on). One PASS/FAIL line per check, exit 1 on any FAIL.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? process.env.VERIFY_OUT ?? path.join(root, 'verify-out'));
mkdirSync(out, { recursive: true });
const results = [];
const check = (id, ok, note = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${note ? ' - ' + note : ''}`); };

console.log('build...');
const scratch = mkdtempSync(path.join(os.tmpdir(), 'cv-datatree-data-'));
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
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready);

  const dataTab = () => page.getByRole('tab', { name: 'Data', exact: true }).click();
  const layoutTab = () => page.getByRole('tab', { name: 'Layout', exact: true }).click();
  const expand = async (label) => {
    const btn = page.getByRole('button', { name: `Expand ${label}`, exact: true });
    if ((await btn.getAttribute('aria-expanded')) === 'false') await btn.click();
  };
  const box = (label) => page.getByRole('checkbox', { name: label, exact: true });
  const move = (label, dir) => page.getByRole('button', { name: `Move ${label} ${dir}`, exact: true }).click();
  const h2s = () => page.locator('.page h2').allInnerTexts().then((l) => l.map((x) => x.toLowerCase()));
  const lis = () => page.locator('.page section li').allInnerTexts();
  const text = () => page.locator('.page').innerText();
  const snap = async () => JSON.stringify([await h2s(), await lis()]);
  const bullet2 = 'Reduced example latency by 40%.';
  const role = 'Software Engineer';

  const base0 = await snap();
  await dataTab();
  const secPaths = () => page.locator('aside [data-path]:not([data-path*=":"]):not([data-path=header])');
  const secLabels = async () => secPaths().first().waitFor().then(() => secPaths().evaluateAll((els) => els.map((e) => e.querySelector('[data-row] label span').textContent.trim())));
  const labels = await secLabels();
  check('setup tree has sections incl. Projects and Experience', labels.includes('Projects') && labels.includes('Experience'), labels.join(','));
  check('setup Layout tab has no sections tree', await (async () => { await layoutTab(); const n = await page.locator('aside [data-row]').count(); await dataTab(); return n === 0; })());

  // a. show / hide
  await box('Projects').uncheck();
  const noProj = !(await h2s()).includes('projects');
  await box('Projects').check();
  check('a1 section uncheck hides it, recheck shows it', noProj && (await h2s()).includes('projects'));
  await expand('Experience');
  const roleBox = page.locator('[data-path="experience:items.0"] [data-row]').first().getByRole('checkbox');
  await roleBox.uncheck();
  const noRole = !(await text()).includes(role);
  await roleBox.check();
  check('a2 entry uncheck hides it, recheck shows it', noRole && (await text()).includes(role));
  await page.getByRole('button', { name: new RegExp(`^Expand ${role}`) }).click();
  await box(bullet2).uncheck();
  const noB = !(await text()).includes('Reduced example latency');
  await box(bullet2).check();
  check('a3 bullet uncheck hides it, recheck shows it', noB && (await text()).includes('Reduced example latency'));

  // b. order
  const sec0 = await h2s();
  const sectionIdx = sec0.length - 1;
  const lastSec = labels[sectionIdx];
  await move(lastSec, 'up');
  const sec1 = await h2s();
  await move(lastSec, 'down');
  const sec2 = await h2s();
  check('b1 section Move up/down reorders the preview', sec1[sectionIdx - 1] === sec0[sectionIdx] && sec2.join() === sec0.join(), `${sec0} -> ${sec1} -> ${sec2}`);
  const idxB = async () => (await lis()).findIndex((x) => x.includes('Reduced example latency'));
  const i0 = await idxB();
  await move(bullet2, 'up'); const i1 = await idxB();
  await move(bullet2, 'down'); const i2 = await idxB();
  check('b2 bullet Move up/down reorders the preview', i1 === i0 - 1 && i2 === i0, `${i0} -> ${i1} -> ${i2}`);
  const rowOf = (i) => secPaths().nth(i).locator('[data-row]').first();
  await rowOf(sectionIdx).locator('[draggable=true]').dragTo(rowOf(sectionIdx - 1));
  const sec3 = await h2s();
  check('b3 dragging a section row onto the row above reorders the preview', sec3[sectionIdx - 1] === sec0[sectionIdx] && sec3[sectionIdx] === sec0[sectionIdx - 1], `${sec0} -> ${sec3}`);

  // d. preset resets visibility and order (the preset picker is in the Layout tab)
  await box('Projects').uncheck();
  await layoutTab();
  await page.getByLabel('Preset').selectOption({ value: 'full' });
  check('d1 picking Full resets order and visibility', (await snap()) === base0);
  await page.getByLabel('Preset').selectOption({ value: 'short' });
  const sh = await h2s();
  check('d2 picking a preset applies its order and selection', sh[0] === 'education' && !(await text()).includes('Reduced example latency'), `${sh} ${(await lis()).length} li`);
  await page.getByLabel('Preset').selectOption({ value: 'full' });
  await page.screenshot({ path: path.join(out, 'datatree-layout.png') });

  // c. preview click reveals the field in the Data tab, focus stays in the preview
  await dataTab(); await page.getByRole('button', { name: new RegExp(`^Expand ${role}`) }).click(); await page.getByRole('button', { name: 'Expand Experience', exact: true }).click(); // collapse again
  await layoutTab();
  const sel = '[data-path="experience:items.0.role"]';
  check('c0 field hidden before the click', (await page.locator(sel).count()) === 0 || !(await page.locator(sel).isVisible()));
  const span = page.locator('.resume [data-ie]', { hasText: role }).first();
  await span.click();
  await page.waitForSelector(sel, { timeout: 3000 });
  check('c1 Data tab is selected', (await page.locator('#tab-data').getAttribute('aria-selected')) === 'true');
  const flashed = await page.waitForFunction((s) => document.querySelector(s)?.classList.contains('data-flash'), sel, { timeout: 2000 }).then(() => true, () => false);
  check('c2 matching field has class data-flash', flashed);
  await page.waitForTimeout(700); // smooth scroll settles
  const inView = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.height > 0; }, sel);
  check('c3 matching field is in the viewport', inView);
  const act = await page.evaluate(() => ({ ce: document.activeElement?.getAttribute('contenteditable'), inPreview: !!document.activeElement?.closest('.resume'), ie: document.activeElement?.hasAttribute('data-ie') }));
  check('c4 focus stays in the preview contenteditable', act.ce !== null && act.inPreview && act.ie, JSON.stringify(act));
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type('Role ZQ'); await page.keyboard.press('Enter');
  check('c5 typing still edits inline', (await text()).includes('Role ZQ'));
  const fieldVal = await page.locator(sel).getByLabel('Role', { exact: true }).inputValue().catch(() => null);
  check('c6 Data field shows the inline edit', fieldVal === 'Role ZQ', String(fieldVal));
  await page.screenshot({ path: path.join(out, 'datatree-reveal.png') });

  // e. open containers size to their content once the reveal animation ends (motion ON: reducedMotion 'no-preference')
  const mctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, reducedMotion: 'no-preference' });
  const mp = await mctx.newPage();
  mp.on('pageerror', (e) => errors.push(String(e)));
  await mp.goto(base); await mp.waitForSelector('.page h1');
  const motionOn = await mp.evaluate(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  check('e0 browser context has motion on', motionOn);
  await mp.getByRole('tab', { name: 'Data', exact: true }).click();
  const mexp = (label) => mp.getByRole('button', { name: new RegExp(`^Expand ${label}`) }).click();
  const settle = () => mp.waitForTimeout(500);
  // Per open container (.g-rail section body, .g-subcard card body): inline height, content past its bottom, overlap with the next row.
  const sizes = () => mp.evaluate(() => [...document.querySelectorAll('aside .g-rail, aside .g-subcard')].map((el) => {
    const r = el.getBoundingClientRect();
    const kids = [...el.children].filter((c) => c.getBoundingClientRect().height > 0);
    const last = kids.length ? Math.max(...kids.map((c) => c.getBoundingClientRect().bottom)) : r.top;
    const nx = el.parentElement.nextElementSibling ?? el.nextElementSibling;
    const nxTop = nx ? nx.getBoundingClientRect().top : Infinity;
    return { inline: el.style.height, spill: Math.round(last - r.bottom), overlap: Math.round(last - nxTop), slack: Math.round(r.bottom - last) };
  }));
  const sized = async (id, note) => {
    await settle();
    const s = await sizes();
    check(id, s.length > 0 && s.every((x) => x.inline === '' && x.spill <= 1 && x.overlap <= 0 && x.slack < 16), `${note} ${JSON.stringify(s)}`);
  };
  await mexp('Experience'); await settle();
  await sized('e1 open section has no leftover inline height', 'section');
  await mexp(role); await sized('e2 opening a nested card grows the section, no overlap', 'card');
  await mexp(role); await sized('e3 closing the nested card shrinks the section, gap closes', 'closed');
  await mexp(role); await settle();
  await mp.getByRole('button', { name: '+ Add bullet' }).first().click(); await sized('e4 adding a bullet grows the open card', 'add');
  await mp.getByRole('button', { name: /^Delete bullet/ }).last().click(); await sized('e5 deleting a bullet shrinks the open card', 'del');
  await mexp(role); await mexp('Experience'); await settle();
  // quick: open the section and the nested card before the first animation ends
  await mexp('Experience'); await mexp(role); await sized('e6 section then nested card opened mid-animation', 'quick');
  // interrupted toggle: collapse and re-expand the card, then the section, with no wait
  await mexp(role); await mexp(role); await sized('e7 card toggled twice quickly', 'cardx2');
  await mexp('Experience'); await mexp('Experience'); await sized('e8 section toggled twice quickly', 'secx2');
  await mctx.close();

  check('no page errors', errors.length === 0, errors.join(' '));
} finally {
  await browser.close();
  killSrv();
}
console.log(`evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
