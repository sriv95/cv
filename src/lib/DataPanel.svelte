<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { SaveStatus } from './autosave';
  import DataTree from './DataTree.svelte';
  import type { OrderState } from './order';
  import type { CvData, SectionId } from './schema';
  import type { Contact, TreeNode } from './selection';
  import type { CvStore, FileValues } from './store';

  /** Data tab: the accordion tree (order, show/hide, fields) plus save status. Every change goes through the store. */
  let {
    store, data, tree, order = $bindable(), selected = $bindable(), contacts = $bindable(), open = $bindable(), onPhotoUpload,
  }: {
    store: CvStore;
    data: CvData;
    tree: Record<SectionId, TreeNode>;
    order: OrderState;
    selected: Set<string>;
    contacts: Contact[];
    open: Set<string>;
    onPhotoUpload?: (e: Event) => void;
  } = $props();

  let files = $state.raw<FileValues>(store.files);
  let status = $state<SaveStatus>(store.status);
  const unsub = store.subscribe((s) => {
    files = s.files;
    status = s.status;
  });
  onDestroy(unsub);
</script>

<div class="no-print space-y-2">
  <DataTree {store} {files} {data} {tree} bind:order bind:selected bind:contacts bind:open {onPhotoUpload} />

  <div class="min-h-5 text-xs" role="status" aria-live="polite">
    {#if status.state === 'failed'}
      <p class="rounded-md bg-red-50 px-2 py-1 text-red-700 dark:bg-red-500/10 dark:text-red-400">Not saved: {status.message}</p>
    {:else if status.state === 'saving'}
      <p class="text-zinc-600 dark:text-zinc-400">saving…</p>
    {:else if status.state === 'saved'}
      <p class="text-green-700 dark:text-green-400">saved ✓</p>
    {/if}
  </div>
</div>
