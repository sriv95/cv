import type { CvData, Header, Preset, SectionId } from './schema';

export type NodeKind = 'section' | 'item' | 'bullet';
export interface TreeNode {
  id: string;
  kind: NodeKind;
  label: string;
  children: TreeNode[];
}

/** Tree id of an education item's coursework line (toggled like a bullet). */
export const courseworkId = (itemId: string) => `${itemId}-coursework`;

/** Printed text of a coursework list; undefined when absent or empty. */
export function courseworkText(list?: readonly string[]): string | undefined {
  const t = (list ?? []).map((c) => c.trim()).filter(Boolean).join(', ');
  return t || undefined;
}

function itemLabel(sid: SectionId, item: Record<string, unknown>): string {
  const s = (k: string) => String(item[k] ?? '');
  switch (sid) {
    case 'education':
      return `${s('org')} - ${s('degree')}`;
    case 'skills':
      return s('label');
    case 'experience':
      return `${s('role')} | ${s('org')}`;
    case 'projects':
      return s('name');
    case 'awards':
      return s('text');
  }
}

/** Section > item > bullet tree, in data order (not display order). */
export function buildTree(data: CvData): Record<SectionId, TreeNode> {
  const out = {} as Record<SectionId, TreeNode>;
  for (const sid of data.defaultOrder) {
    const sec = data.sections[sid];
    out[sid] = {
      id: sid,
      kind: 'section',
      label: sec.title,
      children: (sec.items as unknown as (Record<string, unknown> & { id: string; bullets?: { id: string; text: string }[] })[]).map(
        (it) => ({
          id: it.id,
          kind: 'item' as const,
          label: itemLabel(sid, it),
          children: [
            ...(sid === 'education' && courseworkText(it.coursework as string[] | undefined)
              ? [{ id: courseworkId(it.id), kind: 'bullet' as const, label: `Coursework: ${courseworkText(it.coursework as string[])}`, children: [] }]
              : []),
            ...(it.bullets ?? []).map((b) => ({ id: b.id, kind: 'bullet' as const, label: b.text, children: [] })),
          ],
        }),
      ),
    };
  }
  return out;
}

function descendants(n: TreeNode, out: string[] = []): string[] {
  for (const c of n.children) {
    out.push(c.id);
    descendants(c, out);
  }
  return out;
}

function parents(tree: Record<SectionId, TreeNode>): Map<string, string> {
  const m = new Map<string, string>();
  const walk = (n: TreeNode) => n.children.forEach((c) => (m.set(c.id, n.id), walk(c)));
  Object.values(tree).forEach(walk);
  return m;
}

function find(tree: Record<SectionId, TreeNode>, id: string): TreeNode | undefined {
  const walk = (n: TreeNode): TreeNode | undefined =>
    n.id === id ? n : n.children.map(walk).find(Boolean);
  for (const s of Object.values(tree)) {
    const r = walk(s);
    if (r) return r;
  }
}

/**
 * Checked ids for a preset. No preset or no `include`: everything.
 * Otherwise a listed id is checked, and so are its ancestors. A listed node with no listed
 * child shows all its children; with listed children it shows only those (most specific wins).
 */
export function initialSelection(data: CvData, preset?: Preset): Set<string> {
  const tree = buildTree(data);
  const out = new Set<string>();
  const all = (n: TreeNode) => (out.add(n.id), descendants(n).forEach((d) => out.add(d)));
  if (!preset?.include) {
    Object.values(tree).forEach(all);
    return out;
  }
  const par = parents(tree);
  const listed = new Set<string>();
  for (const id of preset.include) {
    for (let cur: string | undefined = id; cur; cur = par.get(cur)) listed.add(cur);
  }
  const walk = (n: TreeNode) => {
    if (!listed.has(n.id)) return;
    out.add(n.id);
    if (n.children.some((c) => listed.has(c.id))) n.children.forEach(walk);
    else descendants(n).forEach((d) => out.add(d));
  };
  Object.values(tree).forEach(walk);
  return out;
}

