#!/usr/bin/env node
// Real-environment check of the SQLite server + Caddy sub-path. Usage: node skills/verify-cv/server.mjs  (npm run verify:server)
// Throwaway everything: image tag, seed copy of data.example/ under $HOME (colima shares only $HOME), container + volume on a free
// port, `caddy run` with `admin off` on a free port. Never touches data/, cv-server:dev, cv-cv-1, cv-db, :8095, :80 or Homebrew Caddy.
// Env: CV_VERIFY_KEEP=1 skips cleanup (debug only).
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const id = `cvverify${process.pid}${Date.now().toString(36)}`;
const image = `cv-verify-server:${id}`;
const volume = `${id}-db`;
const container = `${id}-app`;
const project = id; // compose-style label; never "cv"
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', ...opts });

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); });
  s.on('error', rej);
});

let seed, caddy, browser, cleaned = false;
function cleanup() {
  if (cleaned || process.env.CV_VERIFY_KEEP) return;
  cleaned = true;
  try { caddy?.kill('SIGTERM'); } catch {}
  sh('docker', ['rm', '-f', container]);
  sh('docker', ['volume', 'rm', '-f', volume]);
  sh('docker', ['rmi', image]);
  if (seed) rmSync(seed, { recursive: true, force: true });
}
process.on('exit', cleanup);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { cleanup(); process.exit(130); });

let fails = 0;
const ok = (tag, name, c, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'} ${tag} ${name} ${extra}`.trimEnd()); if (!c) fails++; };

async function waitHttp(url, ms = 30000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if ((await fetch(url)).ok) return; } catch {}
    await sleep(300);
  }
  throw new Error(`timeout waiting for ${url}`);
}

async function checks(tag, base) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  const reqs = [], bad = [];
  page.on('request', (r) => reqs.push(r.url()));
  page.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
  let dlg = 'x';
  page.on('dialog', (d) => d.accept(dlg));
  const api = async (p) => (await ctx.request.get(base + p)).json();
  const openData = async () => {
    await page.click('#tab-data');
    const b = page.getByRole('button', { name: 'Expand Header', exact: true });
    if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
  };
  const reload = async () => { await page.reload(); await page.waitForSelector('[aria-label="Version"]'); };
  const nameField = () => page.getByLabel('Name', { exact: true });
  const nameValue = async () => nameField().inputValue();
  const setName = async (t) => { await nameField().fill(t); };
  const status = () => page.locator('[role=status]').innerText();
  const waitSaved = () => page.waitForFunction(() => document.querySelector('[role=status]')?.textContent?.includes('saved'), null, { timeout: 8000 }).catch(() => {});
  const first = (await api('api/versions'))[0];
  await page.goto(base); await page.waitForSelector('[aria-label="Version"]'); await openData();
  await nameField().waitFor();
  const hdrName = async (id) => (await api(`api/versions/${id}`)).files.header.name;

  // (a) edit persists after reload (files are JSON values: files.header is an object)
  await setName(`Edit${tag}One`); await sleep(1500); await waitSaved();
  ok(tag, 'a saved-shown', (await status()).includes('saved'));
  ok(tag, 'a api-has-edit', (await hdrName(first.id)) === `Edit${tag}One`);
  await reload(); await openData();
  ok(tag, 'a persists-after-reload', (await nameValue()) === `Edit${tag}One`);

  // (b) version copy keeps its own text
  dlg = `v2${tag}`;
  await page.getByRole('button', { name: 'New', exact: true }).click(); await sleep(1500);
  const v2 = (await api('api/versions')).find((v) => v.name === dlg);
  ok(tag, 'b created', !!v2);
  if (!v2) return;
  await openData();
  ok(tag, 'b copy-has-text', (await nameValue()) === `Edit${tag}One`);
  await setName(`Edit${tag}Two`); await sleep(1500); await waitSaved();
  ok(tag, 'b v2-api', (await hdrName(v2.id)) === `Edit${tag}Two`);
  const sw = async (vid) => { await page.selectOption('[aria-label="Version"]', String(vid)); await sleep(1200); await openData(); };
  await sw(first.id); const t1 = await nameValue();
  await sw(v2.id); const t2 = await nameValue();
  await sw(first.id); const t3 = await nameValue();
  ok(tag, 'b switch-keeps-text', t1 === `Edit${tag}One` && t2 === `Edit${tag}Two` && t3 === t1);
  ok(tag, 'b v1-api-unchanged', (await hdrName(first.id)) === `Edit${tag}One`);

  // (c) invalid input (empty name) is not saved
  await sw(v2.id);
  await setName(''); await sleep(1500);
  const alerts = await page.locator('[role=tabpanel] [role=alert]').allInnerTexts();
  ok(tag, 'c shows-inline-message', alerts.length > 0 && alerts[0].trim().length > 0, alerts.join('|').slice(0, 60));
  ok(tag, 'c api-unchanged', (await hdrName(v2.id)) === `Edit${tag}Two`);
  await reload(); await openData();
  ok(tag, 'c reload-last-valid', (await nameValue()) === `Edit${tag}Two`);

  // (d) layout and photo persist
  await page.click('#tab-layout');
  const paper = page.locator('#panel-layout select').nth(1);
  const pv0 = await paper.inputValue();
  const pv1 = (await paper.locator('option').evaluateAll((o) => o.map((x) => x.value))).find((o) => o !== pv0);
  await paper.selectOption(pv1);
  await page.setInputFiles('input[type=file]', path.join(seed, 'p.png')); await sleep(2000);
  const L = await api(`api/versions/${v2.id}`);
  await reload(); await page.click('#tab-layout');
  const pv2 = await page.locator('#panel-layout select').nth(1).inputValue();
  ok(tag, 'd layout-persists', pv2 === pv1, `${pv0}->${pv1} after reload ${pv2}`);
  const imgs = await page.locator('img').evaluateAll((i) => i.map((x) => x.naturalWidth));
  ok(tag, 'd photo-persists', L.hasPhoto === true && imgs.some((w) => w > 0));
  ok(tag, 'd photo-api', (await ctx.request.get(base + `api/versions/${v2.id}/photo`)).status() === 200);

  if (tag === 'caddy') {
    const off = reqs.filter((u) => !u.startsWith(base) && !u.startsWith('data:') && !u.startsWith('blob:'));
    ok(tag, 'all-requests-under-/cv/', off.length === 0, JSON.stringify(off.slice(0, 5)));
  }
  ok(tag, 'no-4xx-5xx', bad.length === 0, JSON.stringify(bad.slice(0, 5)));
  await ctx.close();
}

