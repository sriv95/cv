---
name: verify-cv
description: Drives the local CV generator (Vite + Svelte web app) in headless Chromium and checks the real print PDF, paper sizes, toggling, header, fonts and presets. Use after changing src/, print CSS, fonts or data handling, or when asked to verify or smoke test the CV app.
---

# verify-cv

Surface: web app, left panel plus paper preview, Export button calls `window.print`.

## Run

    npm run verify            # same as: node skills/verify-cv/verify.mjs [outDir]

One-time: `npx playwright install chromium`. Needs `data/` (real, gitignored) or a copy of `data.example/`.

The script builds, starts `vite preview` on a random port (4300-4799, killed by PID at exit), drives the page, and prints one `PASS`/`FAIL` line per check. Exit 0 only if all pass. Default out dir is the Space scratchpad; pass another path to change it. Evidence (PDFs, `default.png`) goes there, never into the repo.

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

## Gotchas

- `pdftotext`, `pdfinfo`, `pdffonts` may be missing; the script uses `pdfjs-dist` and scans the PDF bytes for `/FontName`.
- Font names are read from raw bytes: if Chromium starts compressing descriptors, g1 fails; switch to a different check.
- If real data overflows one page, a1 fails: that is a true result. Trim items or use a preset, then rerun.
- The overflow branch (more than 1 page) is only exercised when the default data overflows.
- Do not name verification files `*.test.ts` or put them in `tests/`: vitest would run them.

## Cleanup

The script kills its own server. Check: `pgrep -fl "vite preview"` prints nothing.
