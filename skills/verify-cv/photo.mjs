#!/usr/bin/env node
// Real-browser verification of the optional header photo. Usage: node skills/verify-cv/photo.mjs [outDir]  (npm run verify:photo)
// Builds scratch variants outside git (CV_DATA_DIR override of data/), plus commit 13c5b43 (last commit before the awards rename) from git archive.
// Scratch root: $VERIFY_SCRATCH or os.tmpdir()/cv-photo-verify. Evidence (PNG, PDF) goes to outDir (default verify-out/, gitignored).
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? process.env.VERIFY_OUT ?? path.join(root, 'verify-out'));
const scratch = path.resolve(process.env.VERIFY_SCRATCH ?? path.join(os.tmpdir(), 'cv-photo-verify'));
const realData = existsSync(path.join(root, 'data')) ? path.join(root, 'data') : path.join(root, 'data.example');
// last commit before the awards rename that builds with the current node_modules (4091ffc needs codemirror): photo-off output must not change
const BASE_COMMIT = '13c5b43';
rmSync(scratch, { recursive: true, force: true });
mkdirSync(out, { recursive: true }); mkdirSync(scratch, { recursive: true });
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const results = [];
const check = (id, ok, note = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${note ? ' - ' + note : ''}`); };
const sh = (cmd, args, opt = {}) => { const r = spawnSync(cmd, args, { encoding: 'utf8', ...opt }); if (r.status !== 0) { console.log(r.stdout + r.stderr); process.exit(2); } return r; };

const browser = await chromium.launch();
const servers = [];
const killAll = () => servers.forEach((s) => { try { process.kill(-s.pid); } catch {} });
process.on('exit', killAll);

// Test images drawn by the browser (no image tooling needed): 600x800 JPEG, blue and red.
const imgPage = await browser.newPage();
const jpeg = (color) => imgPage.evaluate((c) => { const cv = document.createElement('canvas'); cv.width = 600; cv.height = 800; const g = cv.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 600, 800); g.fillStyle = '#fff'; g.fillRect(250, 300, 100, 200); return cv.toDataURL('image/jpeg', 0.9).split(',')[1]; }, color);
const blue = Buffer.from(await jpeg('#1d4ed8'), 'base64'), red = Buffer.from(await jpeg('#dc2626'), 'base64');
writeFileSync(path.join(scratch, 'upload-red.jpg'), red);
await imgPage.close();

const dataVariant = (name, edit) => {
  const d = path.join(scratch, name); cpSync(realData, d, { recursive: true });
  const hp = path.join(d, 'header.yaml'); writeFileSync(hp, edit(readFileSync(hp, 'utf8')));
  writeFileSync(path.join(d, 'photo.jpg'), blue); return d;
};
const LONG = 'Apartment 1234/56 Very Long Street Name, Suthep Subdistrict, Mueang Chiang Mai District, Chiang Mai Province 50200, Kingdom of Thailand, Southeast Asia';
const dPhoto = dataVariant('data-photo', (t) => t.trimEnd() + '\nphoto: photo.jpg\n');
const dWrap = dataVariant('data-wrap', (t) => t.replace(/^address:.*$/m, `address: "${LONG}"`).trimEnd() + '\nphoto: photo.jpg\n');

const build = (name, dataDir) => {
  const dist = path.join(scratch, 'dist-' + name);
  sh('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir'], { cwd: root, env: { ...process.env, ...(dataDir ? { CV_DATA_DIR: dataDir } : {}) } });
  return dist;
};
async function serve(dist, cwd = root, prefix = "/cv/") {
  const port = 4300 + Math.floor(Math.random() * 500);
  const srv = spawn('npx', ['vite', 'preview', '--outDir', dist, '--port', String(port), '--strictPort', '--bypass-lock'], { cwd, stdio: 'pipe', detached: true, env: { ...process.env, CV_SERVER: 'http://127.0.0.1:1' } });
  servers.push(srv);
  let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
  const base = `http://localhost:${port}${prefix}`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  try { if (!(await fetch(base)).ok) throw 0; } catch { console.log(`preview failed (${dist}):\n${log}`); process.exit(2); }
  return base;
}
const sites = { photo: await serve(build('photo', dPhoto)), wrap: await serve(build('wrap', dWrap)), none: await serve(build('none', null)) };

