#!/usr/bin/env node
// Real-browser verification of the CV app. Usage: node skills/verify-cv/verify.mjs [outDir]  (or VERIFY_OUT=dir; default <repo>/verify-out, gitignored)
// Builds the app, runs `vite preview` on a free port (PID-killed at the end), drives it with
// Playwright (Chromium), prints one PASS/FAIL line per check. Exit 1 on any FAIL.
// Needs data/ (real or data.example copied) and `npx playwright install chromium` once.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const out = path.resolve(process.argv[2] ?? process.env.VERIFY_OUT ?? path.join(root, 'verify-out'));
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
const srv = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'pipe', detached: true, env: { ...process.env, CV_SERVER: 'http://127.0.0.1:1' } });
const base = `http://localhost:${port}/cv/`;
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
  await page.getByLabel('Paper').selectOption({ label: await page.getByLabel('Paper').locator('option').nth(1).innerText() });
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

  // i. Data tab (YAML editor) and reorder. State is per page load: nothing persists.
  const projText = readFileSync(path.join(root, 'data/projects.yaml'), 'utf8');
  const firstProj = /^\s+name:\s*(.+)$/m.exec(projText)[1].trim();
  const cell = (t) => page.locator('.page').innerText().then((x) => x.includes(t));
  const dataTab = () => page.getByRole('tab', { name: 'Data', exact: true }).click();
  const layoutTab = () => page.getByRole('tab', { name: 'Layout', exact: true }).click();
  const sub = (f) => page.locator(`#data-tab-${f}`);
  const status = () => page.getByRole('status').innerText();
  const setEditor = async (text) => {
    await page.locator('.cm-content').click();
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.insertText(text);
    await page.waitForTimeout(500);
  };
  const names = () => page.evaluate(() => [...document.querySelectorAll('.page section')].find((x) => /project/i.test(x.querySelector('h2').textContent)).querySelectorAll('b') && [...[...document.querySelectorAll('.page section')].find((x) => /project/i.test(x.querySelector('h2').textContent)).querySelectorAll('b')].map((b) => b.textContent));
  await open();
  await dataTab();
  await sub('projects').click();
  const edited = projText.replace(/^(\s+name:\s*).+$/m, '$1Edited Name ZQ');
  await setEditor(edited);
  check('i1 edit project name -> preview updates, projects tab shows *', (await cell('Edited Name ZQ')) && /\*$/.test((await sub('projects').innerText()).trim()), (await sub('projects').innerText()).trim());

  const broken = edited.replace(/^(\s+stack:\s*).+$/m, '$1[Rust');
  await setEditor(broken);
  const msg = await status();
  const errLine = +(/projects\.yaml:(\d+)/.exec(msg)?.[1] ?? 0);
  const markLine = await page.evaluate(() => {
    const r = document.querySelector('.cm-lintRange-error');
    if (!r) return 0;
    const line = r.closest('.cm-line');
    return [...document.querySelectorAll('.cm-line')].indexOf(line) + 1;
  });
  check('i2a invalid YAML shows error message with line number', errLine > 0, msg);
  check('i2b error marker sits on that line', markLine > 0 && markLine === errLine, `marker line ${markLine}, message line ${errLine}`);
  check('i2c preview keeps last valid content', await cell('Edited Name ZQ'));

  await page.getByRole('button', { name: 'Reset file' }).click();
  await page.waitForTimeout(400);
  check('i3a Reset file restores build-time name, clears *', (await cell(firstProj)) && !(await cell('Edited Name ZQ')) && !/\*/.test(await sub('projects').innerText()) && /Valid/.test(await status()), firstProj);
  await setEditor(edited);
  await sub('header').click(); await sub('projects').click();
  const wasDirty = /\*/.test(await sub('projects').innerText());
  await page.getByRole('button', { name: 'Reset all' }).click();
  await page.waitForTimeout(300);
  const stars = (await page.locator('[id^=data-tab-]').allInnerTexts()).filter((t) => t.includes('*'));
  check('i3b Reset all restores everything', wasDirty && (await cell(firstProj)) && !(await cell('Edited Name ZQ')) && stars.length === 0);

  await setEditor(edited);
  await open();
  const store = await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)]);
  check('i4 reload shows build-time data, nothing persisted (only cv.version id allowed)', (await cell(firstProj)) && !(await cell('Edited Name ZQ')) && store[0].filter((k) => k !== 'cv.version').length === 0 && store[1].length === 0, JSON.stringify(store));

  // reorder: add a second bullet to the first project via the editor, then move things
  await dataTab(); await sub('projects').click();
  const id1 = /^\s+- id:\s*(\S+)/m.exec(projText)[1];
  const withBullet = projText.replace(/^(\s+)(- id: \S+-1\n\s+text:.*\n)/m, (m, ind, rest) => `${m}${ind}- id: ${id1}-zz\n${ind}  text: "Second bullet ZQZQ"\n`);
  await setEditor(withBullet);
  check('e3 added bullet shows in preview', await cell('Second bullet ZQZQ'));
  await layoutTab();
  await page.getByRole('button', { name: /^Expand Projects$/ }).click();
  await page.getByRole('button', { name: `Expand ${firstProj}` }).click();
  const liTexts = () => page.locator('.page section li').allInnerTexts();
  const idx = async () => { const l = await liTexts(); return [l.findIndex((x) => x.includes('Second bullet ZQZQ')), l.length]; };
  const [i0] = await idx();
  await page.getByRole('button', { name: 'Move Second bullet ZQZQ up' }).click();
  const [i1] = await idx();
  await page.getByRole('button', { name: 'Move Second bullet ZQZQ down' }).click();
  const [i2] = await idx();
  check('e4 bullet up/down button changes preview order', i1 === i0 - 1 && i2 === i0, `${i0}->${i1}->${i2}`);

  // drag and drop by handle (native HTML5 DnD driven by Playwright dragTo): drop the added bullet on the row above it
  const rowsNow = () => page.locator('aside [data-row]');
  const dragFrom = (await rowsNow().allInnerTexts()).findIndex((t) => t.includes('Second bullet ZQZQ'));
  await rowsNow().nth(dragFrom).locator('[draggable=true]').dragTo(rowsNow().nth(dragFrom - 1));
  const dnd = (await idx())[0];
  const rowBox = await rowsNow().nth(dragFrom).boundingBox();
  const asideBox = await page.locator('aside').boundingBox();
  check('e5a long bullet row stays inside the panel (no horizontal overflow)', rowBox.x >= asideBox.x && rowBox.x + rowBox.width <= asideBox.x + asideBox.width, `row ${Math.round(rowBox.x)}..${Math.round(rowBox.x + rowBox.width)}, panel ${Math.round(asideBox.x)}..${Math.round(asideBox.x + asideBox.width)}`);
  check('e5 drag handle moves bullet (native DnD)', dnd === i0 - 1, `bullet index ${i0} -> ${dnd}`);

  // move an item within the section
  const before = await names();
  await page.getByRole('button', { name: `Move ${firstProj} down` }).click();
  const after = await names();
  check('e6 item move down changes preview order', before.indexOf(firstProj) === 0 && after.indexOf(firstProj) === 1, `${before.slice(0, 3)} -> ${after.slice(0, 3)}`);

  // selection and order survive a valid YAML edit
  const other = /name:\s*(.+)/g;
  const second = [...projText.matchAll(other)].map((m) => m[1].trim())[1];
  await page.locator('aside label', { hasText: second }).first().locator('input').uncheck();
  const orderPre = await names();
  await dataTab(); await sub('projects').click();
  await setEditor(withBullet.replace(/^(\s+name:\s*).+$/m, '$1Renamed Survivor'));
  const orderPost = await names(); const st7 = await status();
  const secondGone = !(await cell(second));
  const exp = orderPre.map((n) => (n === firstProj ? 'Renamed Survivor' : n));
  check('e7 order and selection survive valid YAML edit', secondGone && JSON.stringify(orderPost) === JSON.stringify(exp), `${orderPre} -> ${orderPost}`);
  await layoutTab();
  const stillOff = !(await page.locator('aside label', { hasText: second }).first().locator('input').isChecked());
  check('e8 unchecked item stays unchecked in panel', stillOff);

  // f. default-state PDF has no panel/header/editor text (Data tab open too)
  await open();
  const noUi = /CV generator|Export PDF|Reset file|Reset all|Valid\. Preview|Layout|Data files|Preview updated/;
  const pf = await pdf('default-state.pdf');
  check('f1 default PDF 1 page, no panel/header text', pf.pages === 1 && !noUi.test(pf.text), `${pf.pages} pages`);
  await dataTab(); await sub('projects').click();
  const pf2 = await pdf('data-tab-open.pdf');
  check('f2 PDF with Data tab open: 1 page, no editor text', pf2.pages === 1 && !noUi.test(pf2.text) && !/title: Projects|bullets:/.test(pf2.text), `${pf2.pages} pages`);

  // g. screenshots, light and dark
  await open();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.screenshot({ path: path.join(out, 'ui-light.png') });
  await dataTab();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, 'ui-dark-data.png') });
  await layoutTab();
  await page.screenshot({ path: path.join(out, 'ui-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  const darkOk = await (async () => { await page.emulateMedia({ colorScheme: 'dark' }); const bg = await page.evaluate(() => getComputedStyle(document.querySelector('aside')).backgroundColor); await page.emulateMedia({ colorScheme: 'light' }); return bg; })();
  check('g3 light/dark screenshots saved', ['ui-light.png', 'ui-dark.png', 'ui-dark-data.png'].every((f) => existsSync(path.join(out, f))), `dark aside bg ${darkOk}`);

  check('g2 no google font requests', bad.length === 0, bad.join(' '));
  check('no page errors', errors.length === 0, errors.join(' '));
} finally {
  await browser.close();
  killSrv();
}
console.log(`evidence: ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
