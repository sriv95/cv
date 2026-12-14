import type { SectionId } from '../schema';

/** Form layout of each section: which schema fields an entry has and what titles its card. */
export interface FieldDef { key: string; label: string; optional?: boolean; multiline?: boolean }
export interface SectionDef {
  /** Singular noun for "+ Add <entry>". */
  entry: string;
  fields: FieldDef[];
  coursework?: boolean;
  bullets?: boolean;
  /** Keys whose text names the card (joined with " · "). */
  titleKeys: string[];
  /** Placeholder values for a new entry (every required field must be non-empty to validate). */
  blank: Record<string, string>;
}

export const SECTION_DEFS: Record<SectionId, SectionDef> = {
  education: {
    entry: 'education',
    fields: [
      { key: 'org', label: 'Institution' },
      { key: 'location', label: 'Location' },
      { key: 'degree', label: 'Degree' },
      { key: 'dates', label: 'Dates' },
    ],
    coursework: true,
    bullets: true,
    titleKeys: ['org'],
    blank: { org: 'New institution', location: 'Location', degree: 'Degree', dates: 'Dates' },
  },
  experience: {
    entry: 'experience',
    fields: [
      { key: 'role', label: 'Role' },
      { key: 'org', label: 'Organization' },
      { key: 'location', label: 'Location' },
      { key: 'dates', label: 'Dates' },
    ],
    bullets: true,
    titleKeys: ['role', 'org'],
    blank: { role: 'New role', org: 'Organization', location: 'Location', dates: 'Dates' },
  },
  projects: {
    entry: 'project',
    fields: [
      { key: 'name', label: 'Name' },
      { key: 'stack', label: 'Stack', optional: true },
      { key: 'date', label: 'Date' },
    ],
    bullets: true,
    titleKeys: ['name'],
    blank: { name: 'New project', date: 'Date' },
  },
  skills: {
    entry: 'skill',
    fields: [
      { key: 'label', label: 'Label' },
      { key: 'text', label: 'Skills', multiline: true },
    ],
    titleKeys: ['label'],
    blank: { label: 'New skill', text: 'Skills' },
  },
  awards: {
    entry: 'award',
    fields: [
      { key: 'name', label: 'Name' },
      { key: 'description', label: 'Description', optional: true },
      { key: 'location', label: 'Location', optional: true },
      { key: 'date', label: 'Date', optional: true },
    ],
    bullets: true,
    titleKeys: ['name'],
    blank: { name: 'New award' },
  },
};