// Pre-feature build from git archive, real data copied in.
const oldDir = path.join(scratch, 'old'); mkdirSync(oldDir);
sh('sh', ['-c', `git -C "${root}" archive ${BASE_COMMIT} | tar -x -C "${oldDir}"`]);
symlinkSync(path.join(root, 'node_modules'), path.join(oldDir, 'node_modules'));
cpSync(realData, path.join(oldDir, 'data'), { recursive: true });
// Baseline predates the awards rename (text -> name); give it the legacy key so its schema parses the same data.
const oa = path.join(oldDir, 'data', 'awards.yaml');
if (existsSync(oa)) writeFileSync(oa, readFileSync(oa, 'utf8').replace(/^(\s*(?:- )?)name:/gm, '$1text:'));
sh('npx', ['vite', 'build'], { cwd: oldDir });
sites.old = await serve(path.join(oldDir, "dist"), oldDir, "/");

const mm = (v) => (v / 25.4) * 96;
async function openSite(base, q = '') {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(base + q); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready);
  page.errors = errors; return page;
}
async function pdf(page, name) {
  await page.emulateMedia({ media: 'print' });
  const f = path.join(out, name); await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: 'screen' });
  const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f)) }).promise;
  const items = [];
  for (let i = 1; i <= doc.numPages; i++) for (const t of (await (await doc.getPage(i)).getTextContent()).items) items.push([i, t.str, ...t.transform.map((n) => Math.round(n * 100) / 100)]);
  return { pages: doc.numPages, items };
}
// Geometry in the current media: photo, header text lines, header block, page content box.
const geom = (page) => page.evaluate(() => {
  const r = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const h1 = document.querySelector('.page h1'), p = h1.nextElementSibling, img = document.querySelector('.page img');
  const lines = [];
  for (const el of [h1, p]) { const rg = document.createRange(); rg.selectNodeContents(el); for (const b of rg.getClientRects()) if (b.width > 0) lines.push({ l: b.left, t: b.top, r: b.right, b: b.bottom }); }
  const pg = document.querySelector('.page'), cs = getComputedStyle(pg);
  const content = { l: pg.getBoundingClientRect().left + parseFloat(cs.paddingLeft), r: pg.getBoundingClientRect().right - parseFloat(cs.paddingRight) };
  const ic = img ? getComputedStyle(img) : null;
  const tb = h1.parentElement.getBoundingClientRect();
  return { h1: r(h1), p: p ? r(p) : null, img: img ? r(img) : null, fit: ic?.objectFit, lines, content, tb: { l: tb.left, r: tb.right } };
});
const near = (a, b, tol = 1) => Math.abs(a - b) <= tol;
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const f1 = (n) => n.toFixed(2);

