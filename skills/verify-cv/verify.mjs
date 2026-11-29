#!/usr/bin/env node
// Real-browser verification of the CV app. Usage: node skills/verify-cv/verify.mjs [outDir]
// Builds the app, runs `vite preview` on a free port (PID-killed at the end), drives it with
// Playwright (Chromium), prints one PASS/FAIL line per check. Exit 1 on any FAIL.
// Needs data/ (real or data.example copied) and `npx playwright install chromium` once.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? '/private/tmp/claude-501/-Users-sriv-Space/c112d4c6-0b5b-4ca8-ac4b-c3c259411e8f/scratchpad/verify');
mkdirSync(out, { recursive: true });
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

const results = [];
const check = (id, ok, note = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${note ? ' - ' + note : ''}`); };

async function readPdf(file) {
    const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: false }).promise;
  let text = ''; const fonts = new Set(); let size;
  for (let i = 1; i <= doc.numPages; i++) {
    const p = await doc.getPage(i);
    if (i === 1) { const v = p.getViewport({ scale: 1 }); size = [Math.round(v.width), Math.round(v.height)]; }
    text += (await p.getTextContent()).items.map((t) => t.str).join(' ') + '\n';
  }
  // Skia writes font descriptors uncompressed; an embedded font has a /FontFile* stream.
  const raw = readFileSync(file).toString('latin1');
  for (const m of raw.matchAll(/\/FontName\s*\/([\w+-]+)/g)) fonts.add(m[1]);
  const embedded = /\/FontFile\d?\b/.test(raw);
  return { pages: doc.numPages, text, fonts: [...fonts], embedded, size };
}

console.log('build...');
const b = spawnSync('npm', ['run', 'build'], { cwd: root, encoding: 'utf8' });
if (b.status !== 0) { console.log(b.stdout + b.stderr); process.exit(2); }
const port = 4300 + Math.floor(Math.random() * 500);
const srv = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'pipe', detached: true });
const base = `http://localhost:${port}/`;
const killSrv = () => { try { process.kill(-srv.pid); } catch {} };
process.on('exit', killSrv);
for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const bad = [];
  page.on('request', (r) => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) bad.push(r.url()); });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const open = async (q = '') => { await page.goto(base + q); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready); };
  const meter = async () => {
    const alert = await page.getByRole('alert').count() ? await page.getByRole('alert').innerText() : '';
    const m = /\((\d+) pages\)/.exec(alert);
    const pct = await page.locator('aside >> text=One-page fit').locator('xpath=following-sibling::span').innerText();
    return { pages: m ? +m[1] : 1, pct };
  };
  const pdf = async (name) => {
    await page.emulateMedia({ media: 'print' });
    const f = path.join(out, name);
    await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    return readPdf(f);
  };

  // a. default preset, real data
  await open();
  await page.screenshot({ path: path.join(out, 'default.png') });
  const m1 = await meter();
  const a4 = await pdf('default-a4.pdf');
  console.log(`INFO default preset: fit meter ${m1.pct}, meter pages ${m1.pages}, pdf pages ${a4.pages}`);
  check('a1 default PDF is 1 page', a4.pages === 1, `${a4.pages} pages`);
  check('a2 fit meter pages == pdf pages (default)', m1.pages === a4.pages);
  if (a4.pages > 1) {
    // prove 1 page after unchecking last bullets until the meter fits
    const boxes = page.locator('aside fieldset:last-of-type input[type=checkbox]');
    let n = 0;
    const secs = ['Experience', 'Projects'];
    for (const s of secs) { await page.getByRole('button', { name: `Expand ${s}` }).click().catch(() => {}); }
    const cnt = await boxes.count();
    for (let i = cnt - 1; i >= 0 && (await meter()).pages > 1; i--) { const bx = boxes.nth(i); if (await bx.isChecked()) { await bx.uncheck(); n++; } }
    const m = await meter(); const p = await pdf('trimmed-a4.pdf');
    check('a3 trimmed selection fits 1 page, meter == pdf', p.pages === 1 && m.pages === 1, `unchecked ${n}, meter ${m.pct}, pdf ${p.pages}`);
    await open();
  }

  // b, c, d, g on default A4 PDF
  const name = await page.locator('.page h1').innerText();
  const proj = await page.evaluate(() => [...document.querySelectorAll('.page section')].find((s) => /project/i.test(s.querySelector('h2').textContent))?.querySelector('b')?.textContent ?? '');
  const norm = (s) => s.replace(/\s+/g, ' ');
  check('b selectable text (name + project)', norm(a4.text).includes(name) && proj !== '' && norm(a4.text).includes(proj), `name="${name}" project="${proj}"`);
  check('c no panel text in PDF', !/Export PDF|Preset|One-page fit|Paper/.test(a4.text));
  check('d1 A4 is 595x842', a4.size[0] === 595 && a4.size[1] === 842, a4.size.join('x'));
  await page.getByLabel('Paper').selectOption({ label: await page.locator('select').nth(1).locator('option').nth(1).innerText() });
  const lt = await pdf('default-letter.pdf');
  check('d2 Letter is 612x792', lt.size[0] === 612 && lt.size[1] === 792, lt.size.join('x'));
  check('g1 EB Garamond embedded', a4.embedded && a4.fonts.some((f) => /Garamond/i.test(f)), a4.fonts.join(','));
  await open();

  // e. toggling
  await page.getByRole('button', { name: /Expand Projects/ }).click();
  const projBox = page.getByRole('checkbox', { name: 'Projects', exact: true });
  const itemLabel = proj;
  const prev = () => page.locator('.page').innerText();
  const item = page.locator('aside label', { hasText: itemLabel }).first().locator('input');
  const had = (await prev()).includes(itemLabel);
  await item.uncheck(); const gone = !(await prev()).includes(itemLabel);
  await item.check(); const back = (await prev()).includes(itemLabel);
  check('e1 item uncheck removes, recheck restores', had && gone && back, itemLabel);
  const secTitle = 'Projects';
  const hasSec = () => page.locator('.page h2', { hasText: new RegExp(`^${secTitle}$`, 'i') }).count();
  const s0 = await hasSec();
  await projBox.uncheck(); const s1 = await hasSec(); await projBox.check();
  check('e2 section uncheck removes section', s0 === 1 && s1 === 0, `${s0}->${s1}`);

  // f. header
  const hdr = await page.evaluate(() => {
    const h1 = document.querySelector('.page h1'); const p = h1.nextElementSibling;
    return { h1: getComputedStyle(h1).textAlign, p: getComputedStyle(p).textAlign, parts: [...p.querySelectorAll('span:not(.px-1)')].map((s) => s.textContent) };
  });
  const gh = hdr.parts.find((x) => /github/i.test(x)); const li = hdr.parts.findIndex((x) => /linkedin/i.test(x));
  const ord = [hdr.parts[0], hdr.parts.findIndex((x) => x.includes('@')), hdr.parts.findIndex((x) => /github/i.test(x)), li];
  check('f header centered, order, github text', hdr.h1 === 'center' && hdr.p === 'center' && hdr.parts.findIndex((x) => x.includes('@')) === 1 && hdr.parts.findIndex((x) => /github/i.test(x)) === 2 && li === 3 && gh === 'github.com/sriv95', JSON.stringify(hdr.parts));

  // h. preset
  await open('?preset=projects-focus');
  const first = await page.locator('.page h2').first().innerText();
  const pm = await meter(); const pp = await pdf('projects-focus.pdf');
  check('h projects-focus puts Projects first', /^projects$/i.test(first), first);
  check('a4 meter == pdf pages (projects-focus)', pm.pages === pp.pages, `${pm.pct}, meter ${pm.pages}, pdf ${pp.pages}`);

  check('g2 no google font requests', bad.length === 0, bad.join(' '));
  check('no page errors', errors.length === 0, errors.join(' '));
} finally {
  await browser.close();
  killSrv();
}
console.log(`evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
