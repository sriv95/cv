import { describe, expect, it } from 'vitest';
import { allIds, kebab, uniqueId } from '../src/lib/ids';
import { id } from '../src/lib/schema';

describe('ids', () => {
  it('kebab-cases text into a schema-valid id', () => {
    expect(kebab('Software Engineer @ ACME, Inc.')).toBe('software-engineer-acme-inc');
    expect(kebab('Café Münch')).toBe('cafe-munch');
    expect(kebab('  ---  ')).toBe('item');
    expect(kebab('', 'bullet')).toBe('bullet');
    expect(id.safeParse(kebab('A very long title '.repeat(10))).success).toBe(true);
  });
  it('is unique among existing ids and never rewrites them', () => {
    const ex = ['new-role', 'new-role-2'];
    expect(uniqueId('New role', ex)).toBe('new-role-3');
    expect(uniqueId('Other', ex)).toBe('other');
    expect(ex).toEqual(['new-role', 'new-role-2']);
    expect(uniqueId('New role', ex)).toBe(uniqueId('New role', ex));
  });
  it('collects section, item, bullet and preset ids', () => {
    const files = {
      header: { name: 'x' },
      awards: { title: 'A', items: [{ id: 'a1' }] },
      education: { title: 'E', items: [{ id: 'e1', bullets: [{ id: 'b1' }] }] },
      presets: { presets: [{ id: 'p1' }] },
    };
    expect(allIds(files).sort()).toEqual(['a1', 'awards', 'b1', 'e1', 'education', 'p1']);
  });
});
