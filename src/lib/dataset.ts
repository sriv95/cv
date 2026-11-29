import { SECTION_IDS, header, presets, sectionSchemas, type CvData, type SectionId } from './schema';

/** Browser-safe: no node imports. Shared by the build-time loader and the runtime editor. */

export const DATA_FILES = ['header', ...SECTION_IDS, 'presets'] as const;
export type DataFile = (typeof DATA_FILES)[number];

export const fileSchemas = { header, ...sectionSchemas, presets } as const;

export class CvDataError extends Error {}

/** A dataset-level problem: names the file and the path inside it, plus the plain message. */
export class DatasetError extends CvDataError {
  constructor(
    public file: DataFile,
    public path: (string | number)[],
    public detail: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Build CvData from per-file validated values and check cross-file rules (unique ids, presets
 * pointing at known ids). `label` turns a file into the prefix used in messages. `last` is claimed
 * last, so a duplicate id is reported in that file (the one just edited).
 */
export function assembleDataset(values: Record<DataFile, unknown>, label: (f: DataFile) => string, last?: DataFile): CvData {
  const fail = (file: DataFile, path: (string | number)[], detail: string, where = path.join('.')) => {
    throw new DatasetError(file, path, detail, `${label(file)}: ${where}: ${detail}`);
  };
  const sections = {} as Record<string, unknown>;
  const ids = new Map<string, string>();
  const claim = (id: string, file: DataFile, path: (string | number)[], where: string) => {
    const prev = ids.get(id);
    if (prev) fail(file, path, `duplicate id "${id}" (also ${prev})`, where);
    ids.set(id, `${file}.yaml:${path.join('.')}`);
  };
  const order = [...SECTION_IDS].sort((a, b) => Number(a === last) - Number(b === last));
  for (const sid of order) {
    const s = values[sid] as { items: { id: string; bullets?: { id: string }[] }[] };
    ids.has(sid) || ids.set(sid, `${sid}.yaml:(section)`);
    s.items.forEach((it, i) => {
      claim(it.id, sid, ['items', i, 'id'], `${sid}.yaml:items.${i}.id`);
      it.bullets?.forEach((b, j) =>
        claim(b.id, sid, ['items', i, 'bullets', j, 'id'], `${sid}.yaml:items.${i}.bullets.${j}.id`),
      );
    });
    sections[sid] = { ...s, id: sid };
  }
  const byId = (a: string, b: string) => SECTION_IDS.indexOf(a as SectionId) - SECTION_IDS.indexOf(b as SectionId);
  const sorted = Object.fromEntries(Object.entries(sections).sort(([a], [b]) => byId(a, b)));
  const p = (values.presets as { presets: CvData['presets'] }).presets;
  const seen = new Set<string>();
  p.forEach((preset, i) => {
    if (seen.has(preset.id)) fail('presets', ['presets', i, 'id'], `duplicate preset id "${preset.id}"`);
    seen.add(preset.id);
    preset.include?.forEach((ref, j) => {
      if (!ids.has(ref)) fail('presets', ['presets', i, 'include', j], `unknown id "${ref}"`);
    });
  });
  return {
    header: values.header as CvData['header'],
    sections: sorted as CvData['sections'],
    presets: p,
    defaultOrder: [...SECTION_IDS] as SectionId[],
  };
}
