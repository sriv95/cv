<script lang="ts">
  import offlineData, { files as offlineFiles, photoUrl as offlinePhoto } from 'virtual:cv-data';
  import App from './App.svelte';
  import { createApi } from './lib/api';
  import type { Actions, Init } from './lib/boot';
  import { readLayout } from './lib/layout';
  import { openFiles } from './lib/parse';

  const api = createApi();
  const KEY = 'cv.version';
  let app = $state<{ flush: () => Promise<void> }>();

  const offline: Init = { versionId: null, versions: [], files: offlineFiles, data: offlineData, layout: {}, photoUrl: offlinePhoto };

  /** Load one version from the server (the remembered or first one by default). No server: the build-time data. */
  async function load(pick?: number): Promise<Init> {
    let versions;
    try {
      versions = await api.list();
    } catch {
      return offline;
    }
    if (!versions.length) throw new Error('the server has no versions');
    const saved = Number(localStorage.getItem(KEY));
    const id = (versions.find((v) => v.id === pick) ?? versions.find((v) => v.id === saved) ?? versions[0]).id;
    const v = await api.get(id);
    localStorage.setItem(KEY, String(id));
    const o = openFiles(v.files);
    if (!o.ok) throw new Error(`${o.error.file}: ${o.error.message}`);
    return { versionId: id, versions, files: v.files, data: o.data, layout: readLayout(v.layout), photoUrl: v.hasPhoto ? api.photoUrl(id) : undefined };
  }

  let p = $state(load());
  const switchTo = async (id: number) => {
    await app?.flush();
    p = load(id);
  };
  const actionsFor = (init: Init): Actions => ({
    switchTo,
    create: async (name) => {
      await app?.flush();
      const v = await api.create(name, init.versionId!);
      p = load(v.id);
    },
    rename: async (name) => {
      await api.rename(init.versionId!, name);
      await switchTo(init.versionId!);
    },
    remove: async () => {
      await api.remove(init.versionId!);
      localStorage.removeItem(KEY);
      p = load();
    },
  });
</script>

{#await p}
  <p class="p-4 text-sm text-zinc-500">Loading...</p>
{:then init}
  <App bind:this={app} {init} actions={init.versionId === null ? undefined : actionsFor(init)} api={init.versionId === null ? undefined : api} />
{:catch e}
  <p role="alert" class="p-4 text-sm text-zinc-900">Could not load: {e.message} <button class="underline" onclick={() => (p = load())}>Retry</button></p>
{/await}
