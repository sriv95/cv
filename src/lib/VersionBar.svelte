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
    'g-btn rounded-md px-2 py-1 text-xs font-medium disabled:pointer-events-none disabled:opacity-40';
</script>

<div class="no-print m-3 mb-0 space-y-1" aria-label="Versions" role="group">
  <div class="flex items-center gap-1">
    <select
      aria-label="Version" class="g-input min-w-0 flex-1 rounded-md px-2 py-1"
      value={init.versionId} onchange={(e) => void run(() => actions.switchTo(Number(e.currentTarget.value)))}
    >
      {#each init.versions as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
    </select>
    <button type="button" class={btn} onclick={create}>New</button>
    <button type="button" class={btn} onclick={rename}>Rename</button>
    <button type="button" class={btn} disabled={init.versions.length < 2} onclick={remove}>Delete</button>
  </div>
  {#if error}<p role="alert" class="text-xs g-err">{error}</p>{/if}
</div>
