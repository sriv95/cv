<script lang="ts">
  import type { Actions, Init } from './boot';

  let { init, actions }: { init: Init; actions: Actions } = $props();
  let error = $state<string | null>(null);
  const current = $derived(init.versions.find((v) => v.id === init.versionId));

  async function run(f: () => Promise<void>) {
    error = null;
    try {
      await f();
    } catch (e) {
      error = (e as Error).message;
    }
  }
  const create = () => {
    const name = prompt('Name for the new version (a copy of the current one)', `${current?.name ?? 'version'} copy`)?.trim();
    if (name) void run(() => actions.create(name));
  };
  const rename = () => {
    const name = prompt('New name', current?.name)?.trim();
    if (name && name !== current?.name) void run(() => actions.rename(name));
  };
  const remove = () => {
    if (confirm(`Delete version "${current?.name}"? This cannot be undone.`)) void run(() => actions.remove());
  };
  const btn =
    'rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:pointer-events-none disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800';
</script>

<div class="no-print m-3 mb-0 space-y-1" aria-label="Versions" role="group">
  <div class="flex items-center gap-1">
    <select
      aria-label="Version" class="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-2 py-1 dark:border-zinc-700 dark:bg-zinc-950"
      value={init.versionId} onchange={(e) => void run(() => actions.switchTo(Number(e.currentTarget.value)))}
    >
      {#each init.versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
    </select>
    <button type="button" class={btn} onclick={create}>New</button>
    <button type="button" class={btn} onclick={rename}>Rename</button>
    <button type="button" class={btn} disabled={init.versions.length < 2} onclick={remove}>Delete</button>
  </div>
  {#if error}<p role="alert" class="text-xs text-red-700 dark:text-red-400">{error}</p>{/if}
</div>
