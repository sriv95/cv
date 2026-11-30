import type { Contact, PaperId } from './selection';
import type { OrderState } from './order';
import type { TextMode } from './photo';

/** Per-version layout saved via the API (JSON object). */
export interface Layout {
  preset: string;
  paper: PaperId;
  photoOn: boolean;
  photoMode: TextMode;
  selected: string[];
  order: OrderState;
  contacts: Pick<Contact, 'key' | 'text' | 'on'>[];
}

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const strs = (x: unknown) => (Array.isArray(x) && x.every((s) => typeof s === 'string') ? (x as string[]) : undefined);

/** Defensive read of a stored layout: any field that is missing or malformed is left out. */
export function readLayout(raw: unknown): Partial<Layout> {
  if (!isObj(raw)) return {};
  const out: Partial<Layout> = {};
  if (typeof raw.preset === 'string') out.preset = raw.preset;
  if (raw.paper === 'a4' || raw.paper === 'letter') out.paper = raw.paper;
  if (typeof raw.photoOn === 'boolean') out.photoOn = raw.photoOn;
  if (raw.photoMode === 'page' || raw.photoMode === 'remaining') out.photoMode = raw.photoMode;
  const sel = strs(raw.selected);
  if (sel) out.selected = sel;
  const o = raw.order;
  if (isObj(o) && strs(o.sections) && isObj(o.children) && Object.values(o.children).every((v) => strs(v))) out.order = o as unknown as OrderState;
  if (Array.isArray(raw.contacts) && raw.contacts.every((c) => isObj(c) && typeof c.key === 'string' && typeof c.text === 'string' && typeof c.on === 'boolean'))
    out.contacts = raw.contacts as Layout['contacts'];
  return out;
}

/** Contacts after a header change: keep order and on/off, take text from the header; add new keys. */
export function mergeContacts(current: readonly Contact[], fresh: readonly Contact[]): Contact[] {
  return [
    ...current.filter((c) => fresh.some((f) => f.key === c.key)).map((c) => ({ ...c, ...fresh.find((f) => f.key === c.key)!, on: c.on })),
    ...fresh.filter((f) => !current.some((c) => c.key === f.key)),
  ];
}

/** Contacts restored from a saved layout: saved order, text and on/off over the header's contacts. */
export function restoreContacts(saved: Layout['contacts'] | undefined, fresh: readonly Contact[]): Contact[] {
  if (!saved) return [...fresh];
  const known = saved.filter((s) => fresh.some((f) => f.key === s.key));
  return [
    ...known.map((s) => ({ ...fresh.find((f) => f.key === s.key)!, text: s.text, on: s.on })),
    ...fresh.filter((f) => !known.some((s) => s.key === f.key)),
  ];
}
