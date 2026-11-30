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
});
