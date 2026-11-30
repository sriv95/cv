import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataFile } from '../src/lib/dataset';
import { goodFiles } from './files';
import { createApi } from '../src/lib/api';
import { createAutosave, type SaveStatus } from '../src/lib/autosave';
import { mergeContacts, readLayout, restoreContacts } from '../src/lib/layout';
import { openFiles } from '../src/lib/parse';
import { createCvStore } from '../src/lib/store';
import { initialContacts } from '../src/lib/selection';


describe('valid-only autosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function setup() {
    const put = vi.fn(async (_f: DataFile, _v: unknown) => {});
    const store = createCvStore(goodFiles(), { put, delay: 800 });
    return { put, store };
  }

  it('saves a valid edit once, 800 ms after the last change', async () => {
    const { put, store } = setup();
    expect(store.updateAt('header', ['name'], 'Sam A').ok).toBe(true);
    expect(store.updateAt('header', ['name'], 'Sam B').ok).toBe(true);
    expect(store.status).toEqual({ state: 'saving' });
    await vi.advanceTimersByTimeAsync(799);
    expect(put).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toBe('header');
    expect((put.mock.calls[0][1] as { name: string }).name).toBe('Sam B');
    expect(store.status).toEqual({ state: 'saved' });
  });

  it('never saves a schema violation and keeps the last valid data', async () => {
    const { put, store } = setup();
    const r = store.updateAt('header', ['email'], 'not-an-email');
    expect(r.ok).toBe(false);
    expect(store.updateAt('header', ['nope'], 1).ok).toBe(false);
    expect(store.data.header.email).not.toBe('not-an-email');
    await vi.advanceTimersByTimeAsync(5000);
    expect(put).not.toHaveBeenCalled();
  });

  it('a valid edit after an invalid one saves only the valid value', async () => {
    const { put, store } = setup();
    store.updateAt('header', ['email'], 'bad');
    store.updateAt('header', ['name'], 'Ok Name');
    await vi.advanceTimersByTimeAsync(900);
    expect(put).toHaveBeenCalledTimes(1);
    expect((put.mock.calls[0][1] as { name: string }).name).toBe('Ok Name');
  });

  it('reports a failed save', async () => {
    const put = vi.fn(async () => { throw new Error('boom'); });
    const store = createCvStore(goodFiles(), { put, delay: 10 });
    store.updateAt('header', ['name'], 'X');
    await vi.advanceTimersByTimeAsync(20);
    expect(store.status).toEqual({ state: 'failed', message: 'boom' });
  });

  it('reports a failed save', async () => {
    const statuses: SaveStatus[] = [];
    const saver = createAutosave((s) => statuses.push(s), 10);
    saver.queue('layout', async () => { throw new Error('boom'); });
    await vi.advanceTimersByTimeAsync(20);
    expect(statuses.at(-1)).toEqual({ state: 'failed', message: 'boom' });
  });

  it('flush runs pending jobs now; dispose makes later jobs immediate', async () => {
    const put = vi.fn(async (_f: string, _t: string) => {});
    const saver = createAutosave(() => {}, 800);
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
  const fresh = initialContacts((openFiles(goodFiles()) as { data: import('../src/lib/schema').CvData }).data.header);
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
