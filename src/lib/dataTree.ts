import type { DataFile } from './dataset';

/**
 * Stable DOM hook of a Data-tab element: `data-path="<file>"` for a section, `<file>:items.0` for a
 * card, `<file>:items.0.role` for a field. Paths are the ones the preview's inline edit uses.
 */
export const dataPathAttr = (file: DataFile, path: readonly (string | number)[] = []) =>
  path.length ? `${file}:${path.join('.')}` : file;

/** Tree ids to expand so the field at `file`/`path` is visible: the section, plus the item card (`items.N...`). */
export function revealIds(file: DataFile, path: readonly (string | number)[], files: Record<string, unknown>): string[] {
  const out: string[] = [file];
  if (path[0] === 'items' && typeof path[1] === 'number') {
    const items = (files[file] as { items?: { id: string }[] } | undefined)?.items;
    const id = items?.[path[1]]?.id;
    if (id) out.push(id);
  }
  return out;
}
