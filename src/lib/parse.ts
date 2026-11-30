import { DATA_FILES, DatasetError, assembleDataset, fileSchemas, type DataFile } from './dataset';
import type { CvData } from './schema';

/** Browser-safe validation of per-file JSON values (the stored format). No YAML here. */

export interface FileError {
  file: DataFile;
  /** Full message: "path: detail". */
  message: string;
  /** Where inside the file the problem is (for an inline message next to that field). */
  path?: (string | number)[];
  /** The plain problem text without the path. */
  detail?: string;
}
export type CheckResult = { ok: true; value: unknown } | { ok: false; error: FileError };

/** Schema-validate one file's value. Returns the parsed value or the first problem with its path. */
export function checkFile(file: DataFile, value: unknown): CheckResult {
  const r = fileSchemas[file].safeParse(value);
  if (r.success) return { ok: true, value: r.data };
  const i = r.error.issues[0];
  const path = i.path.filter((p): p is string | number => typeof p !== 'symbol');
  return { ok: false, error: { file, message: `${path.join('.') || '(root)'}: ${i.message}`, path, detail: i.message } };
}

export type OpenResult = { ok: true; parsed: Record<DataFile, unknown>; data: CvData } | { ok: false; error: FileError };

/** Validate all files and the cross-file rules (unique ids, preset references). `last` = file just edited. */
export function openFiles(files: Record<DataFile, unknown>, last?: DataFile): OpenResult {
  const parsed = {} as Record<DataFile, unknown>;
  for (const f of DATA_FILES) {
    const r = checkFile(f, files[f]);
    if (!r.ok) return r;
    parsed[f] = r.value;
  }
  try {
    return { ok: true, parsed, data: assembleDataset(parsed, (f) => f, last) };
  } catch (e) {
    if (!(e instanceof DatasetError)) throw e;
    return { ok: false, error: { file: e.file, message: `${e.path.join('.')}: ${e.detail}`, path: e.path, detail: e.detail } };
  }
}
