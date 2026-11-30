#!/usr/bin/env node
// Overflow + link verification. Usage: node skills/verify-cv/overflow.mjs [outDir]  (npm run verify:overflow)
// a) over-long dataset (skills/verify-cv/fixtures/overflow, via CV_DATA_DIR) -> fit meter shows the overflow alert, PDF has 2 pages.
// b) default build (real data/ or data.example/) -> PDF has 1 page and Link annotations (mailto:, https:) for email, github, linkedin.
// Builds into scratch --outDirs, previews with --bypass-lock on random ports (PID-group killed at exit). Never touches data/ or port 5173.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? process.env.VERIFY_OUT ?? path.join(root, 'verify-out'));
const scratch = path.resolve(process.env.VERIFY_SCRATCH ?? path.join(os.tmpdir(), 'cv-overflow-verify'));
mkdirSync(out, { recursive: true }); mkdirSync(scratch, { recursive: true });
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
const results = [];
const check = (id, ok, note = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${note ? ' - ' + note : ''}`); };

const servers = [];
const killAll = () => servers.forEach((s) => { try { process.kill(-s.pid); } catch {} });
process.on('exit', killAll);
const build = (name, dataDir) => {
  const dist = path.join(scratch, 'dist-' + name);
  const r = spawnSync('npx', ['vite', 'build', '--outDir', dist, '--emptyOutDir'], { cwd: root, encoding: 'utf8', env: { ...process.env, ...(dataDir ? { CV_DATA_DIR: dataDir } : {}) } });
  if (r.status !== 0) { console.log(r.stdout + r.stderr); process.exit(2); }
  return dist;
};
async function serve(dist) {
  const port = 4300 + Math.floor(Math.random() * 500);
  const srv = spawn('npx', ['vite', 'preview', '--outDir', dist, '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: root, stdio: 'pipe', detached: true, env: { ...process.env, CV_SERVER: 'http://127.0.0.1:1' } });
  servers.push(srv);
  const base = `http://localhost:${port}/cv/`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base)).ok) return base; } catch {} await new Promise((r) => setTimeout(r, 500)); }
  console.log('preview failed ' + dist); process.exit(2);
}

const browser = await chromium.launch();
try {
  const open = async (base) => {
    const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
    await page.goto(base); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready); return page;
  };
  const pdf = async (page, name) => {
    await page.emulateMedia({ media: 'print' });
    const f = path.join(out, name);
    await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true });
    await page.emulateMedia({ media: 'screen' });
    return pdfjs.getDocument({ data: new Uint8Array(readFileSync(f)) }).promise;
  };

  // a. overflow
  const over = await open(await serve(build('overflow', path.join(root, 'skills/verify-cv/fixtures/overflow'))));
  const alert = (await over.getByRole('alert').count()) ? await over.getByRole('alert').innerText() : '';
  const pct = await over.locator('aside >> text=One-page fit').locator('xpath=following-sibling::span').innerText();
  console.log(`INFO overflow: fit meter ${pct}, alert "${alert}"`);
  const m = /Overflows one .+ page \((\d+) pages\)/.exec(alert);
  check('o1 overflow warning shown', !!m);
  const od = await pdf(over, 'overflow-a4.pdf');
  check('o2 overflow PDF has 2 pages, meter == pdf', od.numPages === 2 && m && +m[1] === 2, `meter ${m?.[1]}, pdf ${od.numPages}`);

  // b. default PDF: 1 page + links
  const def = await open(await serve(build('default', null)));
  const dd = await pdf(def, 'links-default-a4.pdf');
  check('o3 default PDF has 1 page', dd.numPages === 1, `pdf ${dd.numPages}`);
  const urls = [];
  for (let i = 1; i <= dd.numPages; i++) for (const a of await (await dd.getPage(i)).getAnnotations()) if (a.subtype === 'Link' && a.url) urls.push(a.url);
  console.log('INFO link urls: ' + urls.join(' '));
  check('o4 Link annotations: mailto + github + linkedin', urls.some((u) => /^mailto:.+@/.test(u)) && urls.some((u) => /^https:\/\/(www\.)?github\.com\//.test(u)) && urls.some((u) => /^https:\/\/(www\.)?linkedin\.com\//.test(u)));
} finally { await browser.close(); }
process.exit(results.every(Boolean) ? 0 : 1);
