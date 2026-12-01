<script lang="ts">
  import { images } from 'virtual:cv-data';
  import { onDestroy, onMount, tick } from 'svelte';
  import { flash, moveIndicator, popIn, pressable, zoomEase } from './lib/motion';
  import { anchorShift, clampScale, fitScale, pageCoordAt, stepDown, stepUp, wheelScale } from './lib/zoom';
  import type { DataFile } from './lib/dataset';
  import type { Path } from './lib/store';
  import { dataPathAttr, revealIds } from './lib/dataTree';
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
    MARGIN_MM, PAPERS, buildTree, fit, initialContacts, presetFromSearch,
    type Contact, type PaperId, type TreeNode,
  } from './lib/selection';
  import {
    presetState, reconcile, type OrderState,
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

  // Preview-only zoom (screen only, not saved). `scale` 1 = 100%. Fit mode refits on resize until a manual zoom.
  let scale = $state(1);
  let fitMode = $state(true);
  let canvas = $state<HTMLElement>();
  let sizer = $state<HTMLElement>();
  let cw = $state(0);
  let ch = $state(0);
  let pageW = $state(0);
  let pageH = $state(0);
  $effect(() => {
    if (fitMode) scale = fitScale(cw, ch, pageW, pageH);
  });
  const readCanvas = () => {
    if (!canvas) return;
    cw = canvas.clientWidth;
    ch = canvas.clientHeight;
  };
  /** Manual zoom to `next`, keeping the page point under (cx, cy) (viewport px; default: centre of the preview) fixed. */
  async function zoomTo(next: number, cx?: number, cy?: number) {
    if (!canvas || !sizer) return;
    const old = scale;
    const target = clampScale(next);
    fitMode = false;
    if (target === old) return;
    const c = canvas.getBoundingClientRect();
    const x = cx ?? c.left + c.width / 2;
    const y = cy ?? c.top + c.height / 2;
    const r = sizer.getBoundingClientRect();
    const px = pageCoordAt(x, r.left, old);
    const py = pageCoordAt(y, r.top, old);
    scale = target;
    await tick();
    const r2 = sizer.getBoundingClientRect();
    canvas.scrollLeft += anchorShift(px, target, r2.left, x);
    canvas.scrollTop += anchorShift(py, target, r2.top, y);
    if (pageEl) zoomEase(pageEl, old, target);
  }
  async function zoomFit() {
    const old = scale;
    fitMode = true;
    await tick();
    if (pageEl && scale !== old) zoomEase(pageEl, old, scale);
  }
  let pageEl = $state<HTMLElement>();
  let tabsEl = $state<HTMLElement>();
  let indEl = $state<HTMLElement>();
  let indFirst = true;
  $effect(() => {
    tab;
    if (!tabsEl || !indEl) return;
    const a = tabsEl.querySelector<HTMLElement>('[aria-selected="true"]');
    if (a) { moveIndicator(indEl, a, indFirst); indFirst = false; }
  });
  const overPreview = (e: { target: EventTarget | null }) => !!canvas && e.target instanceof Node && canvas.contains(e.target);
  onMount(() => {
    readCanvas();
    const ro = new ResizeObserver(readCanvas);
    if (canvas) ro.observe(canvas);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key;
      if (k === '=' || k === '+' || e.code === 'NumpadAdd') zoomTo(stepUp(scale));
      else if (k === '-' || k === '_' || e.code === 'NumpadSubtract') zoomTo(stepDown(scale));
      else if (k === '0' || e.code === 'Numpad0') zoomTo(1);
      else return;
      e.preventDefault();
    };
    // Non-passive: ctrl+wheel (pinch in Chrome/Firefox) must never zoom the site; over the preview it zooms the preview.
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      if (overPreview(e)) zoomTo(wheelScale(scale, e.deltaY, e.deltaMode), e.clientX, e.clientY);
    };
    // Safari pinch fires WebKit gesture events instead of wheel (https://developer.mozilla.org/en-US/docs/Web/API/GestureEvent).
    let g0 = 1;
    const onGesture = (e: Event) => {
      e.preventDefault();
      const ge = e as Event & { scale: number; clientX: number; clientY: number };
      if (e.type === 'gesturestart') g0 = scale;
      else if (e.type === 'gesturechange' && overPreview(e)) zoomTo(g0 * ge.scale, ge.clientX, ge.clientY);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: false });
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) window.addEventListener(t, onGesture);
    return () => {
      ro.disconnect();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
      for (const t of ['gesturestart', 'gesturechange', 'gestureend']) window.removeEventListener(t, onGesture);
    };
  });
  /** Expanded Data-tree ids (section ids, item ids, 'header'); a preview click replaces the set (collapses everything else) to reveal a field. */
  let open = $state.raw<Set<string>>(new Set());
  /** Preview click -> show that field in the Data tab (no focus change: the caret stays in the preview). */
  async function reveal(file: DataFile, path: Path) {
    tab = 'data';
    open = new Set(revealIds(file, path, files));
    const sel = `[data-path="${dataPathAttr(file, path)}"]`;
    await tick();
    for (let i = 0; i < 30; i++) { // the Data panel is lazy-loaded: wait for the node
      const el = document.querySelector<HTMLElement>(sel);
      if (el) {
        const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
        flash(el);
        return;
      }
      await new Promise((r) => requestAnimationFrame(r));
    }
  }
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
  const pageCss = $derived(`@page{size:${paper.css};margin:${MARGIN_MM}mm}`);

  const card = 'g-card rounded-xl p-3';
  const field = 'g-input mt-1 block w-full rounded-md px-2 py-1.5';
  const heading = 'g-muted mb-2 text-xs font-semibold uppercase tracking-wide';
