import type { DataFile } from '../dataset';
import type { CvStore, Path } from '../store';

/** Shared context for form components. */
export interface Ctx {
  store: CvStore;
  file: DataFile;
}
export type { Path };

export const inputCls =
  'g-input w-full rounded-md px-2 py-1 text-xs';
export const btnCls =
  'g-btn rounded-md px-2 py-1 text-xs font-medium disabled:pointer-events-none disabled:opacity-40';
export const errCls = 'g-err mt-0.5 text-xs';
