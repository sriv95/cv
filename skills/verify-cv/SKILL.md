---
name: verify-cv
description: Drives the local CV generator (Vite + Svelte web app) in headless Chromium and checks the real print PDF, paper sizes, toggling, header, fonts and presets. Use after changing src/, print CSS, fonts or data handling, or when asked to verify or smoke test the CV app.
---

# verify-cv

Surface: web app, left panel plus paper preview, Export button calls `window.print`.

## Run

    npm run verify            # same as: node skills/verify-cv/verify.mjs [outDir]

One-time: `npx playwright install chromium`. Needs `data/` (real, gitignored) or a copy of `data.example/`.

The script builds, starts `vite preview` on a random port (4300-4799, killed by PID at exit), drives the page, and prints one `PASS`/`FAIL` line per check. Exit 0 only if all pass. Default out dir is `verify-out/` in the repo (gitignored); pass a path as argument or set `VERIFY_OUT` to change it. Evidence goes there: PDFs, `default.png`, `ui-light.png`, `ui-dark.png`, `ui-dark-data.png` (Data tab open).

## Doctor

    npm run build && ls dist/index.html && ls data/header.yaml

Build must succeed and data must exist. If a port clash occurs, rerun (the port is random).

## What it checks

- a: print PDF (print media, `page.pdf` with `preferCSSPageSize`) has 1 page; the fit meter's page count equals the PDF page count (default and `projects-focus`).
- b: PDF text contains the name and a project name. c: no panel text (Export, Preset, Paper, One-page fit).
- d: A4 is 595x842 pt, Letter is 612x792 pt (read with pdfjs, no poppler needed).
- e: unchecking an item removes it from the preview and re-checking restores it; unchecking the Projects section removes the section.
- f: header centered; contacts in order address, email, github, linkedin; github reads `github.com/...` without scheme.
- g: EB Garamond font descriptor and `/FontFile` stream in the PDF; no request to fonts.googleapis.com or gstatic.com.
- h: `?preset=projects-focus` shows Projects first.

- i: Data tab. Drive the editor with `page.locator('.cm-content').click()`, `keyboard.press('ControlOrMeta+A')`, `keyboard.insertText(text)`, wait 500 ms (250 ms debounce). Checks: edit a project name shows in the preview and `projects*` tab; invalid YAML shows `projects.yaml:<line>` and a `.cm-lintRange-error` on that line while the preview keeps the last valid text; Reset file and Reset all clear `*`; reload shows build-time data and empty local/sessionStorage.
- e3-e8: reorder. Real data may have one bullet per item, so the script adds a second bullet through the editor, then in Layout expands Projects and the item and clicks `Move <label> up/down` (preview `li` order changes), drags the handle (`[draggable=true]`) onto the row above with `locator.dragTo` (Playwright drives native HTML5 DnD in Chromium), moves an item down, then edits YAML and asserts order and unchecked state survive.
- f1/f2: PDF is 1 page with no panel, header or editor text, also with the Data tab open. g3: light and dark screenshots via `page.emulateMedia({ colorScheme })`.

## Photo

    npm run verify:photo      # node skills/verify-cv/photo.mjs [outDir]

Separate script (not part of `npm run verify`). It never touches `data/`: it copies it to `$VERIFY_SCRATCH` (default `os.tmpdir()/cv-photo-verify`), adds `photo: photo.jpg` and a 600x800 JPEG drawn by Chromium canvas, and builds with `CV_DATA_DIR=<copy>` (env override in `vite-plugin-cv-data.ts`) into scratch `--outDir`s. Also builds commit `e3a3ad9^` from `git archive` (real data copied in) as the pre-feature baseline. Previews use `--bypass-lock` (Vite allows one preview per project otherwise).

- a: photo off: PDF text items and positions equal to the pre-feature build (1 page, max delta 0 pt); header DOM geometry equal; no `img`.
- b: photo on (plain and long wrapping address), both text modes, screen and print emulation (viewport = A4 content width): photo at content left, top equals name top, height equals header block within 1 px, aspect 3:4, `object-fit: cover`, text center equals page center (Page-centered) or free-space center after photo + 12 px gap (Remaining), no photo/text rect overlap, PDF 1 page.
- c: upload via `input[type=file]`: `src` becomes `blob:`, top-left pixel changes blue to red; reload restores the data URL and toggle off.
- d: no-photo build: Photo toggle disabled, hint shown.
- Evidence in out dir: `photo-{plain,wrapped}-{page,remaining}.{png,pdf}`, `photo-uploaded.png`, `photo-a-*.pdf`.

Gotcha: Svelte does not rewrite an inline style whose state value did not change, so code that clears `el.style.width` while measuring must restore it (`src/Resume.svelte` `sync`).

## Overflow and links

    npm run verify:overflow   # node skills/verify-cv/overflow.mjs [outDir]

Separate script (not part of `npm run verify`). Builds into scratch `--outDir`s under `$VERIFY_SCRATCH` (default `os.tmpdir()/cv-overflow-verify`), previews with `--bypass-lock`.

- o1/o2: dataset `skills/verify-cv/fixtures/overflow/` (data.example plus 8 experience items, loaded via `CV_DATA_DIR`) shows the `role="alert"` text "Overflows one A4 page (2 pages)..." and the print PDF has 2 pages (meter == PDF). Fit math itself is unit-tested in `tests/selection.test.ts` (`fit`).
- o3/o4: default build PDF has 1 page and pdfjs `getAnnotations()` returns Link annotations for `mailto:`, github and linkedin `https:` URLs.
- Evidence: `overflow-a4.pdf`, `links-default-a4.pdf` in the out dir.

## Server and Caddy

    npm run verify:server     # node skills/verify-cv/server.mjs

Separate script (not part of `npm run verify`). Needs Docker (colima), `caddy` on PATH and Playwright Chromium. It never touches `data/`, `cv-server:dev`, the live container, volume `cv-db`, port 8095 or the Homebrew Caddy.

It builds a throwaway image `cv-verify-server:<id>` (Dockerfile already uses `cargo -j 1`; first build takes minutes, so run it with `tools/run-wait.sh`), copies `data.example/` to a temp dir under `$HOME` (colima shares only `$HOME`, not `/private/tmp`), runs a container with its own volume on a free port, and starts `caddy run` with `{ admin off }` and a `handle_path /cv/*` block on another free port. Checks run once directly at `/cv/` and once through Caddy, one `PASS`/`FAIL` line each, last line `ALL PASS` or `FAIL n`.

- a: an edit in the Data tab shows `Saved`, is in the API, and survives a reload.
- b: `New` copies the current text; each version keeps its own text after switching; version 1 stays unchanged.
- c: invalid YAML shows `Not saved`, the API keeps the last valid text, reload shows the last valid text.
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
