import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_FILES } from '../src/lib/dataset';
import { openWorkspace } from '../src/lib/parse';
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
    expect(openWorkspace(r.texts).data).toEqual(r.data);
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