</script>

<svelte:head>{@html `<style>${pageCss}</style>`}</svelte:head>

<div {@attach pressable} class="glass-app flex h-screen flex-col font-sans print:block print:h-auto">
  <header class="no-print g-glass g-bar sticky top-0 z-10 flex shrink-0 items-center justify-between px-4 py-2">
    <h1 class="text-sm font-semibold tracking-tight"><span class="g-brand">CV</span> generator</h1>
    <button class="g-primary rounded-md px-3 py-1.5 text-sm font-medium" onclick={() => window.print()}>Export PDF</button>
  </header>

  <div class="flex min-h-0 flex-1 print:block">
    <aside class="no-print g-glass g-side flex w-96 shrink-0 flex-col text-sm">
      {#if actions}<VersionBar {init} {actions} />{/if}
      <div bind:this={tabsEl} role="tablist" aria-label="Left panel" class="g-tabs m-3 mb-0 flex gap-1 rounded-lg p-1">
        <span bind:this={indEl} class="g-ind" aria-hidden="true"></span>
        {#each [['layout', 'Layout'], ['data', 'Data']] as const as [id, label] (id)}
          <button
            role="tab" aria-selected={tab === id} id="tab-{id}" aria-controls="panel-{id}"
            class="g-tab flex-1 rounded-md px-3 py-1 font-medium"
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
              <div class="mt-2 h-2 overflow-hidden rounded-full g-track">
                <div class="g-fill h-full rounded-full {meter.overflow ? 'bg-red-500' : meter.ratio > 0.92 ? 'bg-amber-400' : 'bg-emerald-500'}" style="width:{Math.min(100, meter.ratio * 100)}%"></div>
              </div>
              {#if meter.overflow}
                <p class="mt-2 g-err" role="alert">Overflows one {paper.label} page ({meter.pages} pages). Uncheck something.</p>
              {/if}
            </section>

            <section class={card}>
              <h2 class={heading}>Photo</h2>
              <div class="g-sep mb-2 space-y-1 pb-2">
                <label class="flex items-center gap-2 font-medium">
                  <input type="checkbox" class="accent-accent-600" bind:checked={photoOn} disabled={!photoSrc} /> Photo
                </label>
                {#if !photoSrc}<p class="g-muted text-xs">Upload a photo</p>{/if}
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
            </section>
          </div>
        {:else}
          <div role="tabpanel" id="panel-data" aria-labelledby="tab-data">
            {#if photoError}<p role="alert" class="mb-2 g-errbox rounded-md px-2 py-1 text-xs">{photoError}</p>{/if}
            {#await import('./lib/DataPanel.svelte') then { default: DataPanel }}
              <DataPanel {store} {data} {tree} bind:order bind:selected bind:contacts bind:open onPhotoUpload={upload} />
            {/await}
          </div>
        {/if}
      </div>
    </aside>

    <div class="preview-wrap relative flex min-h-0 min-w-0 flex-1 print:block">
    <main bind:this={canvas} class="canvas flex-1 overflow-auto p-8 print:overflow-visible print:p-0">
      <div bind:this={sizer} class="zoom-sizer mx-auto" data-testid="zoom-sizer" style="width:{pageW * scale}px;height:{pageH * scale}px">
      <div bind:this={pageEl} bind:offsetWidth={pageW} bind:offsetHeight={pageH} data-testid="zoom-page" class="page page-glow relative bg-white" style="width:{paper.widthMm}mm;min-height:{paper.heightMm}mm;padding:{MARGIN_MM}mm;transform-origin:0 0;transform:{scale === 1 ? 'none' : `scale(${scale})`}">
        <div bind:clientHeight={contentH}>
          <Resume cv={data} {reveal} edit={(file, path, v) => store.updateAt(file, path, v)} {order} {selected} {contacts} photo={photoOn && photoSrc ? { src: photoSrc, mode: photoMode } : undefined} />
        </div>
        <div class="page-end pointer-events-none absolute left-0 right-0 border-t border-dashed border-red-400" style="top:{paper.heightMm - MARGIN_MM}mm" title="End of page 1"></div>
      </div>
      </div>
    </main>
    <div {@attach popIn} class="zoom-pill no-print g-glass" data-testid="zoom-pill" role="group" aria-label="Preview zoom">
      <button type="button" class="zoom-btn" data-testid="zoom-out" aria-label="Zoom out" title="Zoom out (Ctrl/Cmd −)" onclick={() => zoomTo(stepDown(scale))}>−</button>
      <span class="zoom-pct" data-testid="zoom-pct" aria-live="polite">{Math.round(scale * 100)}%</span>
      <button type="button" class="zoom-btn" data-testid="zoom-in" aria-label="Zoom in" title="Zoom in (Ctrl/Cmd +)" onclick={() => zoomTo(stepUp(scale))}>+</button>
      <span class="zoom-sep" aria-hidden="true"></span>
      <button type="button" class="zoom-btn zoom-fit" data-testid="zoom-fit" aria-pressed={fitMode} title="Fit page to the preview" onclick={zoomFit}>Fit</button>
    </div>
    </div>
  </div>
</div>
