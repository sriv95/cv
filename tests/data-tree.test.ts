import { describe, expect, it } from 'vitest';
import { dataPathAttr, revealIds } from '../src/lib/dataTree';

const files = { experience: { title: 'Experience', items: [{ id: 'a' }, { id: 'b' }] }, header: { name: 'X' } };

describe('dataTree', () => {
  it('builds stable data-path values', () => {
    expect(dataPathAttr('experience')).toBe('experience');
    expect(dataPathAttr('experience', ['items', 1, 'role'])).toBe('experience:items.1.role');
  });
  it('lists the ids to expand for a field', () => {
    expect(revealIds('experience', ['items', 1, 'bullets', 0, 'text'], files)).toEqual(['experience', 'b']);
    expect(revealIds('experience', ['title'], files)).toEqual(['experience']);
    expect(revealIds('header', ['name'], files)).toEqual(['header']);
  });
  it('maps a preview click (file, path) to the Data-tab node and ids to open', () => {
    const path = ['items', 0, 'bullets', 2, 'text'] as const;
    expect(dataPathAttr('experience', path)).toBe('experience:items.0.bullets.2.text');
    expect(revealIds('experience', path, files)).toEqual(['experience', 'a']);
    expect(dataPathAttr('header', ['name'])).toBe('header:name');
  });
});
