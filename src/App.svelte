<script lang="ts">
  import { images } from 'virtual:cv-data';
  import { onDestroy } from 'svelte';
  import type { Api } from './lib/api';
  import type { SaveStatus } from './lib/autosave';
  import { createCvStore } from './lib/store';
  import type { Actions, Init } from './lib/boot';
  import { mergeContacts, restoreContacts } from './lib/layout';
    import VersionBar from './lib/VersionBar.svelte';
  import type { TextMode } from './lib/photo';
  import Resume from './Resume.svelte';
  import { lookupPhoto } from './lib/photomap';
  import type { CvData } from './lib/schema';
  import type { FileValues } from './lib/store';
  import {
    MARGIN_MM, PAPERS, buildTree, fit, initialContacts, presetFromSearch, toggle,
    type Contact, type PaperId, type TreeNode,
  } from './lib/selection';
  import {
    moveBy, moveNode, moveNodeDown, moveNodeUp, moveTo, presetState, reconcile, type OrderState,
  } from './lib/order';

  /** `api` set = server mode (autosave to `init.versionId`); unset = offline build-time data, nothing saved. */
  let { init, actions, api }: { init: Init; actions?: Actions; api?: Api } = $props();
  const initialData = init.data;
  const L = init.layout;
  const urlPreset = presetFromSearch(location.search, initialData.presets);
  const first = urlPreset ?? initialData.presets.find((p) => p.id === L.preset);
  const start = !urlPreset && L.selected && L.order ? reconcile({ selected: new Set(L.selected), order: L.order }, initialData) : presetState(initialData, first);

  let data = $state.raw<CvData>(initialData);
  let presetId = $state(first?.id ?? '');
  let order = $state.raw<OrderState>(start.order);
  let selected = $state.raw<Set<string>>(start.selected);
  let contacts = $state<Contact[]>(restoreContacts(L.contacts, initialContacts(initialData.header)));
  let paperId = $state<PaperId>(L.paper ?? 'a4');

  // The one data store: the Data panel (and later the preview) mutate it; it validates, notifies and autosaves.
  const vid = init.versionId;
  const store = createCvStore(init.files, api && vid !== null ? { put: (f, v) => api.putFile(vid, f, v) } : {});
  const saver = store.saver;
  let saveStatus = $state<SaveStatus>(store.status);
  let files = $state.raw<FileValues>(init.files);
  export const flush = () => store.flush();
  let contentH = $state(0);
  let open = $state<Set<string>>(new Set());
  let photoOn = $state(L.photoOn ?? false);
  let photoMode = $state<TextMode>(L.photoMode ?? 'page');
  let uploadUrl = $state<string | undefined>();
  // Build-time photo keeps its data URL; a photo: edited later resolves through the image map.
  let dataPhoto = $state<string | undefined>(init.photoUrl);
  let photoError = $state<string | null>(null);
  // Subscribe only after the state setData touches is declared: subscribe calls back at once, and offline the store's data is a new object.
  const unsub = store.subscribe((s) => {
    saveStatus = s.status;
    files = s.files;
    if (s.data !== data) setData(s.data);
  });
  onDestroy(() => {
    unsub();
    void store.dispose();
  });
  const photoSrc = $derived(uploadUrl ?? dataPhoto);
  async function upload(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    if (!f) return;
    if (api) {
      input.value = '';
      try {
        await api.putPhoto(vid!, f);
        dataPhoto = api.photoUrl(vid!);
        photoError = null;
        photoOn = true;
      } catch (err) {
        photoError = `Photo not saved: ${(err as Error).message}`;
      }
      return;
    }
    if (uploadUrl) URL.revokeObjectURL(uploadUrl);
    uploadUrl = URL.createObjectURL(f);
    photoOn = true;
    input.value = '';
  }
  onDestroy(() => uploadUrl && URL.revokeObjectURL(uploadUrl));
  let tab = $state<'layout' | 'data'>('layout');

  const tree = $derived(buildTree(data));
  const paper = $derived(PAPERS[paperId]);
  const meter = $derived(fit(contentH, paper));

  /** Replace the dataset at runtime (used by the Data panel); selection and order survive by id. */
  function setData(next: CvData) {
    const r = reconcile({ selected, order }, next);
    data = next;
    if (!api) {
      const ph = lookupPhoto(next.header.photo, images, initialData.header.photo, init.photoUrl);
      if (ph.ok) {
        dataPhoto = ph.url;
        photoError = null;
      } else photoError = ph.error;
    }
    selected = r.selected;
    order = r.order;
    const fresh = initialContacts(next.header);
    contacts = mergeContacts(contacts, fresh);
    if (presetId && !next.presets.some((p) => p.id === presetId)) presetId = '';
  }

  // Layout autosave: any change of the layout state queues one save of the whole layout.
  const layoutJson = $derived(
    JSON.stringify({ preset: presetId, paper: paperId, photoOn, photoMode, selected: [...selected], order, contacts: contacts.map(({ key, text, on }) => ({ key, text, on })) }),
  );
  let lastLayout: string | undefined;
  $effect(() => {
    const j = layoutJson;
    if (!saver || j === lastLayout) return;
    const first = lastLayout === undefined;
    lastLayout = j;
    if (!first) saver.queue('layout', () => api!.putLayout(vid!, JSON.parse(j)));
  });

  function pickPreset() {
    const p = data.presets.find((x) => x.id === presetId);
    const s = presetState(data, p);
    order = s.order;
    selected = s.selected;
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

  /** Children of `n` in the current manual order. */
  function kids(n: TreeNode): TreeNode[] {
    const pos = new Map((order.children[n.id] ?? []).map((id, i) => [id, i]));
    return [...n.children].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity));
  }
  const sectionNodes = $derived(order.sections.map((s) => tree[s]).filter(Boolean));

  // Native drag and drop. One drag at a time; drops only count inside the same parent group.
  let drag = $state<{ group: string; id: string } | null>(null);
  let over = $state<string | null>(null);
  const groupOf = (parent: string | null) => parent ?? '#sections';
  function dragStart(e: DragEvent, group: string, id: string) {
    drag = { group, id };
    e.dataTransfer?.setData('text/plain', id);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
    const row = (e.currentTarget as HTMLElement).closest('[data-row]');
    if (row && e.dataTransfer) e.dataTransfer.setDragImage(row, 8, 8);
  }
  function dragOver(e: DragEvent, group: string, id: string) {
    if (!drag || drag.group !== group) return;
    e.preventDefault();
    over = id;
  }
  function dropTreeRow(e: DragEvent, parent: string | null, id: string, index: number) {
    if (!drag || drag.group !== groupOf(parent)) return;
    e.preventDefault();
    order = moveNode(order, parent, drag.id, index);
    void id;
    dragEnd();
  }
  function dropContact(e: DragEvent, index: number) {
    if (!drag || drag.group !== '#contacts') return;
    e.preventDefault();
    contacts = moveTo(contacts, contacts.findIndex((c) => c.key === drag!.id), index);
    dragEnd();
  }
  const dragEnd = () => ((drag = null), (over = null));

  const rowCls = (group: string, id: string) =>
    `flex items-center gap-1 rounded-md py-0.5 pr-1 ${drag?.id === id && drag.group === group ? 'opacity-40' : ''} ${over === id && drag?.group === group && drag.id !== id ? 'bg-accent-50 ring-1 ring-accent-400 dark:bg-accent-500/10' : ''}`;
  const iconBtn =
    'grid size-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-zinc-200 hover:text-zinc-700 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:pointer-events-none disabled:opacity-30 dark:hover:bg-zinc-700 dark:hover:text-zinc-200';
  const card = 'rounded-xl border border-zinc-200 bg-white p-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900';
  const field =
    'mt-1 block w-full rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-zinc-900 focus-visible:outline-2 focus-visible:outline-accent-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100';
  const heading = 'mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400';
