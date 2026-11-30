<script lang="ts">
  import { DATA_FILES, type DataFile } from './dataset';
  import type { SaveStatus } from './autosave';
  import type { FileValues } from './store';

  /** Read-only JSON view of the data files, with the save status. Replaced by the form editor. */
  let { files, status }: { files: FileValues; status?: SaveStatus } = $props();
  let active = $state<DataFile>('header');
</script>

<div class="no-print space-y-2">
  <div role="tablist" aria-label="Data files" class="flex flex-wrap gap-1">
    {#each DATA_FILES as f (f)}
      <button
        role="tab" aria-selected={active === f} id="data-tab-{f}"
        class="rounded-md px-2 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent-500 {active === f ? 'bg-accent-600 text-white' : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'}"
        onclick={() => (active = f)}
      >{f}</button>
    {/each}
  </div>
  <pre class="h-[55vh] overflow-auto rounded-lg border border-zinc-300 bg-white p-2 text-xs dark:border-zinc-700 dark:bg-zinc-950" aria-label="{active} data (JSON, read-only)">{JSON.stringify(files[active], null, 2)}</pre>
  <div class="min-h-5 text-xs" role="status">
    {#if status?.state === 'failed'}
      <p class="rounded-md bg-red-50 px-2 py-1 text-red-700 dark:bg-red-500/10 dark:text-red-400">Not saved: {status.message}</p>
    {:else if status?.state === 'saving'}
      <p class="text-zinc-600 dark:text-zinc-400">Saving...</p>
    {:else if status}
      <p class="text-green-700 dark:text-green-400">Saved</p>
    {/if}
  </div>
</div>
