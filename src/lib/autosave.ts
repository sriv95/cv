import { applyEdit, type EditResult, type Workspace } from './parse';
import type { DataFile } from './dataset';

export type SaveStatus = { state: 'idle' | 'saving' | 'saved' } | { state: 'failed'; message: string };

/** Debounced saver, one pending job per key (last write wins). After `dispose`, jobs run at once. */
export function createAutosave(onStatus: (s: SaveStatus) => void, delay = 800) {
  const jobs = new Map<string, { run: () => Promise<void>; timer: ReturnType<typeof setTimeout> }>();
  let inflight = 0;
  let failed: string | null = null;
  let disposed = false;
  const report = () => onStatus(failed ? { state: 'failed', message: failed } : inflight || jobs.size ? { state: 'saving' } : { state: 'saved' });
  async function exec(run: () => Promise<void>) {
    inflight++;
    try {
      await run();
      failed = null;
    } catch (e) {
      failed = (e as Error).message;
    } finally {
      inflight--;
      report();
    }
  }
  function fire(key: string) {
    const j = jobs.get(key);
    if (!j) return;
    clearTimeout(j.timer);
    jobs.delete(key);
    return exec(j.run);
  }
  return {
    queue(key: string, run: () => Promise<void>) {
      const old = jobs.get(key);
      if (old) clearTimeout(old.timer);
      jobs.set(key, { run, timer: setTimeout(() => void fire(key), disposed ? 0 : delay) });
      report();
    },
    async flush() {
      await Promise.all([...jobs.keys()].map(fire));
    },
    dispose() {
      disposed = true;
      return this.flush();
    },
  };
}
export type Autosave = ReturnType<typeof createAutosave>;

/**
 * Apply an edit and, only when it parses and validates, queue it for saving.
 * Invalid text is never saved: the stored version keeps its last valid text.
 */
export function editAndSave(ws: Workspace, file: DataFile, text: string, save: (f: DataFile, t: string) => void): EditResult {
  const r = applyEdit(ws, file, text);
  if (r.ok) save(file, text);
  return r;
}
