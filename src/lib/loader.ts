import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { z } from 'zod';
import { SECTION_IDS, header, presets, sectionSchemas, type CvData, type SectionId } from './schema';

export class CvDataError extends Error {}

export interface LoadResult {
  data: CvData;
  /** Absolute directory the data was read from. */
  dir: string;
  usedExample: boolean;
  /** Absolute paths of every file read (for watching). */
  files: string[];
}

function read<T extends z.ZodType>(dir: string, file: string, schema: T, files: string[]): z.infer<T> {
  const path = join(dir, file);
  files.push(path);
  if (!existsSync(path)) throw new CvDataError(`${path}: file is missing`);
  let raw: unknown;
  try {
    raw = parse(readFileSync(path, 'utf8'));
  } catch (e) {
    throw new CvDataError(`${path}: invalid YAML: ${(e as Error).message}`);
  }
  const r = schema.safeParse(raw);
  if (!r.success) {
    const msgs = r.error.issues.map((i) => `${path}: ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new CvDataError(msgs.join('\n'));
  }
  return r.data;
}

/** Load and validate data from `dataDir`, or from `exampleDir` when `dataDir` is missing. */
export function loadCvData(dataDir: string, exampleDir: string): LoadResult {
  const usedExample = !existsSync(dataDir);
  const dir = usedExample ? exampleDir : dataDir;
  if (usedExample && !existsSync(exampleDir)) {
    throw new CvDataError(`neither ${dataDir} nor ${exampleDir} exists`);
  }
  const files: string[] = [];
  const h = read(dir, 'header.yaml', header, files);
  const sections = {} as Record<string, unknown>;
  const ids = new Map<string, string>();
  const claim = (id: string, where: string) => {
    const prev = ids.get(id);
    if (prev) throw new CvDataError(`${join(dir, where.split(':')[0])}: ${where}: duplicate id "${id}" (also ${prev})`);
    ids.set(id, where);
  };
  for (const sid of SECTION_IDS) {
    const s = read(dir, `${sid}.yaml`, sectionSchemas[sid], files);
    claim(sid, `${sid}.yaml:(section)`);
    s.items.forEach((item, i) => {
      const it = item as { id: string; bullets?: { id: string }[] };
      claim(it.id, `${sid}.yaml:items.${i}.id`);
      it.bullets?.forEach((b, j) => claim(b.id, `${sid}.yaml:items.${i}.bullets.${j}.id`));
    });
    sections[sid] = { ...s, id: sid };
  }
  const p = read(dir, 'presets.yaml', presets, files).presets;
  const seen = new Set<string>();
  p.forEach((preset, i) => {
    if (seen.has(preset.id)) throw new CvDataError(`${join(dir, 'presets.yaml')}: presets.${i}.id: duplicate preset id "${preset.id}"`);
    seen.add(preset.id);
    preset.include?.forEach((ref, j) => {
      if (!ids.has(ref)) throw new CvDataError(`${join(dir, 'presets.yaml')}: presets.${i}.include.${j}: unknown id "${ref}"`);
    });
  });
  return {
    data: { header: h, sections: sections as CvData['sections'], presets: p, defaultOrder: [...SECTION_IDS] as SectionId[] },
    dir,
    usedExample,
    files,
  };
}
