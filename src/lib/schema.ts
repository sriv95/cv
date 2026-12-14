import { z } from 'zod';

/** Stable id: lowercase kebab-case. Sections use their file name as id. */
export const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'id must be lowercase kebab-case');
const text = z.string().min(1);
/** Dates may be written bare in YAML (2024); coerce to string. */
const date = z.union([z.string().min(1), z.number()]).transform(String);

export const bullet = z.object({ id, text });

/** Plain filename inside data/ (no path parts), image extension only. */
const photoFile = z
  .string()
  .regex(/^[^/\\:]+$/, 'photo must be a plain filename in data/ (no folders, no absolute path)')
  .refine((s) => s !== '.' && !s.includes('..'), 'photo must not contain ".."')
  .regex(/\.(jpe?g|png|webp)$/i, 'photo must be .jpg, .jpeg, .png or .webp');

/** Phone: digits, spaces, + - ( ) and "."; empty or the TODO placeholder means "not set" (hidden). */
const phone = z
  .string()
  .refine(
    (s) => s.trim() === '' || s.trim() === 'TODO' || /^[0-9 +\-().]+$/.test(s),
    'phone may only contain digits, spaces, + - ( ) and "." (or be empty / TODO)',
  );

export const header = z.object({
  name: text,
  address: text,
  email: z.string().email(),
  phone: phone.optional(),
  github: z.string().url(),
  linkedin: z.string().url(),
  photo: photoFile.optional(),
});

const bullets = z.array(bullet).default([]);

export const education = z.object({
  id,
  org: text,
  location: text,
  degree: text,
  dates: date,
  /** Optional course names, printed as one "Coursework:" line under the degree. */
  coursework: z.array(text).optional(),
  bullets,
});
export const experience = z.object({
  id,
  role: text,
  org: text,
  location: text,
  dates: date,
  bullets,
});
export const project = z.object({
  id,
  name: text,
  stack: text.optional(),
  date: date,
  bullets,
});
export const skill = z.object({ id, label: text, text });
/** Awards render like projects. Legacy shape { text } still loads: `text` becomes `name`. */
export const award = z.preprocess(
  (v) => {
    if (v && typeof v === 'object' && !Array.isArray(v) && 'text' in v && !('name' in v)) {
      const { text: name, ...rest } = v as Record<string, unknown>;
      return { ...rest, name };
    }
    return v;
  },
  z.object({ id, name: text, description: text.optional(), location: text.optional(), date: date.optional(), bullets }),
);

const section = <T extends z.ZodType>(item: T) =>
  z.object({ title: text, items: z.array(item) });

export const SECTION_IDS = ['education', 'skills', 'experience', 'projects', 'awards'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

export const sectionSchemas = {
  education: section(education),
  skills: section(skill),
  experience: section(experience),
  projects: section(project),
  awards: section(award),
} as const;

export const preset = z.object({
  id,
  name: text,
  /** Section ids in display order. Omitted: default order. */
  order: z.array(z.enum(SECTION_IDS)).optional(),
  /** Section/item/bullet ids to show. Omitted: everything. */
  include: z.array(id).optional(),
});
export const presets = z.object({ presets: z.array(preset) });

export type Header = z.infer<typeof header>;
export type Preset = z.infer<typeof preset>;
export type Sections = { [K in SectionId]: z.infer<(typeof sectionSchemas)[K]> & { id: K } };
export type CvData = {
  header: Header;
  sections: Sections;
  presets: Preset[];
  defaultOrder: SectionId[];
};
