# cv

Local-only static CV generator (Vite + TypeScript + Svelte 5 + Tailwind v4). Personal data lives in data/ (gitignored).


## Data

`data/*.yaml` is read at build time and validated with zod (`src/lib/schema.ts`). Bad data fails dev and build with file, path and message. If `data/` is missing, `data.example/` is used and one warning is printed. Files: `header`, `education`, `skills`, `experience`, `projects`, `awards`, `presets`.

Ids: every item and bullet has an explicit kebab-case `id`; a section's id is its file name. Ids are unique across all files. Presets (`presets.yaml`) are `{id, name, order?, include?}`: `order` lists section ids, `include` lists section/item/bullet ids to show (both optional: default order, show all). Unknown ids fail validation.

## Commands

`npm run dev`, `npm run build`, `npm test`, `npm run typecheck`.
