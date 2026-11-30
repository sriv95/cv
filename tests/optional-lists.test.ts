import { describe, expect, it } from 'vitest';
import { sectionSchemas, type SectionId } from '../src/lib/schema';
import { createCvStore } from '../src/lib/store';
import { goodFiles } from './files';

/** Strip optional/default/pipe wrappers; report whether the field may be absent. */
function unwrap(t: any): { inner: any; optional: boolean } {
  let optional = false;
  for (;;) {
    const k = t.def.type;
    if (k === 'optional' || k === 'default' || k === 'prefault') { optional = true; t = t.def.innerType; }
    else if (k === 'pipe') t = t.def.in.def.type === 'transform' ? t.def.out : t.def.in;
    else return { inner: t, optional };
  }
}

/** Every optional list field of a section's entries, found from the schema (not a hard-coded list). */
function discover(): { section: SectionId; field: string }[] {
  const out: { section: SectionId; field: string }[] = [];
  for (const [section, schema] of Object.entries(sectionSchemas)) {
    const items = unwrap((schema as any).shape.items).inner.def.element;
    const shape = unwrap(items).inner.def.shape as Record<string, any>;
    for (const [field, t] of Object.entries(shape)) {
      const { inner, optional } = unwrap(t);
      if (optional && inner.def.type === 'array') out.push({ section: section as SectionId, field });
    }
  }
  return out;
}

/** A valid element for the list: a string for string lists, a bullet for object lists. */
const sample = (field: string) => (field === 'coursework' ? 'Algorithms' : { id: 'new-x', text: 'x' });

const found = discover();
const cases = found.map((f) => ({ ...f, name: `${f.section}.items[0].${f.field}` }));

describe('optional list fields (discovered from the schema)', () => {
  it('finds at least the bullet lists of education, experience, projects, awards', () => {
    const names = found.filter((f) => f.field === 'bullets').map((f) => f.section).sort();
    expect(names).toEqual(expect.arrayContaining(['awards', 'education', 'experience', 'projects']));
  });

  describe.each(cases)('$name with its key missing', ({ section, field }) => {
    const setup = () => {
      const files = goodFiles() as Record<string, any>;
      files.presets = { presets: [] }; // presets may name entries we drop
      delete files[section].items[0][field];
      return files;
    };
    const path = ['items', 0, field];

    it('addEntry succeeds and creates the list', () => {
      const store = createCvStore(setup() as never);
      expect(store.addEntry(section, path, sample(field))).toEqual({ ok: true });
      expect((store.files as Record<string, any>)[section].items[0][field]).toEqual([sample(field)]);
    });

    it('deleteEntry fails cleanly and leaves data unchanged', () => {
      const store = createCvStore(setup() as never);
      const before = structuredClone(store.files);
      const r = store.deleteEntry(section, path, 0);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).toContain('not a list');
      expect(store.files).toEqual(before);
    });

    it('moveEntry fails cleanly and leaves data unchanged', () => {
      const store = createCvStore(setup() as never);
      const before = structuredClone(store.files);
      const r = store.moveEntry(section, path, 0, 1);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(r)).toContain('not a list');
      expect(store.files).toEqual(before);
    });
  });
});
