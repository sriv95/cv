import { DATA_FILES, type DataFile } from './dataset';

/** Client for the cv-server API. All URLs are relative so the app works at `/` and under `/cv/`. */

export interface VersionInfo { id: number; name: string; updated_at: string }
export interface VersionData {
  /** Parsed JSON value of each data file. */
  files: Record<DataFile, unknown>;
  layout: Record<string, unknown>;
  hasPhoto: boolean;
}

export class ApiError extends Error {}

type Fetch = typeof fetch;
const root = 'api/versions';

async function call(f: Fetch, url: string, init?: RequestInit): Promise<Response> {
  const r = await f(url, init);
  if (!r.ok) {
    let msg = `${r.status}`;
    try {
      msg = ((await r.json()) as { error?: string }).error ?? msg;
    } catch {}
    throw new ApiError(msg);
  }
  return r;
}

/** JSON body; a non-JSON 200 (e.g. a static host answering with index.html) counts as "no server". */
async function json<T>(r: Response): Promise<T> {
  try {
    return (await r.json()) as T;
  } catch {
    throw new ApiError('not a cv-server');
  }
}

export function createApi(f: Fetch = (...a) => fetch(...a)) {
  const send = (method: string, url: string, body?: unknown, type = 'application/json') =>
    call(f, url, { method, headers: body === undefined ? {} : { 'content-type': type }, body: body as BodyInit | undefined });
  return {
    list: async () => json<VersionInfo[]>(await call(f, root)),
    get: async (id: number) => {
      const v = await json<VersionData>(await call(f, `${root}/${id}`));
      if (!v.files || !DATA_FILES.every((n) => v.files[n] !== undefined && v.files[n] !== null)) throw new ApiError('version is missing files');
      return v;
    },
    create: async (name: string, from: number) => json<{ id: number; name: string }>(await send('POST', root, JSON.stringify({ name, from }))),
    rename: async (id: number, name: string) => void (await send('PATCH', `${root}/${id}`, JSON.stringify({ name }))),
    remove: async (id: number) => void (await send('DELETE', `${root}/${id}`)),
    putFile: async (id: number, name: DataFile, value: unknown) => void (await send('PUT', `${root}/${id}/files/${name}`, JSON.stringify(value))),
    putLayout: async (id: number, layout: unknown) => void (await send('PUT', `${root}/${id}/layout`, JSON.stringify(layout))),
    putPhoto: async (id: number, file: Blob) => void (await send('PUT', `${root}/${id}/photo`, file, file.type || 'application/octet-stream')),
    photoUrl: (id: number, v = Date.now()) => `${root}/${id}/photo?v=${v}`,
  };
}
export type Api = ReturnType<typeof createApi>;

