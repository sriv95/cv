---
name: verify-cv
description: Drives the local CV generator (Vite + Svelte web app) in headless Chromium and checks the real print PDF, paper sizes, toggling, header, fonts and presets. Use after changing src/, print CSS, fonts or data handling, or when asked to verify or smoke test the CV app.
---

# verify-cv

Surface: web app, left panel plus paper preview, Export button calls `window.print`.

## Run

    npm run verify            # same as: node skills/verify-cv/verify.mjs [outDir]

One-time: `npx playwright install chromium`. Builds from a scratch COPY of `data/` (or `data.example/` when absent) plus a `projects-focus` preset (env `CV_DATA_DIR`), so it never writes `data/`.

The script builds, starts `vite preview` on a random port (4300-4799, killed by PID at exit), drives the page, and prints one `PASS`/`FAIL` line per check. Exit 0 only if all pass. Default out dir is `verify-out/` in the repo (gitignored); pass a path as argument or set `VERIFY_OUT` to change it. Evidence goes there: PDFs, `default.png`, `ui-light.png`, `ui-dark.png`, `ui-dark-data.png` (Data tab open).

## Doctor

    npm run build && ls dist/index.html

Build must succeed and data must exist. If a port clash occurs, rerun (the port is random).

## What it checks

- a: print PDF (print media, `page.pdf` with `preferCSSPageSize`) has 1 page; the fit meter's page count equals the PDF page count (default and `projects-focus`).
- b: PDF text contains the name and a project name. c: no panel text (Export, Preset, Paper, One-page fit).
- d: A4 is 595x842 pt, Letter is 612x792 pt (read with pdfjs, no poppler needed).
- e: unchecking an item removes it from the preview and re-checking restores it; unchecking the Projects section removes the section.
- f: header centered; contacts in order address, email, github, linkedin; github reads `github.com/...` without scheme.
- g: EB Garamond font descriptor and `/FontFile` stream in the PDF; no request to fonts.googleapis.com or gstatic.com.
- h: `?preset=projects-focus` shows Projects first.

- i: Data tab (form editor, no server, so edits live in memory only): editing a project name in the Projects card shows in the preview; an empty name shows an inline message while the preview keeps the last valid text; restoring clears it; reload shows build-time data and empty local/sessionStorage.
- e3-e8: reorder. The script adds a second bullet through the form (+ Add bullet), then in the Data tab tree (Projects, item expanded) clicks `Move <label> up/down` (preview `li` order changes), drags the handle (`[draggable=true]`) onto the row above with `locator.dragTo`, moves an item down (skipped when the data has one project), then edits a name in the form and asserts order and unchecked state survive.
- f1/f2: PDF is 1 page with no panel, header or form text, also with the Data tab open. g3: light and dark screenshots via `page.emulateMedia({ colorScheme })`.

## Photo

    npm run verify:photo      # node skills/verify-cv/photo.mjs [outDir]

Separate script (not part of `npm run verify`). It never touches `data/`: it copies it to `$VERIFY_SCRATCH` (default `os.tmpdir()/cv-photo-verify`), adds `photo: photo.jpg` and a 600x800 JPEG drawn by Chromium canvas, and builds with `CV_DATA_DIR=<copy>` (env override in `vite-plugin-cv-data.ts`) into scratch `--outDir`s. Also builds commit `13c5b43` (last commit before the awards rename; its data gets the legacy `text` key) from `git archive` (data copied in) as the baseline. Previews use `--bypass-lock` (Vite allows one preview per project otherwise).

- a: photo off: PDF text (run boundaries ignored, each preview field is its own span) equal to the baseline build, 1 page, max position delta under 0.1 pt; header DOM geometry equal; no `img`.
- b: photo on (plain and long wrapping address), both text modes, screen and print emulation (viewport = A4 content width): photo at content left, top equals name top, height equals header block within 1 px, aspect 3:4, `object-fit: cover`, text center equals page center (Page-centered) or free-space center after photo + 12 px gap (Remaining), no photo/text rect overlap, PDF 1 page.
- c: upload via `input[type=file]`: `src` becomes `blob:`, top-left pixel changes blue to red; reload restores the data URL and toggle off.
- d: no-photo build: Photo toggle disabled, hint "Upload a photo" shown.
- Evidence in out dir: `photo-{plain,wrapped}-{page,remaining}.{png,pdf}`, `photo-uploaded.png`, `photo-a-*.pdf`.

Gotcha: Svelte does not rewrite an inline style whose state value did not change, so code that clears `el.style.width` while measuring must restore it (`src/Resume.svelte` `sync`).

## Overflow and links

    npm run verify:overflow   # node skills/verify-cv/overflow.mjs [outDir]

Separate script (not part of `npm run verify`). Builds into scratch `--outDir`s under `$VERIFY_SCRATCH` (default `os.tmpdir()/cv-overflow-verify`), previews with `--bypass-lock`.

- o1/o2: dataset `skills/verify-cv/fixtures/overflow/` (data.example plus 8 experience items, loaded via `CV_DATA_DIR`) shows the `role="alert"` text "Overflows one A4 page (2 pages)..." and the print PDF has 2 pages (meter == PDF). Fit math itself is unit-tested in `tests/selection.test.ts` (`fit`).
- o3/o4: default build PDF has 1 page and pdfjs `getAnnotations()` returns Link annotations for `mailto:`, github and linkedin `https:` URLs.
- Evidence: `overflow-a4.pdf`, `links-default-a4.pdf` in the out dir.

## Form editor and click-to-edit (real server)

    npm run verify:edit       # node skills/verify-cv/edit.mjs [outDir]

