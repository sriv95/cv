<script lang="ts">
  import { allIds, uniqueId } from '../ids';
  import BulletList from './BulletList.svelte';
  import Chips from './Chips.svelte';
  import Field from './Field.svelte';
  import { SECTION_DEFS } from './sections';
  import type { SectionId } from '../schema';
  import type { Ctx } from './ui';
  import { btnCls, errCls } from './ui';

  type Item = Record<string, unknown> & { id: string; bullets?: { id: string; text: string }[] };
  let { ctx, id, value }: { ctx: Ctx; id: SectionId; value: { title: string; items: Item[] } } = $props();
  const def = $derived(SECTION_DEFS[id]);
  let open = $state(new Set<string>());
  let error = $state('');

  const titleOf = (it: Item) => def.titleKeys.map((k) => String(it[k] ?? '')).filter(Boolean).join(' · ') || '(untitled)';
  const report = (r: { ok: boolean; error?: { message: string } }) => (error = r.ok ? '' : (r.error?.message ?? 'Not saved'));

  function add() {
    const itemId = uniqueId(def.blank[def.titleKeys[0]], allIds(ctx.store.files), id);
    const entry: Record<string, unknown> = { id: itemId, ...def.blank };
    if (def.bullets) entry.bullets = [];
    const r = ctx.store.addEntry(ctx.file, ['items'], entry);
    report(r);
    if (r.ok) open = new Set(open).add(itemId);
  }
  function toggle(itemId: string, isOpen: boolean) {
    const next = new Set(open);
    if (isOpen) next.add(itemId);
    else next.delete(itemId);
    open = next;
  }
  function remove(i: number, it: Item) {
    if (!confirm(`Delete "${titleOf(it)}"?`)) return;
    report(ctx.store.deleteEntry(ctx.file, ['items'], i));
  }
</script>

<div class="space-y-2">
  <Field {ctx} path={['title']} value={value.title} label="Section title" />
  {#each value.items as it, i (it.id)}
    <details class="rounded-lg border border-zinc-300 bg-white dark:border-zinc-700 dark:bg-zinc-950" open={open.has(it.id)} ontoggle={(e) => toggle(it.id, e.currentTarget.open)}>
      <summary class="cursor-pointer select-none px-2 py-1.5 text-xs font-semibold">{titleOf(it)}</summary>
      <div class="space-y-2 border-t border-zinc-200 p-2 dark:border-zinc-800">
        {#each def.fields as f (f.key)}
          <Field {ctx} path={['items', i, f.key]} value={it[f.key]} label={f.label} optional={f.optional} multiline={f.multiline} />
        {/each}
        {#if def.coursework}
          <Chips {ctx} path={['items', i, 'coursework']} value={it.coursework} label="Coursework" />
        {/if}
        {#if def.bullets}
          <BulletList {ctx} listPath={['items', i, 'bullets']} bullets={it.bullets ?? []} />
        {/if}
        <button type="button" class={btnCls} onclick={() => remove(i, it)}>Delete {def.entry}</button>
      </div>
    </details>
  {/each}
  <button type="button" class={btnCls} onclick={add}>+ Add {def.entry}</button>
  {#if error}<p class={errCls} role="alert">{error}</p>{/if}
</div>
