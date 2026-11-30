<script lang="ts">
  import type { Ctx, Path } from './ui';
  import { btnCls, errCls, inputCls } from './ui';

  /** Optional list of short strings (coursework) shown as chips with add and remove. */
  let { ctx, path, value, label }: { ctx: Ctx; path: Path; value: unknown; label: string } = $props();
  const items = $derived(Array.isArray(value) ? (value as string[]) : []);
  let draft = $state('');
  let error = $state('');

  function save(next: string[]) {
    const r = ctx.store.setAt(ctx.file, path, next.length ? next : undefined);
    error = r.ok ? '' : (r.error.detail ?? r.error.message);
    return r.ok;
  }
  function add() {
    const t = draft.trim();
    if (!t) return;
    if (save([...items, t])) draft = '';
  }
</script>

<div>
  <span class="mb-0.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">{label}</span>
  <ul class="mb-1 flex flex-wrap gap-1">
    {#each items as c, i (i + c)}
      <li class="flex items-center gap-1 rounded-full bg-zinc-200 px-2 py-0.5 text-xs dark:bg-zinc-800">
        {c}
        <button type="button" class="font-bold text-zinc-500 hover:text-red-600 focus-visible:outline-2 focus-visible:outline-accent-500" aria-label="Remove {c}" onclick={() => save(items.filter((_, j) => j !== i))}>×</button>
      </li>
    {/each}
  </ul>
  <div class="flex gap-1">
    <input
      type="text" class={inputCls} placeholder="Add a course" aria-label="{label}: new item" bind:value={draft}
      onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
    />
    <button type="button" class={btnCls} onclick={add}>Add</button>
  </div>
  {#if error}<p class={errCls} role="alert">{error}</p>{/if}
</div>
