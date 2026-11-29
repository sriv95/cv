import type { CvData, Preset, SectionId } from './schema';
import { buildTree, initialSelection, sectionOrder, type TreeNode } from './selection';

/**
 * Manual order state. `sections` is the section order; `children[parentId]` is the order of
 * a section's items or an item's bullets (ids). Skill groups are the items of `skills`.
 * Header contacts are a plain array: use `moveBy` / `moveTo` on it directly.
 */
export interface OrderState {
  sections: SectionId[];
  children: Record<string, string[]>;
}
export interface CvState {
  selected: Set<string>;
  order: OrderState;
}

/** Move element at `from` to index `to` (clamped; returns a new array). */
export function moveTo<T>(list: readonly T[], from: number, to: number): T[] {
  const out = [...list];
  if (from < 0 || from >= out.length || out.length === 0) return out;
  const [x] = out.splice(from, 1);
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x);
  return out;
}
/** Move element at `index` by `delta` (up = -1, down = +1), clamped at the ends. */
export function moveBy<T>(list: readonly T[], index: number, delta: number): T[] {
  return moveTo(list, index, index + delta);
}

function childOrder(tree: Record<SectionId, TreeNode>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  const walk = (n: TreeNode) => {
    if (n.children.length) out[n.id] = n.children.map((c) => c.id);
    n.children.forEach(walk);
  };
  Object.values(tree).forEach(walk);
  return out;
}

/** Data order for items and bullets; sections in the preset's order (or the default). */
export function initialOrder(data: CvData, preset?: Preset): OrderState {
  return { sections: sectionOrder(data, preset), children: childOrder(buildTree(data)) };
}

/** Fresh state for a preset: its selection and its order. Picking a preset resets manual order. */
export function presetState(data: CvData, preset?: Preset): CvState {
  return { selected: initialSelection(data, preset), order: initialOrder(data, preset) };
}

/** Reorder one node among its siblings. `parent` is a section id, an item id, or null for sections. */
export function moveNode(order: OrderState, parent: string | null, id: string, to: number | { by: number }): OrderState {
  const list: readonly string[] = parent === null ? order.sections : (order.children[parent] ?? []);
  const from = list.indexOf(id);
  if (from < 0) return order;
  const target = typeof to === 'number' ? to : from + to.by;
  const next = moveTo(list, from, target);
  return parent === null
    ? { ...order, sections: next as SectionId[] }
    : { ...order, children: { ...order.children, [parent]: next } };
}
export const moveNodeUp = (o: OrderState, parent: string | null, id: string) => moveNode(o, parent, id, { by: -1 });
export const moveNodeDown = (o: OrderState, parent: string | null, id: string) => moveNode(o, parent, id, { by: 1 });

type Obj = Record<string, unknown> & { id: string };
export interface RenderItem extends Obj {
  bullets: { id: string; text: string }[];
}
export interface RenderSection {
  id: SectionId;
  title: string;
  items: RenderItem[];
}

/** What the preview renders: selected nodes only, each level in its manual order. */
export function applyOrder(data: CvData, selected: ReadonlySet<string>, order: OrderState): RenderSection[] {
  const rank = <T extends { id: string }>(xs: readonly T[], ids: readonly string[] | undefined) => {
    const pos = new Map((ids ?? []).map((id, i) => [id, i]));
    return [...xs].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity));
  };
  const out: RenderSection[] = [];
  for (const sid of order.sections) {
    if (!selected.has(sid)) continue;
    const sec = data.sections[sid];
    const items = (sec.items as unknown as (Obj & { bullets?: { id: string; text: string }[] })[]).filter((i) => selected.has(i.id));
    out.push({
      id: sid,
      title: sec.title,
      items: rank(items, order.children[sid]).map((it) => ({
        ...it,
        bullets: rank((it.bullets ?? []).filter((b) => selected.has(b.id)), order.children[it.id]),
      })),
    });
  }
  return out;
}

/**
 * Carry state over to new valid data. Ids that still exist keep selection and order; removed
 * ids are dropped; new ids are appended in data order, selected when their parent is selected.
 */
export function reconcile(prev: CvState, data: CvData): CvState {
  const tree = buildTree(data);
  const known = new Set<string>();
  const mark = (n: TreeNode) => (known.add(n.id), n.children.forEach(mark));
  Object.values(tree).forEach(mark);
  const prevKnown = new Set<string>([...Object.values(prev.order.children).flat(), ...prev.order.sections]);

  const selected = new Set([...prev.selected].filter((id) => known.has(id)));
  const children: Record<string, string[]> = {};
  const walk = (n: TreeNode) => {
    if (!n.children.length) return;
    const dataIds = n.children.map((c) => c.id);
    const kept = (prev.order.children[n.id] ?? []).filter((id) => dataIds.includes(id));
    const added = dataIds.filter((id) => !kept.includes(id));
    children[n.id] = [...kept, ...added];
    for (const id of added) if (!prevKnown.has(id) && !prev.selected.has(id) && selected.has(n.id)) selected.add(id);
    n.children.forEach(walk);
  };
  Object.values(tree).forEach(walk);
  const sections = [
    ...prev.order.sections.filter((s) => data.defaultOrder.includes(s)),
    ...data.defaultOrder.filter((s) => !prev.order.sections.includes(s)),
  ];
  return { selected, order: { sections, children } };
}
