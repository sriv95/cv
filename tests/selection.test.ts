import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadCvData } from '../src/lib/loader';
import {
  MARGIN_MM, PAPERS, fit, initialContacts, initialSelection, move, presetFromSearch,
  buildTree, contactHref, courseworkId, courseworkText, sectionOrder, telHref, toggle, visibleContacts,
} from '../src/lib/selection';

const dir = resolve(__dirname, '../data.example');
const { data } = loadCvData('/nonexistent', dir);
const preset = (id: string) => data.presets.find((p) => p.id === id)!;

describe('selection', () => {
  it('no preset selects everything', () => {
    const s = initialSelection(data);
    expect(s.has('exp-example-co-2')).toBe(true);
    expect(s.has('awards')).toBe(true);
  });
  it('preset include: most specific wins, ancestors checked', () => {
    const s = initialSelection(data, preset('short'));
    expect(s.has('experience') && s.has('exp-example-co') && s.has('exp-example-co-1')).toBe(true);
    expect(s.has('exp-example-co-2')).toBe(false); // sibling bullet not listed
    expect(s.has('education')).toBe(true);
    expect(s.has('awards')).toBe(false);
  });
  it('toggle off cascades down, on checks ancestors and children', () => {
    let s = initialSelection(data);
    s = toggle(data, s, 'experience');
    expect(s.has('exp-example-co')).toBe(false);
    expect(s.has('exp-example-co-1')).toBe(false);
    s = toggle(data, s, 'exp-example-co-2');
    expect(s.has('experience') && s.has('exp-example-co') && s.has('exp-example-co-2')).toBe(true);
    expect(s.has('exp-example-co-1')).toBe(false);
  });
});

describe('order', () => {
  it('default and preset order, omitted sections appended', () => {
    expect(sectionOrder(data)).toEqual(['education', 'skills', 'experience', 'projects', 'awards']);
    expect(sectionOrder(data, { ...preset('short'), order: ['projects', 'education'] })).toEqual([
      'projects', 'education', 'skills', 'experience', 'awards',
    ]);
  });
  it('move clamps at edges', () => {
    expect(move([1, 2, 3], 0, -1)).toEqual([1, 2, 3]);
    expect(move([1, 2, 3], 0, 1)).toEqual([2, 1, 3]);
    expect(move([1, 2, 3], 2, -1)).toEqual([1, 3, 2]);
  });
});

describe('contacts', () => {
  it('order, short urls, hide blank and off', () => {
    const c = initialContacts(data.header);
    expect(c.map((x) => x.key)).toEqual(['address', 'phone', 'email', 'github', 'linkedin']);
    expect(c[4].text).toBe('linkedin.com/in/example');
    c[2].on = false;
    c[0].text = '  ';
    c[1].text = '+66 (81) 234-5678';
    expect(visibleContacts(c).map((x) => x.key)).toEqual(['phone', 'github', 'linkedin']);
  });
  it('phone hidden when empty or TODO', () => {
    for (const phone of [undefined, '', '  ', 'TODO'])
      expect(visibleContacts(initialContacts({ ...data.header, phone })).map((x) => x.key)).not.toContain('phone');
  });
  it('phone shown as written, tel href sanitized', () => {
    const c = initialContacts({ ...data.header, phone: '+66 (81) 234-5678' });
    expect(visibleContacts(c).map((x) => x.key)).toContain('phone');
    expect(c[1].text).toBe('+66 (81) 234-5678');
    expect(telHref(c[1].text)).toBe('tel:+66812345678');
    expect(telHref('081.234.5678')).toBe('tel:0812345678');
    expect(telHref('1+2')).toBe('tel:12');
    expect(telHref('---')).toBeUndefined();
  });
});

describe('fit', () => {
  it('A4 and Letter printable height differ', () => {
    const px = (297 - 2 * MARGIN_MM) * (96 / 25.4);
    expect(fit(px, PAPERS.a4).overflow).toBe(false);
    expect(fit(px, PAPERS.a4).ratio).toBeCloseTo(1);
    expect(fit(px, PAPERS.letter).overflow).toBe(true);
    expect(fit(px * 1.5, PAPERS.a4)).toMatchObject({ pages: 2, overflow: true });
    expect(fit(0, PAPERS.a4).pages).toBe(1);
  });
});

describe('?preset', () => {
  it('finds known id only', () => {
    expect(presetFromSearch('?preset=short', data.presets)?.id).toBe('short');
    expect(presetFromSearch('?preset=nope', data.presets)).toBeUndefined();
    expect(presetFromSearch('', data.presets)).toBeUndefined();
  });
});

describe('coursework', () => {
  it('text joins with commas, empty is undefined', () => {
    expect(courseworkText(['A', ' B ', ''])).toBe('A, B');
    expect(courseworkText([])).toBeUndefined();
    expect(courseworkText(undefined)).toBeUndefined();
  });
  it('is a toggleable child of the education item, absent when omitted', () => {
    const item = data.sections.education.items[0];
    const cid = courseworkId(item.id);
    expect(buildTree(data).education.children[0].children[0].id).toBe(cid);
    let s = initialSelection(data);
    expect(s.has(cid)).toBe(true);
    s = toggle(data, s, cid);
    expect(s.has(cid)).toBe(false);
    expect(s.has(item.id)).toBe(true);
    const bare = structuredClone(data);
    delete bare.sections.education.items[0].coursework;
    expect(buildTree(bare).education.children[0].children.map((c) => c.id)).not.toContain(cid);
  });
});

describe('contactHref', () => {
  it('builds mailto, tel and header urls; none for address', () => {
    const c = initialContacts({ ...data.header, phone: '+66 81 234 5678' });
    const h = (k: string) => contactHref(c.find((x) => x.key === k)!, data.header);
    expect(h('email')).toBe(`mailto:${data.header.email}`);
    expect(h('phone')).toBe('tel:+66812345678');
    expect(h('github')).toBe(data.header.github);
    expect(h('linkedin')).toBe(data.header.linkedin);
    expect(h('address')).toBeUndefined();
  });
});
