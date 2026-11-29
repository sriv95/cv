<script lang="ts">
  import cv from 'virtual:cv-data';
  import Resume from './Resume.svelte';
  import type { SectionId } from './lib/schema';
  import {
    MARGIN_MM, PAPERS, buildTree, fit, initialContacts, initialSelection, move,
    presetFromSearch, sectionOrder, toggle, type PaperId, type TreeNode,
  } from './lib/selection';

  const tree = buildTree(cv);
  const first = presetFromSearch(location.search, cv.presets);

  let presetId = $state(first?.id ?? '');
  let order = $state<SectionId[]>(sectionOrder(cv, first));
  let selected = $state<Set<string>>(initialSelection(cv, first));
  let contacts = $state(initialContacts(cv.header));
  let paperId = $state<PaperId>('a4');
  let contentH = $state(0);
  let open = $state<Set<string>>(new Set());

  const paper = $derived(PAPERS[paperId]);
  const meter = $derived(fit(contentH, paper));

  function pickPreset() {
    const p = cv.presets.find((x) => x.id === presetId);
    order = sectionOrder(cv, p);
    selected = initialSelection(cv, p);
    const u = new URL(location.href);
    if (p) u.searchParams.set('preset', p.id);
    else u.searchParams.delete('preset');
    history.replaceState(null, '', u);
  }
  const flip = (id: string) => {
    const n = new Set(open);
    n.has(id) ? n.delete(id) : n.add(id);
    open = n;
  };
  const pageCss = $derived(`@page{size:${paper.css};margin:${MARGIN_MM}mm}`);
</script>

<svelte:head>{@html `<style>${pageCss}</style>`}</svelte:head>

<div class="flex h-screen bg-neutral-300 print:block print:h-auto print:bg-white">
  <aside class="no-print w-80 shrink-0 space-y-4 overflow-y-auto bg-white p-3 font-sans text-sm">
    <label class="block">Preset
      <select class="mt-1 block w-full rounded border p-1" bind:value={presetId} onchange={pickPreset}>
        <option value="">All</option>
        {#each cv.presets as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
      </select>
    </label>

    <label class="block">Paper
      <select class="mt-1 block w-full rounded border p-1" bind:value={paperId}>
        {#each Object.values(PAPERS) as p (p.id)}<option value={p.id}>{p.label}</option>{/each}
      </select>
    </label>

    <div>
      <div class="flex justify-between"><span>One-page fit</span><span>{Math.round(meter.ratio * 100)}%</span></div>
      <div class="mt-1 h-2 overflow-hidden rounded bg-neutral-200">
        <div class="h-full {meter.overflow ? 'bg-red-600' : meter.ratio > 0.92 ? 'bg-amber-500' : 'bg-green-600'}" style="width:{Math.min(100, meter.ratio * 100)}%"></div>
      </div>
      {#if meter.overflow}
        <p class="mt-1 text-red-700" role="alert">Overflows one {paper.label} page ({meter.pages} pages). Uncheck something.</p>
      {/if}
    </div>

    <button class="w-full rounded bg-black p-2 text-white" onclick={() => window.print()}>Export PDF (print)</button>

    <fieldset>
      <legend class="font-bold">Contact</legend>
      {#each contacts as c, i (c.key)}
        <div class="mt-1 flex items-center gap-1">
          <input type="checkbox" bind:checked={c.on} aria-label="Show {c.label}" />
          <input class="min-w-0 flex-1 rounded border px-1" bind:value={c.text} aria-label={c.label} />
          <button disabled={i === 0} onclick={() => (contacts = move(contacts, i, -1))} aria-label="Move {c.label} up">↑</button>
          <button disabled={i === contacts.length - 1} onclick={() => (contacts = move(contacts, i, 1))} aria-label="Move {c.label} down">↓</button>
        </div>
      {/each}
    </fieldset>

    <fieldset>
      <legend class="font-bold">Sections</legend>
      {#each order as sid, i (sid)}
        {@render node(tree[sid], 0, i)}
      {/each}
    </fieldset>
  </aside>

  <main class="flex-1 overflow-auto p-6 print:overflow-visible print:p-0">
    <div class="page relative mx-auto bg-white shadow" style="width:{paper.widthMm}mm;min-height:{paper.heightMm}mm;padding:{MARGIN_MM}mm">
      <div bind:clientHeight={contentH}>
        <Resume {cv} {order} {selected} {contacts} />
      </div>
      <div class="page-end pointer-events-none absolute left-0 right-0 border-t border-dashed border-red-400" style="top:{paper.heightMm - MARGIN_MM}mm" title="End of page 1"></div>
    </div>
  </main>
</div>

{#snippet node(n: TreeNode, depth: number, secIndex: number)}
  <div style="padding-left:{depth * 14}px">
    <div class="flex items-center gap-1 py-px">
      {#if n.children.length}
        <button class="w-4" onclick={() => flip(n.id)} aria-label="Expand {n.label}">{open.has(n.id) ? '▾' : '▸'}</button>
      {:else}<span class="w-4"></span>{/if}
      <label class="flex min-w-0 flex-1 items-center gap-1">
        <input type="checkbox" checked={selected.has(n.id)} onchange={() => (selected = toggle(cv, selected, n.id))} />
        <span class="truncate {n.kind === 'section' ? 'font-bold' : ''}" title={n.label}>{n.label}</span>
      </label>
      {#if n.kind === 'section'}
        <button disabled={secIndex === 0} onclick={() => (order = move(order, secIndex, -1))} aria-label="Move {n.label} up">↑</button>
        <button disabled={secIndex === order.length - 1} onclick={() => (order = move(order, secIndex, 1))} aria-label="Move {n.label} down">↓</button>
      {/if}
    </div>
    {#if open.has(n.id)}
      {#each n.children as c (c.id)}{@render node(c, depth + 1, 0)}{/each}
    {/if}
  </div>
{/snippet}
