import { createAutosave, type Autosave, type SaveStatus } from './autosave';
import type { DataFile } from './dataset';
import { openFiles, type FileError } from './parse';
import type { CvData } from './schema';

/**
 * The one place the CV data changes. The form panel and the preview inline edit both call these
 * mutations. A change is applied only if the whole dataset still validates; it then notifies
 * subscribers and queues a debounced save of that file (server mode). Invalid changes are
 * rejected, never saved: the stored data keeps its last valid state.
 */

export type Path = readonly (string | number)[];
export type FileValues = Record<DataFile, unknown>;
export type Mutation = { ok: true } | { ok: false; error: FileError };
export interface Snapshot {
  /** Raw per-file JSON values (what is stored). */
  files: FileValues;
  /** Validated, assembled dataset for rendering. */
  data: CvData;
  status: SaveStatus;
}
export interface StoreOptions {
  /** Saves one file; unset = offline, nothing is saved. */
  put?: (file: DataFile, value: unknown) => Promise<void>;
  /** Debounce in ms (default 800). */
  delay?: number;
}

const bad = (file: DataFile, message: string): Mutation => ({ ok: false, error: { file, message } });

export function createCvStore(initial: FileValues, opts: StoreOptions = {}) {
  const first = openFiles(initial);
  if (!first.ok) throw new Error(`${first.error.file}: ${first.error.message}`);
  let files = initial;
  let data = first.data;
  let status: SaveStatus = { state: opts.put ? 'saved' : 'idle' };
  const subs = new Set<(s: Snapshot) => void>();
  const snap = (): Snapshot => ({ files, data, status });
  const emit = () => subs.forEach((f) => f(snap()));
  /** Shared with other saves (e.g. layout) so `status` covers everything pending. */
  const saver: Autosave | undefined = opts.put
    ? createAutosave((s) => ((status = s), emit()), opts.delay)
    : undefined;

  /** Clone `file`, run `edit` on the clone, validate everything, then commit and queue the save. */
  function mutate(file: DataFile, edit: (root: unknown) => unknown): Mutation {
    let next: unknown;
    try {
      next = edit(structuredClone(files[file]));
    } catch (e) {
      return bad(file, (e as Error).message);
    }
    const nextFiles = { ...files, [file]: next };
    const r = openFiles(nextFiles, file);
    if (!r.ok) return r;
    files = nextFiles;
    data = r.data;
    saver?.queue(`file:${file}`, () => opts.put!(file, next));
    emit();
    return { ok: true };
  }

  /** Walk to the container at `path` (all but the last step) and return it with the last key. */
  function parent(root: unknown, path: Path): [Record<string | number, unknown>, string | number] {
    if (!path.length) throw new Error('empty path');
    let cur = root as Record<string | number, unknown>;
    for (const k of path.slice(0, -1)) {
      const n = cur?.[k];
      if (n === null || typeof n !== 'object') throw new Error(`no such path: ${path.join('.')}`);
      cur = n as Record<string | number, unknown>;
    }
    if (cur === null || typeof cur !== 'object') throw new Error(`no such path: ${path.join('.')}`);
    return [cur, path[path.length - 1]];
  }
  /** `create`: an absent optional list (key missing; the schema reads it as empty) is added as []. */
  function list(root: unknown, path: Path, create = false): unknown[] {
    let cur = root as unknown;
    if (create && path.length) {
      const [p, k] = parent(root, path);
      if (!Array.isArray(p) && !(k in p)) p[k] = [];
    }
    for (const k of path) cur = (cur as Record<string | number, unknown> | undefined)?.[k];
    if (!Array.isArray(cur)) throw new Error(`not a list: ${path.join('.') || '(root)'}`);
    return cur;
  }

  return {
    get files() { return files; },
    get data() { return data; },
    get status() { return status; },
    /** Calls `fn` now and after every change or status change. Returns unsubscribe. */
    subscribe(fn: (s: Snapshot) => void) {
      subs.add(fn);
      fn(snap());
      return () => void subs.delete(fn);
    },
    /** Set the value at `path` inside `file` (e.g. updateAt('header', ['name'], 'Sam')). */
    updateAt(file: DataFile, path: Path, value: unknown): Mutation {
      return mutate(file, (root) => {
        const [p, k] = parent(root, path);
        if (!(k in p)) throw new Error(`no such path: ${path.join('.')}`);
        p[k] = value;
        return root;
      });
    },
    /** Like updateAt, but also creates a missing key; `undefined` removes the key (optional fields). */
    setAt(file: DataFile, path: Path, value: unknown): Mutation {
      return mutate(file, (root) => {
        const [p, k] = parent(root, path);
        if (value === undefined) {
          if (Array.isArray(p)) throw new Error('cannot remove a list item here');
          delete p[k];
        } else p[k] = value;
        return root;
      });
    },
    /** Insert `value` into the list at `listPath` at `index` (default: end). */
    addEntry(file: DataFile, listPath: Path, value: unknown, index?: number): Mutation {
      return mutate(file, (root) => {
        const l = list(root, listPath, true);
        l.splice(index ?? l.length, 0, value);
        return root;
      });
    },
    /** Remove the entry at `index` of the list at `listPath`. */
    deleteEntry(file: DataFile, listPath: Path, index: number): Mutation {
      return mutate(file, (root) => {
        const l = list(root, listPath);
        if (index < 0 || index >= l.length) throw new Error(`no entry ${index}`);
        l.splice(index, 1);
        return root;
      });
    },
    /** Move the entry at `from` to position `to` within the list at `listPath`. */
    moveEntry(file: DataFile, listPath: Path, from: number, to: number): Mutation {
      return mutate(file, (root) => {
        const l = list(root, listPath);
        if (from < 0 || from >= l.length || to < 0 || to >= l.length) throw new Error('index out of range');
        l.splice(to, 0, ...l.splice(from, 1));
        return root;
      });
    },
    /** Other saves (layout) queue here so one status covers all. Undefined offline. */
    saver,
    flush: async () => void (await saver?.flush()),
    dispose: () => saver?.dispose(),
  };
}
export type CvStore = ReturnType<typeof createCvStore>;