</script>

<svelte:head>{@html `<style>${pageCss}</style>`}</svelte:head>

<div class="flex h-screen flex-col bg-zinc-100 font-sans text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100 print:block print:h-auto print:bg-white">
  <header class="no-print sticky top-0 z-10 flex shrink-0 items-center justify-between border-b border-zinc-200 bg-white/90 px-4 py-2 backdrop-blur dark:border-zinc-800 dark:bg-zinc-900/90">
    <h1 class="text-sm font-semibold tracking-tight"><span class="text-accent-600 dark:text-accent-400">CV</span> generator</h1>
    <button class="rounded-md bg-accent-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-accent-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-500" onclick={() => window.print()}>Export PDF</button>
  </header>

  <div class="flex min-h-0 flex-1 print:block">
    <aside class="no-print flex w-96 shrink-0 flex-col border-r border-zinc-200 bg-zinc-50 text-sm dark:border-zinc-800 dark:bg-zinc-900/40">
      {#if actions}<VersionBar {init} {actions} />{/if}
      <div role="tablist" aria-label="Left panel" class="m-3 mb-0 flex gap-1 rounded-lg bg-zinc-200 p-1 dark:bg-zinc-800">
        {#each [['layout', 'Layout'], ['data', 'Data']] as const as [id, label] (id)}
          <button
            role="tab" aria-selected={tab === id} id="tab-{id}" aria-controls="panel-{id}"
            class="flex-1 rounded-md px-3 py-1 font-medium focus-visible:outline-2 focus-visible:outline-accent-500 {tab === id ? 'bg-white text-accent-700 shadow-sm dark:bg-zinc-950 dark:text-accent-400' : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'}"
            onclick={() => (tab = id)}
          >{label}</button>
        {/each}
      </div>

      <div class="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {#if tab === 'layout'}
          <div role="tabpanel" id="panel-layout" aria-labelledby="tab-layout" class="space-y-3">
            <section class="{card} space-y-3">
              <label class="block font-medium">Preset
                <select class={field} bind:value={presetId} onchange={pickPreset}>
                  <option value="">All</option>
                  {#each data.presets as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
                </select>
              </label>
              <label class="block font-medium">Paper
                <select class={field} bind:value={paperId}>
                  {#each Object.values(PAPERS) as p (p.id)}<option value={p.id}>{p.label}</option>{/each}
                </select>
              </label>
            </section>

            <section class={card}>
              <div class="flex justify-between font-medium"><span>One-page fit</span><span>{Math.round(meter.ratio * 100)}%</span></div>
              <div class="mt-2 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div class="h-full rounded-full {meter.overflow ? 'bg-red-600' : meter.ratio > 0.92 ? 'bg-amber-500' : 'bg-green-600'}" style="width:{Math.min(100, meter.ratio * 100)}%"></div>
              </div>
              {#if meter.overflow}
                <p class="mt-2 text-red-700 dark:text-red-400" role="alert">Overflows one {paper.label} page ({meter.pages} pages). Uncheck something.</p>
              {/if}
            </section>

            <section class={card}>
              <h2 class={heading}>Contact</h2>
              <div class="mb-2 space-y-1 border-b border-zinc-200 pb-2 dark:border-zinc-800">
                <label class="flex items-center gap-2 font-medium">
                  <input type="checkbox" class="accent-accent-600" bind:checked={photoOn} disabled={!photoSrc} /> Photo
                </label>
                {#if !photoSrc}<p class="text-xs text-zinc-500">Upload a photo</p>{/if}
                <label class="block text-xs">Upload photo
                  <input type="file" accept="image/*" class="mt-0.5 block w-full text-xs" onchange={upload} />
                </label>
                {#if photoOn && photoSrc}
                  <fieldset class="text-xs">
                    <legend class="sr-only">Text position</legend>
                    <label class="mr-3"><input type="radio" class="accent-accent-600" name="photo-mode" value="page" bind:group={photoMode} /> Page-centered</label>
                    <label><input type="radio" class="accent-accent-600" name="photo-mode" value="remaining" bind:group={photoMode} /> Centered in remaining space</label>
                  </fieldset>
                {/if}
              </div>
              <div role="group" aria-label="Contact" class="space-y-0.5">
                {#each contacts as c, i (c.key)}
                  <div data-row role="presentation" class={rowCls('#contacts', c.key)}
                    ondragover={(e) => dragOver(e, '#contacts', c.key)} ondrop={(e) => dropContact(e, i)}>
                    {@render handle('#contacts', c.key, c.label)}
                    <input type="checkbox" class="accent-accent-600" bind:checked={c.on} aria-label="Show {c.label}" />
                    <input class="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-1.5 py-0.5 dark:border-zinc-700 dark:bg-zinc-950" bind:value={c.text} aria-label={c.label} />
                    {@render arrows(c.label, i === 0, i === contacts.length - 1, () => (contacts = moveBy(contacts, i, -1)), () => (contacts = moveBy(contacts, i, 1)))}
                  </div>
                {/each}
              </div>
            </section>

            <section class={card}>
              <fieldset class="min-w-0">
                <legend class={heading}>Sections</legend>
                {#each sectionNodes as n, i (n.id)}
                  {@render node(n, 0, null, i, sectionNodes.length)}
                {/each}
              </fieldset>
            </section>
          </div>
        {:else}
          <div role="tabpanel" id="panel-data" aria-labelledby="tab-data">
            {#if photoError}<p role="alert" class="mb-2 rounded-md bg-red-50 px-2 py-1 text-xs text-red-700 dark:bg-red-500/10 dark:text-red-400">{photoError}</p>{/if}
            {#await import('./lib/DataPanel.svelte') then { default: DataPanel }}
              <DataPanel {store} onPhotoUpload={upload} />
            {/await}
          </div>
        {/if}
      </div>
    </aside>

    <main class="canvas flex-1 overflow-auto bg-zinc-200 p-8 dark:bg-zinc-800 print:overflow-visible print:p-0">
      <div class="page relative mx-auto bg-white shadow-xl ring-1 ring-black/5" style="width:{paper.widthMm}mm;min-height:{paper.heightMm}mm;padding:{MARGIN_MM}mm">
        <div bind:clientHeight={contentH}>
          <Resume cv={data} edit={(file, path, v) => store.updateAt(file, path, v)} {order} {selected} {contacts} photo={photoOn && photoSrc ? { src: photoSrc, mode: photoMode } : undefined} />
        </div>
        <div class="page-end pointer-events-none absolute left-0 right-0 border-t border-dashed border-red-400" style="top:{paper.heightMm - MARGIN_MM}mm" title="End of page 1"></div>
      </div>
    </main>
  </div>
</div>

{#snippet handle(group: string, id: string, label: string)}
  <span
    role="presentation" draggable="true" title="Drag to reorder"
    class="grid size-6 shrink-0 cursor-grab place-items-center rounded text-zinc-400 hover:text-zinc-700 active:cursor-grabbing dark:hover:text-zinc-200"
    ondragstart={(e) => dragStart(e, group, id)} ondragend={dragEnd} aria-hidden="true" data-label={label}
  >
    <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor" aria-hidden="true">
      <circle cx="2" cy="2" r="1.3" /><circle cx="8" cy="2" r="1.3" /><circle cx="2" cy="7" r="1.3" />
      <circle cx="8" cy="7" r="1.3" /><circle cx="2" cy="12" r="1.3" /><circle cx="8" cy="12" r="1.3" />
    </svg>
  </span>
{/snippet}

{#snippet arrows(label: string, isFirst: boolean, isLast: boolean, up: () => void, down: () => void)}
  <button type="button" class={iconBtn} disabled={isFirst} onclick={up} aria-label="Move {label} up">↑</button>
  <button type="button" class={iconBtn} disabled={isLast} onclick={down} aria-label="Move {label} down">↓</button>
{/snippet}

{#snippet node(n: TreeNode, depth: number, parent: string | null, index: number, count: number)}
  {@const group = groupOf(parent)}
  <div style="padding-left:{depth * 14}px">
    <div data-row role="presentation" class={rowCls(group, n.id)}
      ondragover={(e) => dragOver(e, group, n.id)} ondrop={(e) => dropTreeRow(e, parent, n.id, index)}>
      {@render handle(group, n.id, n.label)}
      {#if n.children.length}
        <button class="{iconBtn} w-4" onclick={() => flip(n.id)} aria-label="Expand {n.label}">{open.has(n.id) ? '▾' : '▸'}</button>
      {:else}<span class="w-4 shrink-0"></span>{/if}
      <label class="flex min-w-0 flex-1 items-center gap-1.5">
        <input type="checkbox" class="accent-accent-600" checked={selected.has(n.id)} onchange={() => (selected = toggle(data, selected, n.id))} />
        <span class="truncate {n.kind === 'section' ? 'font-semibold' : ''}" title={n.label}>{n.label}</span>
      </label>
      {@render arrows(n.label, index === 0, index === count - 1, () => (order = moveNodeUp(order, parent, n.id)), () => (order = moveNodeDown(order, parent, n.id)))}
    </div>
    {#if open.has(n.id)}
      {@const ks = kids(n)}
      {#each ks as c, ci (c.id)}{@render node(c, depth + 1, n.id, ci, ks.length)}{/each}
    {/if}
  </div>
{/snippet}
