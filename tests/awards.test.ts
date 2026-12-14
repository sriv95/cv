import { describe, expect, it } from 'vitest';
import { award, type SectionId } from '../src/lib/schema';
import { SECTION_DEFS } from '../src/lib/form/sections';
import { createCvStore } from '../src/lib/store';
import { goodFiles } from './files';

describe('award schema', () => {
  it('parses name only (description, date, bullets optional)', () => {
    const a = award.parse({ id: 'a1', name: 'Prize' });
    expect(a).toEqual({ id: 'a1', name: 'Prize', bullets: [] });
  });
  it('parses description, date and bullets', () => {
    const a = award.parse({ id: 'a1', name: 'Prize', description: 'Org', date: 2022, bullets: [{ id: 'b1', text: 'x' }] });
    expect(a.description).toBe('Org');
    expect(a.date).toBe('2022');
    expect(a.bullets).toHaveLength(1);
  });
  it('parses an award with a location', () => {
    const a = award.parse({ id: 'a1', name: 'Prize', location: 'Paris', date: 2022 });
    expect(a).toEqual({ id: 'a1', name: 'Prize', location: 'Paris', date: '2022', bullets: [] });
  });
  it('an award without location stays valid and gets no location key', () => {
    const a = award.parse({ id: 'a1', name: 'Prize', date: 2022 });
    expect('location' in a).toBe(false);
  });
  it('the Awards form offers an optional Location field, absent from new entries', () => {
    const f = SECTION_DEFS.awards.fields.find((x) => x.key === 'location');
    expect(f).toMatchObject({ label: 'Location', optional: true });
    expect(SECTION_DEFS.awards.blank).not.toHaveProperty('location');
  });
  it('loads legacy { text } as name', () => {
    expect(award.parse({ id: 'a1', text: 'Old', date: '2020' })).toEqual({ id: 'a1', name: 'Old', date: '2020', bullets: [] });
  });
});

describe('adding a bullet to an entry stored without a bullets key', () => {
  const sections = Object.entries(SECTION_DEFS).filter(([, d]) => d.bullets).map(([id]) => id as SectionId);
  it.each(sections)('%s: addEntry creates the missing list', (id) => {
    const files = goodFiles() as Record<string, any>;
    files.presets = { presets: [] }; // presets may name the bullets we drop
    delete files[id].items[0].bullets;
    const store = createCvStore(files as never);
    const r = store.addEntry(id, ['items', 0, 'bullets'], { id: 'new-b', text: 'New bullet' });
    expect(r).toEqual({ ok: true });
    expect((store.files as Record<string, any>)[id].items[0].bullets).toEqual([{ id: 'new-b', text: 'New bullet' }]);
  });
  it('still rejects a missing parent or a non-list', () => {
    const store = createCvStore(goodFiles());
    expect(store.addEntry('awards', ['items', 99, 'bullets'], {}).ok).toBe(false);
    expect(store.addEntry('awards', ['items', 0, 'name'], {}).ok).toBe(false);
  });
});