try {
  // a. photo off == pre-feature
  const pOld = await openSite(sites.old), pNew = await openSite(sites.none);
  const a = await pdf(pNew, 'photo-a-new-off.pdf'), o = await pdf(pOld, 'photo-a-old.pdf');
  // Click-to-edit renders each field as its own span, so the PDF splits runs differently from the pre-feature build: compare the text, not the run boundaries.
  const flat = (r) => r.items.map((t) => t[1]).join('').replace(/\s+/g, '');
  const sameItems = flat(a) === flat(o);
  let maxd = 0; if (a.items.length === o.items.length) for (let i = 0; i < a.items.length; i++) for (let k = 2; k < 8; k++) maxd = Math.max(maxd, Math.abs(a.items[i][k] - o.items[i][k]));
  check('a photo off == pre-feature PDF', a.pages === 1 && o.pages === 1 && sameItems, `pages new/old ${a.pages}/${o.pages}, text items ${a.items.length}/${o.items.length}, max position delta ${maxd}pt, identical=${sameItems}`);
  // DOM: same header geometry as pre-feature, no img
  const gn = await geom(pNew), go = await geom(pOld);
  check('a2 photo off DOM header identical to pre-feature', !gn.img && near(gn.h1.t, go.h1.t, 0.01) && near(gn.p.b, go.p.b, 0.01) && near(gn.h1.l, go.h1.l, 0.01) && near(gn.h1.w, go.h1.w, 0.01), `h1 top ${f1(gn.h1.t)}/${f1(go.h1.t)}, p bottom ${f1(gn.p.b)}/${f1(go.p.b)}`);
  // d. no photo field
  const dis = await pNew.getByRole('checkbox', { name: 'Photo' }).isDisabled();
  const hint = await pNew.getByText('Upload a photo').count();
  check('d no-photo build: toggle disabled with hint', dis && hint === 1, `disabled=${dis} hint=${hint}`);
  await pOld.close();

  // b. photo on, build-time file
  for (const [variant, tag] of [['photo', 'plain'], ['wrap', 'wrapped']]) {
    const page = await openSite(sites[variant]);
    const tog = page.getByRole('checkbox', { name: 'Photo' });
    const off0 = !(await tog.isChecked()) && !(await tog.isDisabled());
    check(`b0 ${tag} toggle off by default, enabled`, off0 && (await page.locator('.page img').count()) === 0);
    await tog.check(); await page.waitForTimeout(400);
    for (const [mode, label] of [['page', 'Page-centered'], ['remaining', 'Centered in remaining space']]) {
      await page.getByLabel(label).check(); await page.waitForTimeout(400);
      await page.screenshot({ path: path.join(out, `photo-${tag}-${mode}.png`) });
      const checkGeom = (g, media) => {
        const hdrH = g.p.b - g.h1.t; const L = g.lines;
        const textL = Math.min(...L.map((x) => x.l)), textR = Math.max(...L.map((x) => x.r));
        const free = mode === 'page' ? [g.content.l, g.content.r] : [g.img.r + 12, g.content.r];
        // center of the text block box (h1/p container), symmetric about page center or free-space center
        const cx = (g.tb.l + g.tb.r) / 2, want = (free[0] + free[1]) / 2;
        const textCx = (g.h1.l + g.h1.r) / 2;
        const noOverlap = L.every((x) => !overlap({ l: g.img.l, r: g.img.r, t: g.img.t, b: g.img.b }, x));
        const ok = near(g.img.l, g.content.l) && near(g.img.t, g.h1.t) && near(g.img.h, hdrH) && near(g.img.w / g.img.h, 0.75, 0.005) && g.fit === 'cover' && near(textCx, want) && noOverlap;
        check(`b ${tag} ${mode} ${media}`, ok, `img left-offset ${f1(g.img.l - g.content.l)} top-delta ${f1(g.img.t - g.h1.t)} h ${f1(g.img.h)} vs block ${f1(hdrH)} aspect ${(g.img.w / g.img.h).toFixed(3)} ${g.fit}; text center ${f1(textCx)} vs ${f1(want)}; overlap=${!noOverlap}; text x ${f1(textL)}..${f1(textR)}`);
      };
      checkGeom(await geom(page), 'screen');
      // print emulation at the real content width (A4 210mm minus 2 x margin); resize observer re-runs the layout
      const marginMm = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.page')).paddingLeft) / 96 * 25.4);
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: Math.round(mm(210 - 2 * marginMm)), height: 1000 });
      await page.waitForTimeout(500);
      checkGeom(await geom(page), 'print');
      const pd = await pdf(page, `photo-${tag}-${mode}.pdf`);
      check(`b ${tag} ${mode} PDF 1 page`, pd.pages === 1, `${pd.pages} pages`);
      await page.emulateMedia({ media: 'screen' }); await page.setViewportSize({ width: 1400, height: 1000 }); await page.waitForTimeout(400);
    }
    if (variant === 'wrap') { const g = await geom(page); check('b wrapped contact line spans >1 text line', g.p.h > 1.5 * (g.h1.h / 1.0) * 0.5 && g.lines.length > 3, `${g.lines.length} line rects, p height ${f1(g.p.h)}`); }
    else {
      // c. upload
      await page.getByLabel('Page-centered').check();
      const src0 = await page.locator('.page img').getAttribute('src');
      const px = () => page.evaluate(async () => { const i = document.querySelector('.page img'); await i.decode(); const c = document.createElement('canvas'); c.width = c.height = 4; const g = c.getContext('2d'); g.drawImage(i, 0, 0, 4, 4); return [...g.getImageData(0, 0, 1, 1).data].slice(0, 3); });
      const c0 = await px();
      await page.locator('input[type=file]').setInputFiles(path.join(scratch, 'upload-red.jpg')); await page.waitForTimeout(500);
      const src1 = await page.locator('.page img').getAttribute('src'), c1 = await px();
      await page.screenshot({ path: path.join(out, 'photo-uploaded.png') });
      check('c upload: blob URL and color changed', src0.startsWith('data:') && src1.startsWith('blob:') && c0[2] > c0[0] && c1[0] > c1[2], `src ${src0.slice(0, 5)} -> ${src1.slice(0, 5)}, top-left rgb ${c0} -> ${c1}`);
      await page.reload(); await page.waitForSelector('.page h1'); await page.waitForTimeout(300);
      const tog2 = page.getByRole('checkbox', { name: 'Photo' });
      check('c reload: build-time photo, toggle off', !(await tog2.isChecked()) && (await page.locator('.page img').count()) === 0);
      await tog2.check(); await page.waitForTimeout(300);
      check('c reload: src is build-time data URL', (await page.locator('.page img').getAttribute('src')).startsWith('data:'));
    }
    check(`no page errors (${tag})`, page.errors.length === 0, page.errors.join(' '));
    await page.close();
  }
  await pNew.close();
} finally {
  await browser.close(); killAll();
}
console.log(`evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
