#!/usr/bin/env node
// Awards-like-projects check (real server + browser). Usage: node skills/verify-cv/awards.mjs [outDir]  (npm run verify:awards)
// Throwaway: temp DB seeded from a COPY of data.example/ with 6 awards (full, name+date only, name+bullets, location+date, location only, long title+location), free port (never 8095).
// a award with description+bullets: "Name | Description" (<i> description), <i> date right, <ul> below, same DOM skeleton as a project entry.
// b no description -> no " | "; no bullets -> no <ul>, no extra gap. Checked in preview and in the print PDF text.
// d Data tab: "+ Add bullet" on an award stored without a bullets key works (no "not a list" alert).
// e location: "Location | <i>date</i>" right (as Experience), location only has no separator, date only / neither as before. Long location + long title: no overlap, no overflow.
// f Data tab Location edit persists after reload; inline edit of location saves and reveals the Data tab field.
// g Projects entry markup (skeleton and text) equals PROJECTS_MAIN, frozen from what main rendered before awards got a location (commit d1f1b6b).
// c Data tab Awards form edit (name/description/date/bullet) saves, GET and reload show it. Projects entry markup unchanged by it.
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
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

// Frozen from commit d1f1b6b (main before the award location change), seeded data.example Projects entry.
const PROJECTS_MAIN = {
  skel: '<div class="mb-1"><div class="flex justify-between"><span><b></b><i></i></span><i></i></div><ul class="list-disc pl-5 marker:text-[9pt]"><li class="pl-1"></li></ul></div>',
  text: 'Example App | TypeScript, Svelte 2024 Built a placeholder application end to end.',
};

const AWARDS = `title: Awards
items:
  - id: award-full
    name: Full Award
    description: Org Alpha
    date: 2023
    bullets:
      - id: award-full-1
        text: First award bullet.
      - id: award-full-2
        text: Second award bullet.
  - id: award-plain
    name: Plain Award
    date: 2021
  - id: award-nodate
    name: Bulleted Award
    bullets:
      - id: award-nodate-1
        text: Only bullet.
  - id: award-locdate
    name: Located Award
    location: Lyon, France
    date: 2020
  - id: award-loconly
    name: Place Only Award
    location: Oslo, Norway
  - id: award-long
    name: An Exceptionally Long Award Title For The Overall Best Interdisciplinary Research Contribution
    location: Extraordinarily Long Location Name, Some Very Remote Region, Another Country
    date: 2019
`;

let tmp, srv, browser, cleaned = false;
function cleanup() {
  if (cleaned) return; cleaned = true;
  try { process.kill(srv.pid, 'SIGTERM'); } catch {}
  if (tmp) rmSync(tmp, { recursive: true, force: true });
}
process.on('exit', cleanup);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => { cleanup(); process.exit(130); });

