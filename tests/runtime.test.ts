import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_FILES, type DataFile } from '../src/lib/dataset';
import { applyEdit, openWorkspace } from '../src/lib/parse';
import { applyOrder, initialOrder, moveNode, moveNodeDown, moveNodeUp, moveTo, presetState, reconcile } from '../src/lib/order';

const texts = (dir: string) =>
  Object.fromEntries(DATA_FILES.map((f) => [f, readFileSync(resolve(__dirname, 'fixtures', dir, `${f}.yaml`), 'utf8')])) as Record<DataFile, string>;
const open = () => openWorkspace(texts('good'));

describe('applyEdit', () => {
  it('applies a valid edit', () => {
    const { ws } = open();
    const r = applyEdit(ws, 'header', ws.texts.header.replace('Alex Example', 'Sam Changed'));
    expect(r.ok && r.data.header.name).toBe('Sam Changed');
  });

  it('rejects invalid YAML with its line', () => {
    const { ws } = open();
    const r = applyEdit(ws, 'header', 'name: ok\naddress: [unclosed\nemail: a@b.co\n');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.line).toBeGreaterThanOrEqual(2);
    if (!r.ok) expect(r.error.message).toMatch(/invalid YAML/);
  });

  it('rejects a schema-invalid edit at the offending line', () => {
    const { ws } = open();
    const lines = ws.texts.header.split('\n');
    const at = lines.findIndex((l) => l.startsWith('email:'));
    lines[at] = 'email: not-an-email';
    const r = applyEdit(ws, 'header', lines.join('\n'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ file: 'header', line: at + 1 });
  });

  it('rejects a duplicate id across files', () => {
    const { ws } = open();
    const r = applyEdit(ws, 'skills', ws.texts.skills.replace('skill-tools', 'exp-example-co'));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.message).toMatch(/duplicate id "exp-example-co"/);
      expect(r.error.line).toBeGreaterThan(1);
    }
  });

  it('rejects a preset pointing at a removed id (edit of another file)', () => {
    const { ws } = open();
    const r = applyEdit(ws, 'experience', ws.texts.experience.replaceAll('exp-example-co', 'renamed'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatchObject({ file: 'presets' });
  });

  it('reset (original text) restores the original data', () => {
    const { ws, data } = open();
    const edited = applyEdit(ws, 'header', ws.texts.header.replace('Alex Example', 'Sam'));
    if (!edited.ok) throw new Error('edit failed');
    const orig = texts('good').header;
    const back = applyEdit(edited.ws, 'header', orig);
    expect(back.ok && back.data).toEqual(data);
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
    const { ws, data } = open();
    let st = presetState(data);
    const b = st.order.children['exp-example-co'];
    st = { selected: new Set([...st.selected].filter((i) => i !== b[0])), order: moveNode(st.order, 'exp-example-co', b[1], 0) };
    const text = ws.texts.experience.replace(
      '        text: Reduced example latency by 40%.',
      '        text: Reduced example latency by 40%.\n      - id: exp-new\n        text: New bullet.',
    );
    const r = applyEdit(ws, 'experience', text);
    if (!r.ok) throw new Error(r.error.message);
    const next = reconcile(st, r.data);
    expect(next.selected.has(b[0])).toBe(false);
    expect(next.selected.has('exp-new')).toBe(true);
    expect(next.order.children['exp-example-co']).toEqual([b[1], b[0], 'exp-new']);
    // removal
    const r2 = applyEdit(r.ws, 'experience', ws.texts.experience);
    if (!r2.ok) throw new Error(r2.error.message);
    const back = reconcile(next, r2.data);
    expect(back.order.children['exp-example-co']).toEqual([b[1], b[0]]);
    expect(back.selected.has('exp-new')).toBe(false);
  });
});
