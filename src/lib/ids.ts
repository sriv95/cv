/** Id helpers for the form editor: ids are made from text, so the user never types one. */

/** Lowercase kebab-case from free text (accents dropped). Empty result: `fallback`. */
export function kebab(text: string, fallback = 'item', max = 40): string {
  const s = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
  return s || fallback;
}

/** A kebab-case id from `text` that is not in `existing` (adds -2, -3, ...). Never changes `existing`. */
export function uniqueId(text: string, existing: Iterable<string>, fallback = 'item'): string {
  const taken = new Set(existing);
  const base = kebab(text, fallback);
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const c = `${base}-${n}`;
    if (!taken.has(c)) return c;
  }
}

/** Every id in use across section files (section, item and bullet ids) and presets. */
export function allIds(files: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [name, v] of Object.entries(files)) {
    const o = v as { items?: { id?: string; bullets?: { id?: string }[] }[]; presets?: { id?: string }[] };
    if (name !== 'header' && name !== 'presets') out.push(name);
    o?.items?.forEach((it) => {
      if (it.id) out.push(it.id);
      it.bullets?.forEach((b) => b.id && out.push(b.id));
    });
    o?.presets?.forEach((p) => p.id && out.push(p.id));
  }
  return out;
}
