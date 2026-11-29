import { LineCounter, isNode, parseDocument, type Document } from 'yaml';
import { DATA_FILES, DatasetError, assembleDataset, fileSchemas, type DataFile } from './dataset';
import type { CvData } from './schema';

/** Browser-safe runtime parse + validate of one data file's YAML text. */

export interface ParseError {
  file: DataFile;
  message: string;
  /** 1-based. Absent only when the problem sits in another file (see `file`). */
  line?: number;
  col?: number;
}
export type ParseResult = { ok: true; value: unknown } | { ok: false; error: ParseError };

/** 1-based line/col of the node at `path`, or of its deepest existing ancestor. */
function locate(doc: Document.Parsed, lc: LineCounter, path: readonly (string | number)[]): { line: number; col: number } {
  for (let n = path.length; n >= 0; n--) {
    const node = n === 0 ? doc.contents : doc.getIn(path.slice(0, n), true);
    if (isNode(node) && node.range) return lc.linePos(node.range[0]);
  }
  return { line: 1, col: 1 };
}

/** Parse one file. Returns the schema-validated value, or the first error with its position. */
export function parseFile(file: DataFile, text: string): ParseResult {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc, prettyErrors: false });
  if (doc.errors.length) {
    const e = doc.errors[0];
    const pos = e.linePos?.[0] ?? lc.linePos(e.pos[0]);
    return { ok: false, error: { file, message: `invalid YAML: ${e.message.split('\n')[0]}`, line: pos.line, col: pos.col } };
  }
  const r = fileSchemas[file].safeParse(doc.toJS());
  if (!r.success) {
    const i = r.error.issues[0];
    const path = i.path.filter((p): p is string | number => typeof p !== 'symbol');
    return { ok: false, error: { file, message: `${path.join('.') || '(root)'}: ${i.message}`, ...locate(doc, lc, path) } };
  }
  return { ok: true, value: r.data };
}

/** Per-file validated values and original text; the runtime copy of the data directory. */
export interface Workspace {
  texts: Record<DataFile, string>;
  values: Record<DataFile, unknown>;
}

/** Build a workspace from original texts (e.g. the build-time raw YAML). Throws on invalid input. */
export function openWorkspace(texts: Record<DataFile, string>): { ws: Workspace; data: CvData } {
  const values = {} as Record<DataFile, unknown>;
  for (const f of DATA_FILES) {
    const r = parseFile(f, texts[f]);
    if (!r.ok) throw new Error(`${f}.yaml:${r.error.line}: ${r.error.message}`);
    values[f] = r.value;
  }
  return { ws: { texts: { ...texts }, values }, data: assembleDataset(values, (f) => `${f}.yaml`) };
}

export type EditResult = { ok: true; ws: Workspace; data: CvData } | { ok: false; error: ParseError };

/**
 * Apply `text` as the new content of `file`: parse it, then validate the whole dataset
 * (cross-file unique ids, preset references). On failure the workspace is unchanged.
 * Reset a file by passing its original text again.
 */
export function applyEdit(ws: Workspace, file: DataFile, text: string): EditResult {
  const r = parseFile(file, text);
  if (!r.ok) return r;
  const values = { ...ws.values, [file]: r.value } as Record<DataFile, unknown>;
  try {
    const data = assembleDataset(values, (f) => `${f}.yaml`, file);
    return { ok: true, ws: { texts: { ...ws.texts, [file]: text }, values }, data };
  } catch (e) {
    if (!(e instanceof DatasetError)) throw e;
    const message = e.detail;
    if (e.file !== file) return { ok: false, error: { file: e.file, message: `${e.file}.yaml: ${message}` } };
    const lc = new LineCounter();
    const doc = parseDocument(text, { lineCounter: lc });
    return { ok: false, error: { file, message, ...locate(doc, lc, e.path) } };
  }
}
