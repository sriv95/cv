<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { SaveStatus } from './autosave';
  import HeaderForm from './form/HeaderForm.svelte';
  import SectionForm from './form/SectionForm.svelte';
  import { SECTION_IDS, type SectionId } from './schema';
  import type { CvStore, FileValues } from './store';

  /**
   * Form editor for the data (Header + one tab per section). Every change goes through the store,
   * which validates and autosaves. Without a `store` it shows the files read-only.
   */
  let { store, files: fallback, status: fallbackStatus, onPhotoUpload }: { store?: CvStore; files?: FileValues; status?: SaveStatus; onPhotoUpload?: (e: Event) => void } = $props();

  const TABS = ['header', ...SECTION_IDS] as const;
  type Tab = (typeof TABS)[number];
  const NAMES: Record<Tab, string> = { header: 'Header', education: 'Education', experience: 'Experience', projects: 'Projects', skills: 'Skills', awards: 'Awards' };
  let active = $state<Tab>('header');
  let files = $state.raw<FileValues | undefined>(fallback);
  let status = $state<SaveStatus | undefined>(fallbackStatus);
  const unsub = store?.subscribe((s) => {
    files = s.files;
    status = s.status;
  });
  onDestroy(() => unsub?.());
  const ctx = $derived(store && { store, file: active });
</script>

<div class="no-print space-y-2">
  <div role="tablist" aria-label="Data sections" class="flex flex-wrap gap-1">
    {#each TABS as t (t)}
      <button
        role="tab" aria-selected={active === t} id="data-tab-{t}"
        class="rounded-md px-2 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent-500 {active === t ? 'bg-accent-600 text-white' : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'}"
        onclick={() => (active = t)}
      >{NAMES[t]}</button>
    {/each}
  </div>

  <div class="max-h-[60vh] overflow-y-auto pr-1" role="tabpanel" aria-labelledby="data-tab-{active}">
    {#if files && ctx}
      {#if active === 'header'}
        <HeaderForm {ctx} {onPhotoUpload} value={files.header as Record<string, unknown>} />
      {:else}
        {#key active}
          <SectionForm {ctx} id={active as SectionId} value={files[active] as never} />
        {/key}
      {/if}
    {:else if files}
      <pre class="overflow-auto rounded-lg border border-zinc-300 bg-white p-2 text-xs dark:border-zinc-700 dark:bg-zinc-950" aria-label="{active} data (read-only)">{JSON.stringify(files[active], null, 2)}</pre>
    {/if}
  </div>

  <div class="min-h-5 text-xs" role="status" aria-live="polite">
    {#if status?.state === 'failed'}
      <p class="rounded-md bg-red-50 px-2 py-1 text-red-700 dark:bg-red-500/10 dark:text-red-400">Not saved: {status.message}</p>
    {:else if status?.state === 'saving'}
      <p class="text-zinc-600 dark:text-zinc-400">saving…</p>
    {:else if status?.state === 'saved'}
      <p class="text-green-700 dark:text-green-400">saved ✓</p>
    {/if}
  </div>
</div>
