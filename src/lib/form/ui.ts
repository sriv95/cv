import type { DataFile } from '../dataset';
import type { CvStore, Path } from '../store';

/** Shared context for form components. */
export interface Ctx {
  store: CvStore;
  file: DataFile;
}
export type { Path };

export const inputCls =
  'w-full rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-900 focus-visible:outline-2 focus-visible:outline-accent-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100';
export const btnCls =
  'rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:pointer-events-none disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800';
export const errCls = 'mt-0.5 text-xs text-red-700 dark:text-red-400';
