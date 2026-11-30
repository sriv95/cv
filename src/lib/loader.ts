import { existsSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { parse } from 'yaml';
import { DATA_FILES, CvDataError, assembleDataset, fileSchemas, type DataFile } from './dataset';
import type { CvData } from './schema';

export { CvDataError };

export interface LoadResult {
  data: CvData;
  /** Absolute directory the data was read from. */
  dir: string;
  usedExample: boolean;
  /** Absolute paths of every file read (for watching). */
  files: string[];
  /** Raw YAML text of each file, as read. */
  texts: Record<DataFile, string>;
  /** Validated value of each file (what the app stores as JSON). */
  values: Record<DataFile, unknown>;
  /** Data URL of header.photo (original bytes), when set. */
  photoUrl?: string;
}

const MIME: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

function read(dir: string, file: DataFile, files: string[], texts: Record<DataFile, string>): unknown {
  const path = join(dir, `${file}.yaml`);
  files.push(path);
  if (!existsSync(path)) throw new CvDataError(`${path}: file is missing`);
  let raw: unknown;
  try {
    texts[file] = readFileSync(path, 'utf8');
    raw = parse(texts[file]);
  } catch (e) {
    throw new CvDataError(`${path}: invalid YAML: ${(e as Error).message}`);
  }
  const r = fileSchemas[file].safeParse(raw);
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
  const values = {} as Record<DataFile, unknown>;
  const texts = {} as Record<DataFile, string>;
  for (const f of DATA_FILES) values[f] = read(dir, f, files, texts);
  const data = assembleDataset(values, (f) => join(dir, `${f}.yaml`));
  let photoUrl: string | undefined;
  if (data.header.photo) {
    const p = join(dir, data.header.photo);
    files.push(p);
    if (!existsSync(p)) throw new CvDataError(`${join(dir, 'header.yaml')}: photo: file is missing: ${p}`);
    photoUrl = `data:${MIME[extname(p).toLowerCase()]};base64,${readFileSync(p).toString('base64')}`;
  }
  return {
    data,
    photoUrl,
    values,
    dir,
    usedExample,
    files,
    texts,
  };
}