Separate script. Builds the client and the Rust server (`server/target/debug/cv-server`), seeds a temp DB under `os.tmpdir()` from a COPY of `data.example/` (plus a third experience bullet) and serves `dist/` on a free port (refuses 8095). The server process and temp dir are removed on exit, error and SIGINT/SIGTERM. Never touches `data/`, `cv-cv-1` or the live DB. Check: `pgrep -fl cv-server` prints nothing.

- a: edit a bullet in the Data tab form, wait for `saved`; GET and preview show it.
- b: click a bullet in the preview, select all, type, Enter: saved, GET shows it, `contenteditable` gone, form shows it.
- c: Escape on a third edit reverts the preview and saves nothing.
- f: typing with a delay in a form textarea keeps focus and the whole text.
- g: `Move <bullet text> up/down` persist in the layout (GET `layout.order.children`); the data file bullet order stays unchanged (bullet order is layout only).
- d: reload keeps the edits and order (GET and preview).
- e: after hover plus an open edit, the print PDF equals a PDF of untouched data (`tools/pdf-compare.sh`, `PDF: SAME`) and no `[data-ie]`/`[contenteditable]` node has an outline or background in print. Chromium draws the text caret of an open edit into the PDF, so the script hides `caret-color` first (not app styling).

## Awards layout (real server)

    npm run verify:awards     # node skills/verify-cv/awards.mjs [outDir]

Separate script, same throwaway setup as `verify:edit` (temp DB from a COPY of `data.example/` with 6 awards, free port). Checks awards render like projects (`Name | Description`, italic date right, bullets below, same DOM skeleton), no ` | ` without description, no `<ul>` without bullets, PDF text, Data tab Awards form edit persists after reload, and the project entry is unchanged.

Award `location` (optional, shown as `Location | <i>date</i>` on the right like Experience): the script checks location plus date, location only (no separator), date only, neither, one long title with a long location (no overlap, no overflow), a Data tab Location edit that survives reload, and an inline edit of the location that opens the matching Data tab field. The Projects entry markup (skeleton and text of the seeded entry) is compared with a copy frozen in `awards.mjs` (`PROJECTS_MAIN`, captured from commit `d1f1b6b`, main before the location change). It needs no baseline build and still fails after the branch is committed or merged. If the Projects markup changes on purpose, recapture it from a build of the new main. Evidence: `awards-preview.png`, `awards-location.png`, `awards-pdf.pdf`, `awards-pdf-edited.pdf`.

## Data tab tree

    npm run verify:datatree   # node skills/verify-cv/datatree.mjs [outDir]

Separate script, no server: builds from a scratch COPY of `data.example/`, previews on a random port 4300-4799 (PID-killed). The Data tab is one accordion tree (`src/lib/DataTree.svelte`); rows have a checkbox named by label, a drag handle, `Move <label> up/down`, `Expand <label>` (`aria-expanded`); fields carry `data-path="<file>:items.0.role"`.

- a: unchecking a section, entry and bullet hides it in the preview, rechecking shows it.
- b: Move up/down reorders a section and a bullet; dragging a section row onto the row above reorders it.
- d: picking `Full` restores the initial order and visibility; `One page` applies its order and selection.
- c: clicking an experience role in the preview selects the Data tab, scrolls `[data-path="experience:items.0.role"]` into view, adds class `data-flash`, keeps focus in the preview `contenteditable`; typing then edits inline and the Data field shows it.

## Server and Caddy

    npm run verify:server     # node skills/verify-cv/server.mjs

Separate script (not part of `npm run verify`). Needs Docker (colima), `caddy` on PATH and Playwright Chromium. It never touches `data/`, `cv-server:dev`, the live container, volume `cv-db`, port 8095 or the Homebrew Caddy.

It builds a throwaway image `cv-verify-server:<id>` (Dockerfile already uses `cargo -j 1`; first build takes minutes, so run it with `tools/run-wait.sh`), copies `data.example/` to a temp dir under `$HOME` (colima shares only `$HOME`, not `/private/tmp`), runs a container with its own volume on a free port, and starts `caddy run` with `{ admin off }` and a `handle_path /cv/*` block on another free port. Checks run once directly at `/cv/` and once through Caddy, one `PASS`/`FAIL` line each, last line `ALL PASS` or `FAIL n`.

- a: a Name edit in the Data tab form shows `saved`, is in the API (`files.header.name`; the API stores and returns JSON values, not YAML text), and survives a reload.
- b: `New` copies the current value; each version keeps its own value after switching; version 1 stays unchanged.
- c: an empty Name shows an inline message, the API keeps the last valid value, reload shows it.
- d: paper size (layout) and an uploaded photo persist after reload; `GET api/versions/<id>/photo` is 200.
- Via Caddy also: every browser request stays under `/cv/`. No 4xx/5xx responses on either path.

Cleanup runs on exit, error and SIGINT/SIGTERM: container, volume, image tag, Caddy and the seed dir. Check: `docker ps -a`, `docker volume ls`, `docker images` show no `cvverify` names and `pgrep -fl caddy` shows only the Homebrew one. `CV_VERIFY_KEEP=1` skips cleanup (debug only; remove by hand).

## Gotchas

- `pdftotext`, `pdfinfo`, `pdffonts` may be missing; the script uses `pdfjs-dist` and scans the PDF bytes for `/FontName`.
- Font names are read from raw bytes: if Chromium starts compressing descriptors, g1 fails; switch to a different check.
- If real data overflows one page, a1 fails: that is a true result. Trim items or use a preset, then rerun.
- The overflow branch is exercised by `npm run verify:overflow`, not by `npm run verify`.
- Do not name verification files `*.test.ts` or put them in `tests/`: vitest would run them.

## Cleanup

The script kills its own server. Check: `pgrep -fl "vite preview"` prints nothing.
