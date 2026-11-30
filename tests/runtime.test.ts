import { describe, expect, it } from 'vitest';
import { applyOrder, initialOrder, moveNode, moveNodeDown, moveNodeUp, moveTo, presetState, reconcile } from '../src/lib/order';
import { createCvStore } from '../src/lib/store';
import { goodFiles } from './files';

const open = () => {
  const store = createCvStore(goodFiles());
  return { store, data: store.data };
};

describe('store mutations', () => {
  it('updateAt applies a valid edit and notifies', () => {
    const { store } = open();
    let seen = '';
    store.subscribe((s) => (seen = s.data.header.name));
    expect(store.updateAt('header', ['name'], 'Sam Changed').ok).toBe(true);
    expect(store.data.header.name).toBe('Sam Changed');
    expect(seen).toBe('Sam Changed');
  });

  it('rejects a schema-invalid edit with the path, state unchanged', () => {
    const { store, data } = open();
    const r = store.updateAt('header', ['email'], 'not-an-email');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ file: 'header' });
    if (!r.ok) expect(r.error.message).toMatch(/^email:/);
    expect(store.data).toBe(data);
  });

  it('rejects a duplicate id across files', () => {
    const { store } = open();
    const r = store.updateAt('skills', ['items', 0, 'id'], 'exp-example-co');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.message).toMatch(/duplicate id "exp-example-co"/);
  });

  it('rejects a preset pointing at a removed id', () => {
    const { store } = open();
    const r = store.updateAt('experience', ['items', 0, 'id'], 'renamed');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ file: 'presets' });
  });

  it('add, move and delete entries', () => {
    const { store } = open();
    const first = store.data.sections.skills.items.map((i) => i.id);
    const item = structuredClone(store.files.skills as { items: unknown[] }).items[0] as { id: string };
    expect(store.addEntry('skills', ['items'], { ...item, id: 'skill-new' }).ok).toBe(true);
    expect(store.data.sections.skills.items.map((i) => i.id)).toEqual([...first, 'skill-new']);
    expect(store.moveEntry('skills', ['items'], 2, 0).ok).toBe(true);
    expect(store.data.sections.skills.items[0].id).toBe('skill-new');
    expect(store.deleteEntry('skills', ['items'], 0).ok).toBe(true);
    expect(store.data.sections.skills.items.map((i) => i.id)).toEqual(first);
    expect(store.deleteEntry('skills', ['items'], 9).ok).toBe(false);
    expect(store.deleteEntry('skills', ['nope'], 0).ok).toBe(false);
  });
});

describe('order', () => {
  const { data } = open();
  const exp = data.sections.experience.items[0].id;

  it('reorders items within a section', () => {
    const o = initialOrder(data);
    const ids = o.children.skills;
    expect(moveNodeDown(o, 'skills', ids[0]).children.skills).toEqual([ids[1], ids[0]]);
    expect(moveNodeUp(o, 'skills', ids[0]).children.skills).toEqual(ids);
    const sel = presetState(data).selected;
    const out = applyOrder(data, sel, moveNodeDown(o, 'skills', ids[0]));
    expect(out.find((s) => s.id === 'skills')!.items.map((i) => i.id)).toEqual([ids[1], ids[0]]);
  });

  it('reorders bullets within an item and sections', () => {
    const o = initialOrder(data);
    const b = o.children[exp];
    const o2 = moveNode(o, exp, b[1], 0);
    expect(o2.children[exp]).toEqual([b[1], b[0], ...b.slice(2)]);
    const out = applyOrder(data, presetState(data).selected, o2);
    expect(out.find((s) => s.id === 'experience')!.items[0].bullets[0].id).toBe(b[1]);
    expect(moveNode(o, null, 'awards', 0).sections[0]).toBe('awards');
    expect(moveTo(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  });

  it('applyOrder hides unselected nodes', () => {
    const st = presetState(data, data.presets.find((p) => p.id === 'short'));
    const out = applyOrder(data, st.selected, st.order);
    expect(out.map((s) => s.id)).toEqual(['education', 'skills', 'experience', 'projects']);
  });
});

describe('reconcile', () => {
  it('keeps selection and order for surviving ids, drops removed, appends new', () => {
    const { store, data } = open();
    let st = presetState(data);
    const b = st.order.children['exp-example-co'];
    st = { selected: new Set([...st.selected].filter((i) => i !== b[0])), order: moveNode(st.order, 'exp-example-co', b[1], 0) };
    expect(store.addEntry('experience', ['items', 0, 'bullets'], { id: 'exp-new', text: 'New bullet.' }).ok).toBe(true);
    const next = reconcile(st, store.data);
    expect(next.selected.has(b[0])).toBe(false);
    expect(next.selected.has('exp-new')).toBe(true);
    expect(next.order.children['exp-example-co']).toEqual([b[1], b[0], 'exp-new']);
    // removal
    expect(store.deleteEntry('experience', ['items', 0, 'bullets'], 2).ok).toBe(true);
    const back = reconcile(next, store.data);
    expect(back.order.children['exp-example-co']).toEqual([b[1], b[0]]);
    expect(back.selected.has('exp-new')).toBe(false);
  });
});