/** Toggle one node. Checking checks its ancestors and descendants; unchecking unchecks descendants. */
export function toggle(data: CvData, selected: ReadonlySet<string>, id: string): Set<string> {
  const tree = buildTree(data);
  const node = find(tree, id);
  const next = new Set(selected);
  if (!node) return next;
  if (selected.has(id)) {
    next.delete(id);
    descendants(node).forEach((d) => next.delete(d));
  } else {
    next.add(id);
    descendants(node).forEach((d) => next.add(d));
    const par = parents(tree);
    for (let p = par.get(id); p; p = par.get(p)) next.add(p);
  }
  return next;
}

/** Section display order: preset order first, then any section it omits, else the default. */
export function sectionOrder(data: CvData, preset?: Preset): SectionId[] {
  const o = preset?.order ?? [];
  return [...o, ...data.defaultOrder.filter((s) => !o.includes(s))];
}

/** Move element at `index` by `delta` (clamped, returns a new array). */
export function move<T>(list: readonly T[], index: number, delta: number): T[] {
  const to = index + delta;
  const out = [...list];
  if (index < 0 || index >= out.length || to < 0 || to >= out.length) return out;
  const [x] = out.splice(index, 1);
  out.splice(to, 0, x);
  return out;
}

export type ContactKey = 'address' | 'phone' | 'email' | 'github' | 'linkedin';
export interface Contact {
  key: ContactKey;
  label: string;
  text: string;
  on: boolean;
}

const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '');

/** `tel:` href from a phone text: digits and a leading + only. Undefined when no digits. */
export function telHref(text: string): string | undefined {
  const t = text.trim();
  const digits = t.replace(/\D/g, '');
  return digits ? `tel:${t.startsWith('+') ? '+' : ''}${digits}` : undefined;
}

/** Link target for a contact: mailto for email, tel for phone, header URL for github/linkedin; none for address. */
export function contactHref(c: Contact, h: Header): string | undefined {
  switch (c.key) {
    case 'email':
      return c.text.trim() ? `mailto:${c.text.trim()}` : undefined;
    case 'phone':
      return telHref(c.text);
    case 'github':
      return h.github;
    case 'linkedin':
      return h.linkedin;
    default:
      return undefined;
  }
}

const phoneText = (p?: string) => (p === undefined || p.trim().toUpperCase() === 'TODO' ? '' : p.trim());

/** Header contact fields in fixed default order, all on; github/linkedin shown without scheme. */
export function initialContacts(h: Header): Contact[] {
  return [
    { key: 'address', label: 'Address', text: h.address, on: true },
    { key: 'phone', label: 'Phone', text: phoneText(h.phone), on: true },
    { key: 'email', label: 'Email', text: h.email, on: true },
    { key: 'github', label: 'GitHub', text: shortUrl(h.github), on: true },
    { key: 'linkedin', label: 'LinkedIn', text: shortUrl(h.linkedin), on: true },
  ];
}

/** Contacts to print: enabled, with non-blank text, in current order. */
export function visibleContacts(c: readonly Contact[]): Contact[] {
  return c.filter((x) => x.on && x.text.trim() !== '');
}

export type PaperId = 'a4' | 'letter';
export interface Paper {
  id: PaperId;
  label: string;
  /** CSS `@page size` keyword. */
  css: string;
  widthMm: number;
  heightMm: number;
}
export const PAPERS: Record<PaperId, Paper> = {
  a4: { id: 'a4', label: 'A4', css: 'A4', widthMm: 210, heightMm: 297 },
  letter: { id: 'letter', label: 'Letter', css: 'letter', widthMm: 215.9, heightMm: 279.4 },
};
/** Page margin, same on screen preview and in print (`@page margin`). */
export const MARGIN_MM = 15;
const PX_PER_MM = 96 / 25.4;

export interface Fit {
  /** Content height / printable page height. 1 = exactly one full page. */
  ratio: number;
  pages: number;
  overflow: boolean;
}

/** How full one page is, from the laid-out content height in CSS px. */
export function fit(contentPx: number, paper: Paper): Fit {
  const printable = (paper.heightMm - 2 * MARGIN_MM) * PX_PER_MM;
  const ratio = Math.max(0, contentPx) / printable;
  return { ratio, pages: Math.max(1, Math.ceil(ratio - 1e-6)), overflow: ratio > 1 + 1e-6 };
}

/** `?preset=<id>` lookup; unknown or missing gives undefined. */
export function presetFromSearch(search: string, presets: readonly Preset[]): Preset | undefined {
  const id = new URLSearchParams(search).get('preset');
  return presets.find((p) => p.id === id);
}
