# cv: developer notes

Local-only static CV generator (Vite + TypeScript + Svelte 5 + Tailwind v4). Personal data lives in `data/` (gitignored). For the end-user guide, see [../README.md](../README.md).

## Layout

- `src/`: the Svelte UI. `main.ts`, `App.svelte`, `Resume.svelte`, `Root.svelte`, and `lib/` (schema, loader, store, API client, data panel, version bar).
- `server/`: Rust server (axum + SQLite). `server/src/lib.rs`, `server/src/main.rs`, tests in `server/tests/api.rs`.
- `vite-plugin-cv-data.ts`: exposes the validated data as the virtual module `virtual:cv-data` at build time. Env `CV_DATA_DIR` points it at another data folder (the verify scripts use this to build from a scratch copy).
- `data.example/`: placeholder data, used when `data/` is missing.
- `deploy/compose.yaml`: compose file for the server image.
- `Dockerfile`: three stages (Node builds the UI, Rust builds the server, `FROM scratch` image).
- `skills/verify-cv/`: real-browser verify scripts (Playwright). See its `SKILL.md`.
- `tests/`: Vitest tests.

## Data

`data/*.yaml` is read at build time and validated with zod (`src/lib/schema.ts`). Bad data fails dev and build with file, path and message. If `data/` is missing, `data.example/` is used and one warning is printed. Files: `header`, `education`, `skills`, `experience`, `projects`, `awards`, `presets`.

Ids: every item and bullet has an explicit kebab-case `id`; a section's id is its file name. Ids are unique across all files. Presets (`presets.yaml`) are `{id, name, order?, include?}`: `order` lists section ids, `include` lists section/item/bullet ids to show (both optional: default order, show all). Unknown ids fail validation.

## Commands

`npm run dev`, `npm run build`, `npm test`, `npm run typecheck`.

Also in `package.json`: `npm run preview` and the verify scripts `npm run verify`, `verify:photo`, `verify:overflow`, `verify:edit`, `verify:awards`, `verify:datatree`, `verify:zoom`, `verify:server`. One-time setup for them: `npx playwright install chromium`.

Dev: the app uses `base: '/cv/'` and calls relative `api/...`. `vite.config.ts` proxies these to `CV_SERVER` (default `http://127.0.0.1:8095`), so run `cargo run` in `server/` alongside `npm run dev`.

## Server (Docker)

The app runs as a Rust server (`server/`, axum + SQLite) that serves the built UI and stores CV versions in a SQLite file. The image is `FROM scratch`: the static `cv-server` binary and `dist/`.

Server env (defaults): `CV_DB` (`/data/cv.db`), `CV_SEED` (`/seed`), `CV_DIST` (`dist`), `CV_ADDR` (`0.0.0.0:8095`).

Build (from the repo root; the Rust step uses one job to fit a small VM):

```
docker build -t cv-server:dev .
```

Run with compose (project name `cv`, port on `127.0.0.1:8095` only, DB in the named volume `cv-db`, `data/` mounted read-only at `/seed`):

```
docker compose -f deploy/compose.yaml up -d
```

The app answers at `http://127.0.0.1:8095/cv/` directly, and at `/` for a proxy that strips the `/cv` prefix.

Seed: set `CV_SEED_DIR` to use another seed folder (default `../data`, relative to `deploy/`). On the first start with an empty DB, the server imports `/seed` (your `data/`) as version `main`. It never re-imports after that, so later edits to `data/` do not reach the DB.

Export: `GET /api/versions/{id}/export` returns a zip of one version (served under `/cv/` as `/cv/api/versions/{id}/export`). The UI has no zip button. Its Export PDF button calls `window.print`.

Backup: for the whole DB, run an online SQLite backup into the volume and copy it out:

```
docker exec cv-cv-1 /cv-server backup /data/backup.db
docker cp cv-cv-1:/data/backup.db ./cv-backup.db
```

Healthcheck: `cv-server healthcheck` requests `/healthz` on the local port (the image has no shell or curl).

Caddy: inside the existing `:80` block, before the catch-all `handle`. Check with `caddy validate`, apply with `caddy reload`.

```
	@cv_denied {
		path /cv /cv/*
		not remote_ip 100.64.0.0/10 127.0.0.1/8
	}
	respond @cv_denied 403
	redir /cv /cv/
	handle_path /cv/* {
		reverse_proxy localhost:8095
	}
```
