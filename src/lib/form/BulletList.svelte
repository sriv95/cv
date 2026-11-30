<script lang="ts">
  import { allIds, uniqueId } from '../ids';
  import Field from './Field.svelte';
  import type { Ctx, Path } from './ui';
  import { btnCls, errCls } from './ui';

  /** Bullets of one entry: a text row each, with drag handle, up/down and delete, plus "+ Add bullet". */
  let { ctx, listPath, bullets }: { ctx: Ctx; listPath: Path; bullets: { id: string; text: string }[] } = $props();
  let error = $state('');
  let dragFrom = $state<number | null>(null);

  const report = (r: { ok: boolean; error?: { message: string } }) => (error = r.ok ? '' : (r.error?.message ?? 'Not saved'));
  const move = (from: number, to: number) => from !== to && to >= 0 && to < bullets.length && report(ctx.store.moveEntry(ctx.file, listPath, from, to));
  const add = () => {
    const id = uniqueId('new bullet', allIds(ctx.store.files), 'bullet');
    report(ctx.store.addEntry(ctx.file, listPath, { id, text: 'New bullet' }));
  };
  const small = btnCls + ' px-1.5';
</script>

<div>
  <span class="mb-0.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400">Bullets</span>
  <ul class="space-y-1">
    {#each bullets as b, i (b.id)}
      <li
        class="flex items-start gap-1 rounded-md {dragFrom === i ? 'opacity-50' : ''}"
        ondragover={(e) => dragFrom !== null && e.preventDefault()}
        ondrop={(e) => { e.preventDefault(); if (dragFrom !== null) move(dragFrom, i); dragFrom = null; }}
      >
        <span
          class="mt-1 cursor-grab select-none px-1 text-zinc-400" role="img" aria-label="Drag to reorder" draggable="true" title="Drag to reorder"
          ondragstart={(e) => { dragFrom = i; e.dataTransfer?.setData('text/plain', b.id); }}
          ondragend={() => (dragFrom = null)}
        >⋮⋮</span>
        <div class="flex-1"><Field {ctx} path={[...listPath, i, 'text']} value={b.text} label="Bullet {i + 1}" hideLabel multiline /></div>
        <button type="button" class={small} aria-label="Move bullet {i + 1} up" disabled={i === 0} onclick={() => move(i, i - 1)}>↑</button>
        <button type="button" class={small} aria-label="Move bullet {i + 1} down" disabled={i === bullets.length - 1} onclick={() => move(i, i + 1)}>↓</button>
        <button type="button" class={small} aria-label="Delete bullet {i + 1}" onclick={() => report(ctx.store.deleteEntry(ctx.file, listPath, i))}>✕</button>
      </li>
    {/each}
  </ul>
  <button type="button" class="{btnCls} mt-1" onclick={add}>+ Add bullet</button>
  {#if error}<p class={errCls} role="alert">{error}</p>{/if}
</div>
