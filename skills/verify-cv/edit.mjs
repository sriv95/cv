#!/usr/bin/env node
// Real-browser check of the form editor and click-to-edit preview. Usage: node skills/verify-cv/edit.mjs [outDir]  (npm run verify:edit)
// Throwaway everything: builds the client, builds the Rust server (server/target), seeds a temp DB in os.tmpdir() from a COPY of
// data.example/ (plus a third experience bullet), serves dist/ on a free port (never 8095). Never touches data/, cv-cv-1 or the live DB.
// Checks: a form edit saves, b preview click-edit+Enter saves, c Escape cancels, d reload persists (also GET), e PDF after hover and
// open edit equals a PDF of untouched data (no outline/contenteditable leak), f form field keeps focus while typing, g bullet up/down persists.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? process.env.VERIFY_OUT ?? path.join(root, 'verify-out'));
mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const ok = (id, c, note = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${id}${note ? ' - ' + note : ''}`); if (!c) fails++; };
const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); s.on('error', rej); });

let tmp, srv, browser, cleaned = false;
function cleanup() {
  if (cleaned) return; cleaned = true;
  try { process.kill(srv.pid, 'SIGTERM'); } catch {}
  if (tmp) rmSync(tmp, { recursive: true, force: true });
}
process.on('exit', cleanup);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { cleanup(); process.exit(130); });

async function main() {
  for (const [cmd, args, cwd] of [['npm', ['run', 'build'], root], ['cargo', ['build', '--manifest-path', path.join(root, 'server/Cargo.toml')], root]]) {
    const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed\n${(r.stdout + r.stderr).slice(-1500)}`);
  }
  tmp = mkdtempSync(path.join(os.tmpdir(), 'cv-edit-verify-'));
  const seed = path.join(tmp, 'seed');
  cpSync(path.join(root, 'data.example'), seed, { recursive: true });
  const ef = path.join(seed, 'experience.yaml');
  writeFileSync(ef, readFileSync(ef, 'utf8').replace(/\s*$/, '\n') + '      - id: exp-example-co-3\n        text: Third bullet for the cancel test.\n');
  const port = await freePort();
  if (port === 8095) throw new Error('port 8095 is reserved');
  const bin = path.join(root, 'server/target/debug/cv-server');
  srv = spawn(bin, [], { stdio: 'ignore', env: { ...process.env, CV_DB: path.join(tmp, 'cv.db'), CV_SEED: seed, CV_DIST: path.join(root, 'dist'), CV_ADDR: `127.0.0.1:${port}` } });
  const base = `http://127.0.0.1:${port}/cv/`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + 'healthz')).ok) break; } catch {} await sleep(250); }

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const api = async () => { const v = (await (await ctx.request.get(base + 'api/versions')).json())[0]; return (await (await ctx.request.get(base + `api/versions/${v.id}`)).json()).files; };
  const ids = async () => (await api()).experience.items[0].bullets.map((b) => b.id);
  const layoutOrder = async () => { const v = (await (await ctx.request.get(base + 'api/versions')).json())[0]; const l = (await (await ctx.request.get(base + `api/versions/${v.id}`)).json()).layout; const k = Object.keys(l.order?.children ?? {}).find((x) => l.order.children[x].includes('exp-example-co-3')); return k ? l.order.children[k] : []; };
  const texts = async () => (await api()).experience.items[0].bullets.map((b) => b.text);
  const savedSel = () => page.waitForFunction(() => document.querySelector('[role=status]')?.textContent?.includes('saved'), null, { timeout: 8000 });
  const openForm = async () => {
    await page.click('#tab-data');
    for (const n of ['Experience', 'Software Engineer']) {
      const b = page.getByRole('button', { name: new RegExp(`^Expand ${n}`) }).first();
      if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
    }
  };
  const load = async () => { await page.goto(base); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready); };
  const bulletLi = (n) => page.locator('.resume li[data-ie]').filter({ hasText: n });

  await load(); await openForm();
  const orig = await texts();
  ok('setup 3 bullets seeded', orig.length === 3, JSON.stringify(orig));

  // a: form edit
  const ta = page.getByLabel('Bullet 1', { exact: true });
  await ta.fill('Form edited bullet one'); await savedSel(); await sleep(300);
  ok('a form edit saved + GET', (await texts())[0] === 'Form edited bullet one');
  ok('a preview shows form edit', (await bulletLi('Form edited bullet one').count()) === 1);

  // b: preview click edit, Enter commits
  const li2 = bulletLi('Reduced example latency');
  await li2.click();
  ok('b contenteditable while editing', (await li2.getAttribute('contenteditable')) !== null);
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type('Preview edited bullet two'); await page.keyboard.press('Enter');
  await savedSel(); await sleep(300);
  ok('b preview edit saved + GET', (await texts())[1] === 'Preview edited bullet two', JSON.stringify(await texts()));
  ok('b contenteditable removed after Enter', (await page.locator('.resume [contenteditable]').count()) === 0);
  ok('b form shows preview edit', (await page.getByLabel('Bullet 2', { exact: true }).inputValue()) === 'Preview edited bullet two');

  // c: Escape cancels
  const li3 = bulletLi('Third bullet');
  await li3.click(); await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type('SHOULD NOT SAVE'); await page.keyboard.press('Escape'); await sleep(800);
  ok('c Escape reverts preview', (await li3.innerText()).includes('Third bullet for the cancel test'));
  ok('c Escape not saved', (await texts())[2] === 'Third bullet for the cancel test.');

  // f: focus stays while typing in a form field
  await ta.click(); await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type('Typing keeps focus', { delay: 40 });
  const focused = await page.evaluate(() => document.activeElement?.tagName + ':' + document.activeElement?.value);
  ok('f focus kept while typing', focused === 'TEXTAREA:Typing keeps focus', focused);
  await savedSel(); await sleep(300);

  // g: reorder up/down persists
  // Bullet up/down changes the layout order only (data file order stays), so GET the layout, not the data bullets.
  const [b1, b2, b3] = await ids();
  await page.getByRole('button', { name: 'Move Third bullet for the cancel test. up', exact: true }).click(); await savedSel(); await sleep(400);
  let o = await layoutOrder();
  ok('g move up persists (GET layout)', JSON.stringify(o) === JSON.stringify([b1, b3, b2]), JSON.stringify(o));
  await page.getByRole('button', { name: 'Move Typing keeps focus down', exact: true }).click(); await sleep(1200);
  o = await layoutOrder();
  ok('g move down persists (GET layout)', JSON.stringify(o) === JSON.stringify([b3, b1, b2]), JSON.stringify(o));
  ok('g data file bullet order unchanged', JSON.stringify(await ids()) === JSON.stringify([b1, b2, b3]));
  const expected = ['Third bullet for the cancel test', 'Typing keeps focus', 'Preview edited bullet two'];

  // d: reload persists
  await load();
  ok('d reload shows edits', JSON.stringify(await texts()) === JSON.stringify(['Typing keeps focus', 'Preview edited bullet two', 'Third bullet for the cancel test.']));
  const shown = await page.locator('.resume li').allInnerTexts();
  const pos = expected.map((x) => shown.findIndex((s) => s.includes(x)));
  ok('d preview shows persisted order', pos.every((p) => p >= 0) && pos[0] < pos[1] && pos[1] < pos[2], JSON.stringify(shown.slice(0, 5)));

  // e: PDF after hover + open edit equals PDF of untouched page
  const pdf = async (p, f) => { await p.emulateMedia({ media: 'print' }); await p.pdf({ path: f, preferCSSPageSize: true, printBackground: true }); await p.emulateMedia({ media: 'screen' }); };
  const base0 = path.join(out, 'edit-baseline.pdf'), used = path.join(out, 'edit-after-interaction.pdf');
  await pdf(page, base0);
  const first = page.locator('.resume li[data-ie]').first();
  await first.click();
  await page.locator('.resume h1').hover();
  await page.locator('.resume li[data-ie]').nth(1).hover();
  ok('e edit open during PDF', (await page.locator('.resume [contenteditable]').count()) === 1);
  // The text caret of the open edit is drawn by Chromium into the PDF; it is not app styling, so hide it and check the app styles directly.
  await page.addStyleTag({ content: '* { caret-color: transparent !important }' });
  await page.emulateMedia({ media: 'print' });
  const leak = await page.evaluate(() => [...document.querySelectorAll('.resume [data-ie], .resume [contenteditable]')].filter((e) => { const c = getComputedStyle(e); return c.outlineStyle !== 'none' || (c.backgroundColor !== 'rgba(0, 0, 0, 0)' && c.backgroundColor !== 'transparent'); }).length);
  ok('e no outline/background on editable nodes in print', leak === 0, `${leak} nodes`);
  await pdf(page, used);
  const cmp = spawnSync('/Users/sriv/Space/tools/pdf-compare.sh', [base0, used, '--modules', path.join(root, 'node_modules')], { encoding: 'utf8' });
  const last = cmp.stdout.trim().split('\n').pop();
  ok('e PDF: SAME as untouched', last.startsWith('PDF: SAME'), last);
  await page.keyboard.press('Escape');
  ok('no page errors', errors.length === 0, errors.join(' | '));
}

try { await main(); } catch (e) { console.log(`FAIL setup ${e.message}`); fails++; }
try { await browser?.close(); } catch {}
cleanup();
console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