async function main() {
  for (const [cmd, args] of [['npm', ['run', 'build']], ['cargo', ['build', '--manifest-path', path.join(root, 'server/Cargo.toml')]]]) {
    const r = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed\n${(r.stdout + r.stderr).slice(-1500)}`);
  }
  tmp = mkdtempSync(path.join(os.tmpdir(), 'cv-awards-verify-'));
  const seed = path.join(tmp, 'seed');
  cpSync(path.join(root, 'data.example'), seed, { recursive: true });
  writeFileSync(path.join(seed, 'awards.yaml'), AWARDS);
  const port = await freePort();
  if (port === 8095) throw new Error('port 8095 is reserved');
  srv = spawn(path.join(root, 'server/target/debug/cv-server'), [], { stdio: 'ignore', env: { ...process.env, CV_DB: path.join(tmp, 'cv.db'), CV_SEED: seed, CV_DIST: path.join(root, 'dist'), CV_ADDR: `127.0.0.1:${port}` } });
  const base = `http://127.0.0.1:${port}/cv/`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + 'healthz')).ok) break; } catch {} await sleep(250); }

  browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  const awardsApi = async () => { const v = (await (await ctx.request.get(base + 'api/versions')).json())[0]; return (await (await ctx.request.get(base + `api/versions/${v.id}`)).json()).files.awards.items; };
  const savedSel = () => page.waitForFunction(() => document.querySelector('[role=status]')?.textContent?.includes('saved'), null, { timeout: 8000 });
  const load = async () => { await page.goto(base); await page.waitForSelector('.page h1'); await page.evaluate(() => document.fonts.ready); };
  const pdfText = async (f) => {
    await page.emulateMedia({ media: 'print' }); await page.pdf({ path: f, preferCSSPageSize: true, printBackground: true }); await page.emulateMedia({ media: 'screen' });
    const d = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(f)) }).promise; let t = [];
    for (let i = 1; i <= d.numPages; i++) t.push((await (await d.getPage(i)).getTextContent()).items.map((x) => x.str).join(' '));
    return { pages: d.numPages, text: t.join('\n').replace(/\s+/g, ' ') };
  };
  // entry = div.mb-1 inside the section whose h2 matches; skeleton = markup with text and data-ie attrs removed
  const entries = (title) => page.evaluate((title) => {
    const sec = [...document.querySelectorAll('.resume section')].find((s) => s.querySelector('h2')?.textContent.trim() === title);
    return [...sec.querySelectorAll(':scope > div.mb-1')].map((e) => ({
      text: e.innerText.replace(/\s+/g, ' ').replace(/ ?\| ?/g, ' | ').trim(),
      ul: e.querySelectorAll('ul').length,
      li: e.querySelectorAll('li').length,
      italics: [...e.querySelectorAll('i')].map((i) => i.textContent),
      bold: e.querySelector('b')?.textContent,
      height: Math.round(e.getBoundingClientRect().height * 10) / 10,
      skel: e.outerHTML.replace(/>[^<]*</g, '><').replace(/ (data-ie|contenteditable|tabindex|role|title)="[^"]*"/g, '').replace(/<!---->/g, ''),
    }));
  }, title);

  await load();
  const aw = await entries('Awards'), pr = await entries('Projects');
  ok('setup 6 awards + 1 project in preview', aw.length === 6 && pr.length === 1, `${aw.length} awards, ${pr.length} projects`);
  const [full, plain, nodate, locdate, loconly, long] = aw;
  console.log('INFO award texts: ' + JSON.stringify(aw.map((a) => a.text)));
  ok('a full award text "Full Award | Org Alpha 2023"', full.text.startsWith('Full Award | Org Alpha 2023'), full.text);
  ok('a name bold, italics = [description, date]', full.bold === 'Full Award' && JSON.stringify(full.italics) === '["Org Alpha","2023"]', JSON.stringify(full.italics));
  ok('a one <ul> with 2 <li> below', full.ul === 1 && full.li === 2);
  const g = await page.evaluate(() => {
    const sec = [...document.querySelectorAll('.resume section')].find((s) => s.querySelector('h2')?.textContent.trim() === 'Awards');
    const e = sec.querySelector(':scope > div.mb-1'); const row = e.firstElementChild; const dt = row.querySelector(':scope > i'); const ul = e.querySelector('ul');
    const er = e.getBoundingClientRect(), dr = dt.getBoundingClientRect(), ur = ul.getBoundingClientRect(), rr = row.getBoundingClientRect();
    return { dateRight: er.right - dr.right, rowFlex: getComputedStyle(row).display, dateItalic: getComputedStyle(dt).fontStyle, orgItalic: getComputedStyle(row.querySelector('span > i')).fontStyle, ulBelow: ur.top >= rr.bottom - 0.5 };
  });
  ok('a date italic, right-aligned; description italic; ul below row', g.rowFlex === 'flex' && g.dateItalic === 'italic' && g.orgItalic === 'italic' && g.dateRight < 2 && g.ulBelow, JSON.stringify(g));
  // same skeleton as project entry (project has stack+date+bullets)
  const norm = (s) => s.replace(/data-[a-z-]+="[^"]*"/g, '');
  ok('a award skeleton == project entry skeleton', norm(full.skel).replace(/<li[^]*<\/li>/, '<li>') === norm(pr[0].skel).replace(/<li[^]*<\/li>/, '<li>'), `\naward:   ${full.skel.slice(0, 300)}\nproject: ${pr[0].skel.slice(0, 300)}`);
  ok('b no description -> no " | "', !plain.text.includes('|') && !nodate.text.includes('|') && plain.italics.length === 1, plain.text);
  ok('b no bullets -> no <ul>/<li>', plain.ul === 0 && plain.li === 0);
  ok('b no-bullet entry has no extra gap (height == one row)', Math.abs(plain.height - nodate.height + 0) >= 0 && plain.height < full.height / 2 && plain.height <= 20, `plain ${plain.height}px, full ${full.height}px`);
  ok('b no date -> no date italic', nodate.italics.length === 0);
  // e: location
  ok('e location + date: "Located Award Lyon, France | 2020", date italic, location not italic', locdate.text === 'Located Award Lyon, France | 2020' && JSON.stringify(locdate.italics) === '["2020"]', locdate.text);
  ok('e location only: no separator, no italic', loconly.text === 'Place Only Award Oslo, Norway' && loconly.italics.length === 0, loconly.text);
  ok('e date only (Plain Award) and neither (Bulleted Award) unchanged', plain.text === 'Plain Award 2021' && JSON.stringify(plain.italics) === '["2021"]' && nodate.text.startsWith('Bulleted Award') && !nodate.text.includes('|') && nodate.italics.length === 0, `${plain.text} / ${nodate.text}`);
  const rowGeo = (idx) => page.evaluate((idx) => {
    const sec = [...document.querySelectorAll('.resume section')].find((s) => s.querySelector('h2')?.textContent.trim() === 'Awards');
    const e = sec.querySelectorAll(':scope > div.mb-1')[idx]; const row = e.firstElementChild; const [l, r] = [...row.children];
    const lr = l.getBoundingClientRect(), rr = r.getBoundingClientRect(), er = e.getBoundingClientRect(), res = document.querySelector('.resume').getBoundingClientRect();
    return { rightEdge: Math.round((er.right - rr.right) * 10) / 10, overlap: lr.right > rr.left + 0.5 && lr.bottom > rr.top + 0.5 && rr.bottom > lr.top + 0.5, over: rr.right > res.right + 0.5 || lr.left < res.left - 0.5 || e.scrollWidth > e.clientWidth + 0.5, right: r.textContent };
  }, idx);
  const gl = await rowGeo(3), gl2 = await rowGeo(4), gl3 = await rowGeo(5);
  ok('e location + date right-aligned like Experience (" | " between)', gl.rightEdge < 2 && gl.right === 'Lyon, France | 2020' && gl2.rightEdge < 2, JSON.stringify([gl, gl2]));
  ok('e long location + long title: no overlap, no overflow', !gl3.overlap && !gl3.over, JSON.stringify(gl3));
  await page.screenshot({ path: path.join(out, 'awards-location.png') });
  const prBefore = pr[0].text;
  console.log('INFO project text: ' + prBefore);
  await page.screenshot({ path: path.join(out, 'awards-preview.png') });

  const p1 = await pdfText(path.join(out, 'awards-pdf.pdf'));
  ok('a PDF 1 page', p1.pages === 1, `${p1.pages}`);
  ok('a PDF has "Full Award | Org Alpha" + date + bullets', /Full Award \| Org Alpha/.test(p1.text) && p1.text.includes('2023') && p1.text.includes('First award bullet.') && p1.text.includes('Second award bullet.'), p1.text.slice(p1.text.indexOf('Awards')));
  ok('b PDF: Plain/Bulleted Award have no " | "', /Plain Award(?! \|)/.test(p1.text) && /Bulleted Award(?! \|)/.test(p1.text) && (p1.text.match(/Award \|/g) || []).length === 1);
  ok('e PDF has "Lyon, France | 2020" and "Oslo, Norway"', p1.text.includes('Lyon, France | 2020') && p1.text.includes('Oslo, Norway'));
  ok('projects entry in PDF', p1.text.includes('Example App | TypeScript, Svelte'));

  // c: Data tab Awards form
  const openAward = async (n, title) => {
    await page.click('#tab-data');
    for (const l of ['Awards', title]) {
      const b = page.getByRole('button', { name: new RegExp(`^Expand ${l}`) }).first();
      if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
    }
    return page.locator(`[data-path="awards:items.${n}"]`);
  };
  const d = await openAward(0, 'Full Award');
  const fill = async (label, val, exact = true) => { await d.getByLabel(label, { exact }).first().fill(val); await savedSel(); await sleep(250); };
  await fill('Name', 'Edited Award'); await fill('Description', 'Edited Org'); await fill('Date', '2025');
  await d.getByLabel('Bullet 1', { exact: true }).fill('Edited bullet one'); await savedSel(); await sleep(400);
  const a0 = (await awardsApi())[0];
  ok('c GET shows edits', a0.name === 'Edited Award' && a0.description === 'Edited Org' && String(a0.date) === '2025' && a0.bullets[0].text === 'Edited bullet one', JSON.stringify(a0));
  let e1 = (await entries('Awards'))[0];
  ok('c preview shows edits', e1.text.startsWith('Edited Award | Edited Org 2025') && e1.text.includes('Edited bullet one'), e1.text);
  await load();
  e1 = (await entries('Awards'))[0];
  ok('c reload persists + renders', e1.text.startsWith('Edited Award | Edited Org 2025') && e1.text.includes('Edited bullet one'), e1.text);
  const d2 = await openAward(0, 'Edited Award');
  ok('c form shows persisted values', (await d2.getByLabel('Description', { exact: true }).first().inputValue()) === 'Edited Org' && (await d2.getByLabel('Name', { exact: true }).first().inputValue()) === 'Edited Award');
  // clearing description removes " | "
  await d2.getByLabel('Description', { exact: true }).first().fill(''); await savedSel(); await sleep(400);
  e1 = (await entries('Awards'))[0];
  ok('c clearing description removes " | "', !e1.text.includes('|') && e1.text.startsWith('Edited Award 2025'), e1.text);
  const p2 = await pdfText(path.join(out, 'awards-pdf-edited.pdf'));
  ok('c PDF shows edits', p2.text.includes('Edited Award') && p2.text.includes('2025') && p2.text.includes('Edited bullet one') && p2.pages === 1);
  const pr2 = (await entries('Projects'))[0];
  ok('projects entry unchanged', pr2.text === prBefore && pr2.skel === pr[0].skel, pr2.text);
  ok('g projects entry markup equals frozen main markup', pr[0].skel === PROJECTS_MAIN.skel && pr[0].text === PROJECTS_MAIN.text, `\nmain: ${PROJECTS_MAIN.skel}\nnow:  ${pr[0].skel}\n${pr[0].text}`);
  // f: Data tab Location edit persists; inline edit of location reveals the Data tab field and saves
  const dl = await openAward(3, 'Located Award');
  await dl.getByLabel('Location', { exact: true }).first().fill('Bergen, Norway'); await savedSel(); await sleep(400);
  ok('f GET shows edited location', (await awardsApi())[3].location === 'Bergen, Norway');
  await load();
  ok('f reload renders edited location', (await entries('Awards'))[3].text === 'Located Award Bergen, Norway | 2020', (await entries('Awards'))[3].text);
  const dl2 = await openAward(3, 'Located Award');
  ok('f form shows persisted location', (await dl2.getByLabel('Location', { exact: true }).first().inputValue()) === 'Bergen, Norway');
  await page.click('#tab-preview').catch(() => {});
  await load();
  await page.locator('.resume section:has(h2:text-is("Awards")) > div.mb-1').nth(3).locator('[data-ie]').filter({ hasText: 'Bergen' }).click();
  await sleep(500);
  ok('f inline click on location opens the editor', (await page.locator('.resume [contenteditable]').count()) === 1);
  ok('f inline click reveals the Data tab Location field', (await page.locator('[data-path="awards:items.3.location"]').count()) > 0);
  await page.keyboard.press('ControlOrMeta+A'); await page.keyboard.type('Tromso, Norway'); await page.keyboard.press('Enter'); await savedSel(); await sleep(500);
  ok('f inline edit saves location', (await awardsApi())[3].location === 'Tromso, Norway');
  await load();
  ok('f inline edit persists after reload', (await entries('Awards'))[3].text === 'Located Award Tromso, Norway | 2020', (await entries('Awards'))[3].text);
  // d: add a bullet to the award that has no bullets key
  const d3 = await openAward(1, 'Plain Award');
  await d3.getByRole('button', { name: '+ Add bullet' }).click(); await sleep(300);
  const alertTxt = await d3.locator('[role=alert]').allInnerTexts();
  ok('d add bullet to award without bullets: no error', alertTxt.length === 0, alertTxt.join(' | '));
  await savedSel(); await sleep(400);
  const a1 = (await awardsApi())[1];
  ok('d GET shows the new bullet', a1.id === 'award-plain' && a1.bullets?.length === 1, JSON.stringify(a1));
  await d3.getByLabel('Bullet 1', { exact: true }).fill('Persisted new bullet'); await savedSel(); await sleep(400);
  await load();
  const e2 = (await entries('Awards'))[1];
  ok('d new bullet persists after reload and renders', e2.text.includes('Persisted new bullet') && (await awardsApi())[1].bullets[0].text === 'Persisted new bullet', e2.text);
  ok('no page errors', errors.length === 0, errors.join(' | '));
}

try { await main(); } catch (e) { console.log(`FAIL setup ${e.message}`); fails++; }
try { await browser?.close(); } catch {}
cleanup();
console.log(fails ? `FAIL ${fails}` : 'ALL PASS');
process.exit(fails ? 1 : 0);
