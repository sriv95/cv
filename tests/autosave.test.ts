import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DATA_FILES, type DataFile } from '../src/lib/dataset';
import { createApi } from '../src/lib/api';
import { createAutosave, editAndSave, type SaveStatus } from '../src/lib/autosave';
import { mergeContacts, readLayout, restoreContacts } from '../src/lib/layout';
import { openWorkspace } from '../src/lib/parse';
import { initialContacts } from '../src/lib/selection';

const texts = Object.fromEntries(DATA_FILES.map((f) => [f, readFileSync(resolve(__dirname, 'fixtures/good', `${f}.yaml`), 'utf8')])) as Record<DataFile, string>;

describe('valid-only autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const put = vi.fn(async (_f: DataFile, _t: string) => {});
    const statuses: SaveStatus[] = [];
    const saver = createAutosave((s) => statuses.push(s), 800);
    const save = (f: DataFile, t: string) => saver.queue(`file:${f}`, () => put(f, t));
    return { put, statuses, saver, save, ws: openWorkspace(texts).ws };
  }

  it('saves a valid edit once, 800 ms after the last keystroke', async () => {
    const { put, ws, save, statuses } = setup();
    editAndSave(ws, 'header', texts.header.replace('Alex Example', 'Sam A'), save);
    const last = texts.header.replace('Alex Example', 'Sam B');
    editAndSave(ws, 'header', last, save);
    await vi.advanceTimersByTimeAsync(799);
    expect(put).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith('header', last);
    expect(statuses.at(-1)).toEqual({ state: 'saved' });
  });

  it('never saves invalid YAML or a schema violation', async () => {
    const { put, ws, save } = setup();
    expect(editAndSave(ws, 'header', 'name: [unclosed', save).ok).toBe(false);
    expect(editAndSave(ws, 'header', 'name: 5\n', save).ok).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).not.toHaveBeenCalled();
  });

  it('a valid edit after an invalid one saves only the valid text', async () => {
    const { put, ws, save } = setup();
    editAndSave(ws, 'skills', 'broken: [', save);
    editAndSave(ws, 'skills', texts.skills, save);
    await vi.advanceTimersByTimeAsync(900);
    expect(put.mock.calls).toEqual([['skills', texts.skills]]);
  });

  it('reports a failed save', async () => {
    const statuses: SaveStatus[] = [];
    const saver = createAutosave((s) => statuses.push(s), 10);
    saver.queue('layout', async () => { throw new Error('boom'); });
    await vi.advanceTimersByTimeAsync(20);
    expect(statuses.at(-1)).toEqual({ state: 'failed', message: 'boom' });
  });

  it('flush runs pending jobs now; dispose makes later jobs immediate', async () => {
    const { put, saver } = setup();
    saver.queue('a', () => put('header', 'x'));
    await saver.flush();
    expect(put).toHaveBeenCalledTimes(1);
    await saver.dispose();
    saver.queue('b', () => put('header', 'y'));
    await vi.advanceTimersByTimeAsync(1);
    expect(put).toHaveBeenCalledTimes(2);
  });
});

describe('api client', () => {
  it('uses relative URLs', async () => {
    const urls: string[] = [];
    const f = (async (u: string) => (urls.push(u), new Response('[]'))) as unknown as typeof fetch;
    await createApi(f).list();
    expect(urls).toEqual(['api/versions']);
    expect(createApi(f).photoUrl(3, 1)).toBe('api/versions/3/photo?v=1');
  });
  it('a non-JSON 200 means no server', async () => {
    const f = (async () => new Response('<html>')) as unknown as typeof fetch;
    await expect(createApi(f).list()).rejects.toThrow('not a cv-server');
  });
  it('surfaces the server error text', async () => {
    const f = (async () => new Response('{"error":"cannot delete the last version"}', { status: 409 })) as unknown as typeof fetch;
    await expect(createApi(f).remove(1)).rejects.toThrow('cannot delete the last version');
  });
});

describe('layout', () => {
  it('readLayout drops malformed fields', () => {
    expect(readLayout({ paper: 'a5', photoOn: true, selected: [1], contacts: 'x' })).toEqual({ photoOn: true });
    expect(readLayout(null)).toEqual({});
  });
  const fresh = initialContacts(openWorkspace(texts).data.header);
  it('restoreContacts applies saved order, text and on/off', () => {
    const saved = [{ key: 'email' as const, text: 'me@x', on: false }, { key: 'nope' as never, text: '', on: true }];
    const r = restoreContacts(saved, fresh);
    expect(r[0]).toMatchObject({ key: 'email', text: 'me@x', on: false });
    expect(r).toHaveLength(fresh.length);
  });
  it('mergeContacts keeps on/off, takes header text', () => {
    const cur = fresh.map((c) => ({ ...c, on: false, text: 'old' }));
    const r = mergeContacts(cur, fresh);
    expect(r.every((c) => !c.on && c.text !== 'old')).toBe(true);
  });
});
