import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { header } from '../src/lib/schema';
import { DATA_FILES } from '../src/lib/dataset';
import { openFiles } from '../src/lib/parse';
import { CvDataError, loadCvData } from '../src/lib/loader';

const fx = (n: string) => resolve(__dirname, 'fixtures', n);

describe('loadCvData', () => {
  it('loads good data', () => {
    const r = loadCvData(fx('good'), fx('none'));
    expect(r.usedExample).toBe(false);
    expect(r.data.header.name).toBe('Alex Example');
    expect(r.data.sections.experience.items[0].bullets).toHaveLength(2);
  });

  it('exposes raw texts equal to the files read, and they reopen to the same data', () => {
    const r = loadCvData(fx('good'), fx('none'));
    for (const f of DATA_FILES) expect(r.texts[f]).toBe(readFileSync(resolve(fx('good'), `${f}.yaml`), 'utf8'));
    const o = openFiles(r.values);
    expect(o.ok && o.data).toEqual(r.data);
    expect(JSON.parse(JSON.stringify(r.values))).toEqual(r.values);
  });

  it('fails on bad data naming file and path', () => {
    const run = () => loadCvData(fx('bad'), fx('none'));
    expect(run).toThrow(CvDataError);
    expect(run).toThrow(/bad[\\/]header\.yaml: email:/);
  });

  it('falls back to the example dir when data dir is missing', () => {
    const r = loadCvData(fx('missing'), fx('good'));
    expect(r.usedExample).toBe(true);
    expect(r.data.presets.length).toBeGreaterThan(0);
  });

  it('rejects a preset that references an unknown id', () => {
    expect(() => loadCvData(fx('bad-preset'), fx('none'))).toThrow(/unknown id "nope"/);
  });

  it('rejects duplicate ids', () => {
    expect(() => loadCvData(fx('bad-dup'), fx('none'))).toThrow(/duplicate id "skill-tools"/);
  });
});

describe('header photo', () => {
  const mk = (photo?: string, withFile = true) => {
    const dir = mkdtempSync(join(tmpdir(), 'cv-photo-'));
    for (const f of DATA_FILES) {
      let t = readFileSync(resolve(fx('good'), `${f}.yaml`), 'utf8');
      if (f === 'header' && photo) t += `\nphoto: ${JSON.stringify(photo)}\n`;
      writeFileSync(join(dir, `${f}.yaml`), t);
    }
    if (photo && withFile) writeFileSync(join(dir, photo), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
    return dir;
  };
  const base = header.parse(parseYaml(readFileSync(resolve(fx('good'), 'header.yaml'), 'utf8')));

  it('schema accepts plain filenames, any extension case', () => {
    for (const p of ['photo.jpg', 'me.JPEG', 'a b.png', 'x.WebP'])
      expect(header.safeParse({ ...base, photo: p }).success, p).toBe(true);
    expect(header.safeParse(base).success).toBe(true);
  });

  it('schema rejects paths and bad extensions', () => {
    for (const p of ['/etc/a.jpg', '../a.jpg', 'sub/a.jpg', 'sub\\a.jpg', 'C:a.jpg', '..jpg.jpg', 'a.gif', 'a.jpg.txt', 'photo'])
      expect(header.safeParse({ ...base, photo: p }).success, p).toBe(false);
  });

  it('errors naming the path when the file is missing', () => {
    const dir = mk('photo.jpg', false);
    expect(() => loadCvData(dir, fx('none'))).toThrow(/photo: file is missing: .*photo\.jpg/);
  });

  it('returns a data URL of the original bytes', () => {
    const dir = mk('photo.png');
    const r = loadCvData(dir, fx('none'));
    expect(r.photoUrl).toBe(`data:image/png;base64,${readFileSync(join(dir, 'photo.png')).toString('base64')}`);
    expect(r.files).toContain(join(dir, 'photo.png'));
  });

  it('no photo: no photoUrl', () => {
    expect(loadCvData(fx('good'), fx('none')).photoUrl).toBeUndefined();
  });
});

describe('header phone', () => {
  const base = header.parse(parseYaml(readFileSync(resolve(fx('good'), 'header.yaml'), 'utf8')));
  it('accepts valid, empty, TODO and absent', () => {
    for (const phone of ['+66 81 234 5678', '(02) 123-4567', '081.234.5678', '', 'TODO'])
      expect(header.safeParse({ ...base, phone }).success, phone).toBe(true);
    expect(header.safeParse(base).success).toBe(true);
  });
  it('rejects other characters with a clear error', () => {
    for (const phone of ['call me', '081x234', '081;rm', 'tel:081']) {
      const r = header.safeParse({ ...base, phone });
      expect(r.success, phone).toBe(false);
      expect(JSON.stringify(r.error?.issues)).toMatch(/phone may only contain digits/);
    }
  });
});
