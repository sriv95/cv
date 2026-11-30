import { describe, expect, it } from 'vitest';
import { award } from '../src/lib/schema';

describe('award schema', () => {
  it('parses name only (organizer, date, bullets optional)', () => {
    const a = award.parse({ id: 'a1', name: 'Prize' });
    expect(a).toEqual({ id: 'a1', name: 'Prize', bullets: [] });
  });
  it('parses organizer, date and bullets', () => {
    const a = award.parse({ id: 'a1', name: 'Prize', organizer: 'Org', date: 2022, bullets: [{ id: 'b1', text: 'x' }] });
    expect(a.organizer).toBe('Org');
    expect(a.date).toBe('2022');
    expect(a.bullets).toHaveLength(1);
  });
  it('loads legacy { text } as name', () => {
    expect(award.parse({ id: 'a1', text: 'Old', date: '2020' })).toEqual({ id: 'a1', name: 'Old', date: '2020', bullets: [] });
  });
});