async function main() {
  // seed copy under $HOME (colima does not share os.tmpdir())
  seed = mkdtempSync(path.join(os.homedir(), '.cv-verify-'));
  cpSync(path.join(root, 'data.example'), seed, { recursive: true });
  // 1x1 png used for the photo upload (kept in the seed dir, which is deleted at exit; server seeds only the yaml files)
  writeFileSync(path.join(seed, 'p.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

  console.log(`build ${image} (cargo -j 1 in Dockerfile)`);
  const b = sh('docker', ['build', '-q', '-t', image, root], { stdio: ['ignore', 'pipe', 'inherit'] });
  if (b.status !== 0) throw new Error('docker build failed');

  const appPort = await freePort(), caddyPort = await freePort();
  const r = sh('docker', ['run', '-d', '--name', container, '--label', `com.docker.compose.project=${project}`,
    '-p', `127.0.0.1:${appPort}:8095`, '-v', `${volume}:/data`, '-v', `${seed}:/seed:ro`, image]);
  if (r.status !== 0) throw new Error(`docker run failed: ${r.stderr}`);
  await waitHttp(`http://127.0.0.1:${appPort}/healthz`);

  const cf = path.join(seed, 'Caddyfile');
  writeFileSync(cf, `{\n\tadmin off\n}\nhttp://127.0.0.1:${caddyPort} {\n\thandle_path /cv/* {\n\t\treverse_proxy 127.0.0.1:${appPort}\n\t}\n}\n`);
  caddy = spawn('caddy', ['run', '--config', cf, '--adapter', 'caddyfile'], { stdio: 'ignore' });
  await waitHttp(`http://127.0.0.1:${caddyPort}/cv/healthz`);

  browser = await chromium.launch();
  await checks('direct', `http://127.0.0.1:${appPort}/cv/`);
  await checks('caddy', `http://127.0.0.1:${caddyPort}/cv/`);
}

try { await main(); } catch (e) { console.log(`FAIL setup ${e.message}`); fails++; }
try { await browser?.close(); } catch {}
cleanup();
console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
