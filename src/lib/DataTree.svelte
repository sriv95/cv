<script lang="ts">
  import { allIds, uniqueId } from './ids';
  import { dataPathAttr } from './dataTree';
  import type { DataFile } from './dataset';
  import Chips from './form/Chips.svelte';
  import Field from './form/Field.svelte';
  import { SECTION_DEFS } from './form/sections';
  import { btnCls, errCls, type Ctx } from './form/ui';
  import { moveBy, moveNode, moveNodeDown, moveNodeUp, moveTo, type OrderState } from './order';
  import type { SectionId } from './schema';
  import { toggle, type Contact, type TreeNode } from './selection';
  import type { CvData } from './schema';
  import type { CvStore, FileValues } from './store';
  import { collapse, reveal, rowFlip } from './motion';

  /**
   * The Data tab: one accordion tree. Section rows hold entry cards, cards hold their fields and bullet rows.
   * Every row has show/hide (checkbox), drag, up/down and expand. Order, selection and expanded state are
   * owned by App (`bind:`), so the preview can reveal a field by adding ids to `open`.
   * Hooks: `data-path` on every section, card, bullet and field (see `dataPathAttr`).
   */
  let {
    store, files, data, tree, order = $bindable(), selected = $bindable(), contacts = $bindable(), open = $bindable(), onPhotoUpload,
  }: {
    store: CvStore;
    files: FileValues;
    data: CvData;
    tree: Record<SectionId, TreeNode>;
    order: OrderState;
    selected: Set<string>;
    contacts: Contact[];
    open: Set<string>;
    onPhotoUpload?: (e: Event) => void;
  } = $props();

  type Item = Record<string, unknown> & { id: string; bullets?: { id: string; text: string }[] };
  const itemsOf = (sid: SectionId) => (files[sid] as { items: Item[] }).items;
  const flip = (id: string) => {
    const n = new Set(open);
    n.has(id) ? n.delete(id) : n.add(id);
    open = n;
  };
  const kids = (n: TreeNode): TreeNode[] => {
    const pos = new Map((order.children[n.id] ?? []).map((id, i) => [id, i]));
    return [...n.children].sort((a, b) => (pos.get(a.id) ?? Infinity) - (pos.get(b.id) ?? Infinity));
  };
  const sectionNodes = $derived(order.sections.map((s) => tree[s]).filter(Boolean));
  const ctxOf = (file: DataFile): Ctx => ({ store, file });
  const titleOf = (sid: SectionId, it: Item) => SECTION_DEFS[sid].titleKeys.map((k) => String(it[k] ?? '')).filter(Boolean).join(' · ') || '(untitled)';

  let error = $state('');
  const report = (r: { ok: boolean; error?: { message: string } }) => ((error = r.ok ? '' : (r.error?.message ?? 'Not saved')), r.ok);

  function addItem(sid: SectionId) {
    const def = SECTION_DEFS[sid];
    const itemId = uniqueId(def.blank[def.titleKeys[0]], allIds(store.files), sid);
    const entry: Record<string, unknown> = { id: itemId, ...def.blank };
    if (def.bullets) entry.bullets = [];
    if (report(store.addEntry(sid, ['items'], entry))) open = new Set(open).add(itemId);
  }
  function addBullet(sid: SectionId, i: number) {
    const id = uniqueId('new bullet', allIds(store.files), 'bullet');
    report(store.addEntry(sid, ['items', i, 'bullets'], { id, text: 'New bullet' }));
  }
  function removeItem(sid: SectionId, i: number, it: Item) {
    if (!confirm(`Delete "${titleOf(sid, it)}"?`)) return;
    report(store.deleteEntry(sid, ['items'], i));
  }

  // Native drag and drop. One drag at a time; drops only count inside the same parent group.
  let drag = $state<{ group: string; id: string } | null>(null);
  let over = $state<string | null>(null);
  const groupOf = (parent: string | null) => parent ?? '#sections';
  const dragEnd = () => ((drag = null), (over = null));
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
  function dropTreeRow(e: DragEvent, parent: string | null, index: number) {
    if (!drag || drag.group !== groupOf(parent)) return;
    e.preventDefault();
    order = moveNode(order, parent, drag.id, index);
    dragEnd();
  }
  function dropContact(e: DragEvent, index: number) {
    if (!drag || drag.group !== '#contacts') return;
    e.preventDefault();
    contacts = moveTo(contacts, contacts.findIndex((c) => c.key === drag!.id), index);
    dragEnd();
  }
  const rowCls = (group: string, id: string) =>
    `g-row flex items-center gap-1 rounded-md py-0.5 pr-1 ${drag?.id === id && drag.group === group ? 'opacity-40' : ''} ${over === id && drag?.group === group && drag.id !== id ? 'g-dropover' : ''}`;
  const iconBtn =
    'g-iconbtn grid size-6 shrink-0 place-items-center rounded disabled:pointer-events-none disabled:opacity-30';

  const headerFields = [
    ['name', 'Name', false],
    ['photo', 'Photo file name', true],
  ] as const;
  const contactLabel: Record<string, string> = { address: 'Address', phone: 'Phone', email: 'Email', github: 'GitHub URL', linkedin: 'LinkedIn URL' };
  const header = $derived(files.header as Record<string, unknown>);
  // Drag-reorder settle: rows slide from their old place when the order changes.
  let rootEl = $state<HTMLElement>();
  const flip_ = rowFlip(() => rootEl);
  $effect.pre(() => { void order; flip_.before(); });
  $effect(() => { void order; flip_.after(); });
</script>

<div bind:this={rootEl} class="no-print space-y-1" role="group" aria-label="Data">
  <!-- Header: pinned first, so no reorder or hide; expand only. -->
  <div data-path={dataPathAttr('header')}>
    <div class="flex items-center gap-1 py-0.5 pr-1">
      <span class="size-6 shrink-0"></span>
      {@render caret('Header', 'header')}
      <span class="min-w-0 flex-1 truncate font-semibold">Header</span>
    </div>
    {#if open.has('header')}
      <div class="ml-6 space-y-2 g-rail py-1 pl-3" in:reveal|local out:collapse|local>
        {#each headerFields as [key, label, optional] (key)}
          <div data-path={dataPathAttr('header', [key])}><Field ctx={ctxOf('header')} path={[key]} value={header[key]} {label} {optional} /></div>
        {/each}
        {#if onPhotoUpload}
          <label class="block text-xs">Upload photo
            <input type="file" accept="image/*" class="mt-0.5 block w-full text-xs" onchange={onPhotoUpload} />
          </label>
        {/if}
        <div role="group" aria-label="Contact" class="space-y-0.5">
          {#each contacts as c, i (c.key)}
            <div data-row data-path={dataPathAttr('header', [c.key])} role="presentation" class={rowCls('#contacts', c.key)}
              ondragover={(e) => dragOver(e, '#contacts', c.key)} ondrop={(e) => dropContact(e, i)}>
              {@render handle('#contacts', c.key, c.label)}
              <input type="checkbox" class="accent-accent-600" bind:checked={c.on} aria-label="Show {c.label}" />
              <div class="min-w-0 flex-1"><Field ctx={ctxOf('header')} path={[c.key]} value={header[c.key]} label={contactLabel[c.key] ?? c.label} optional={c.key === 'phone'} /></div>
              <input class="w-28 min-w-0 shrink-0 g-input rounded-md px-1.5 py-0.5 text-xs" bind:value={c.text}
                aria-label="{c.label} text in this layout only" title="Overrides the printed {c.label} in this layout only" placeholder="Layout override" />
              {@render arrows(c.label, i === 0, i === contacts.length - 1, () => (contacts = moveBy(contacts, i, -1)), () => (contacts = moveBy(contacts, i, 1)))}
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  {#each sectionNodes as n, i (n.id)}
    {@const sid = n.id as SectionId}
    {@const def = SECTION_DEFS[sid]}
    <div data-path={dataPathAttr(sid)}>
      {@render row(n, null, i, sectionNodes.length, true)}
      {#if open.has(n.id)}
        <div class="ml-6 space-y-1 g-rail py-1 pl-2" in:reveal|local out:collapse|local>
          <div data-path={dataPathAttr(sid, ['title'])}><Field ctx={ctxOf(sid)} path={['title']} value={(files[sid] as { title: string }).title} label="Section title" /></div>
          {#each kids(n) as c, ci (c.id)}
            {@const idx = itemsOf(sid).findIndex((x) => x.id === c.id)}
            {@const it = itemsOf(sid)[idx]}
            {#if it}
              <div data-path={dataPathAttr(sid, ['items', idx])}>
                {@render row(c, n.id, ci, kids(n).length, false)}
                {#if open.has(c.id)}
                  <div class="ml-6 space-y-2 g-subcard rounded-lg p-2" in:reveal|local out:collapse|local>
                    {#each def.fields as f (f.key)}
                      <div data-path={dataPathAttr(sid, ['items', idx, f.key])}>
                        <Field ctx={ctxOf(sid)} path={['items', idx, f.key]} value={it[f.key]} label={f.label} optional={f.optional} multiline={f.multiline} />
                      </div>
                    {/each}
                    {#if def.coursework}
                      <div data-path={dataPathAttr(sid, ['items', idx, 'coursework'])}>
                        <Chips ctx={ctxOf(sid)} path={['items', idx, 'coursework']} value={it.coursework} label="Coursework" />
                      </div>
                    {/if}
                    {#if def.bullets || def.coursework}
                      {@const bs = kids(c)}
                      <div role="group" aria-label="Bullets" class="space-y-0.5">
                        {#each bs as b, bi (b.id)}
                          {@const bidx = (it.bullets ?? []).findIndex((x) => x.id === b.id)}
                          {#if bidx >= 0}
                            <div data-row data-path={dataPathAttr(sid, ['items', idx, 'bullets', bidx])} role="presentation" class={rowCls(c.id, b.id)}
                              ondragover={(e) => dragOver(e, c.id, b.id)} ondrop={(e) => dropTreeRow(e, c.id, bi)}>
                              {@render handle(c.id, b.id, b.label)}
                              <input type="checkbox" class="accent-accent-600" checked={selected.has(b.id)} onchange={() => (selected = toggle(data, selected, b.id))} aria-label={b.label} />
                              <span aria-hidden="true">•</span>
                              <div class="min-w-0 flex-1" data-path={dataPathAttr(sid, ['items', idx, 'bullets', bidx, 'text'])}>
                                <Field ctx={ctxOf(sid)} path={['items', idx, 'bullets', bidx, 'text']} value={(it.bullets ?? [])[bidx].text} label="Bullet {bidx + 1}" hideLabel multiline />
                              </div>
                              {@render arrows(b.label, bi === 0, bi === bs.length - 1, () => (order = moveNodeUp(order, c.id, b.id)), () => (order = moveNodeDown(order, c.id, b.id)))}
                              <button type="button" class={iconBtn} aria-label="Delete bullet {bidx + 1}" onclick={() => report(store.deleteEntry(sid, ['items', idx, 'bullets'], bidx))}>✕</button>
                            </div>
                          {:else}
                            <div data-row role="presentation" class={rowCls(c.id, b.id)} ondragover={(e) => dragOver(e, c.id, b.id)} ondrop={(e) => dropTreeRow(e, c.id, bi)}>
                              {@render handle(c.id, b.id, b.label)}
                              <label class="flex min-w-0 flex-1 items-center gap-1.5">
                                <input type="checkbox" class="accent-accent-600" checked={selected.has(b.id)} onchange={() => (selected = toggle(data, selected, b.id))} />
                                <span class="truncate" title={b.label}>{b.label}</span>
                              </label>
                              {@render arrows(b.label, bi === 0, bi === bs.length - 1, () => (order = moveNodeUp(order, c.id, b.id)), () => (order = moveNodeDown(order, c.id, b.id)))}
                            </div>
                          {/if}
                        {/each}
                      </div>
                    {/if}
                    {#if def.bullets}<button type="button" class={btnCls} onclick={() => addBullet(sid, idx)}>+ Add bullet</button>{/if}
                    <div><button type="button" class={btnCls} onclick={() => removeItem(sid, idx, it)}>Delete {def.entry}</button></div>
                  </div>
                {/if}
              </div>
            {/if}
          {/each}
          <button type="button" class={btnCls} onclick={() => addItem(sid)}>+ Add {def.entry}</button>
        </div>
      {/if}
    </div>
  {/each}
  {#if error}<p class={errCls} role="alert">{error}</p>{/if}
</div>

{#snippet handle(group: string, id: string, label: string)}
  <span
    role="presentation" draggable="true" title="Drag to reorder"
    class="grid size-6 shrink-0 g-iconbtn cursor-grab place-items-center rounded active:cursor-grabbing"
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

{#snippet caret(label: string, id: string)}
  <button type="button" class="{iconBtn} w-4" onclick={() => flip(id)} aria-label="Expand {label}" aria-expanded={open.has(id)}>{open.has(id) ? '▴' : '▾'}</button>
{/snippet}

{#snippet row(n: TreeNode, parent: string | null, index: number, count: number, bold: boolean)}
  {@const group = groupOf(parent)}
  <div data-row role="presentation" class={rowCls(group, n.id)}
    ondragover={(e) => dragOver(e, group, n.id)} ondrop={(e) => dropTreeRow(e, parent, index)}>
    {@render handle(group, n.id, n.label)}
    {@render caret(n.label, n.id)}
    <label class="flex min-w-0 flex-1 items-center gap-1.5">
      <input type="checkbox" class="accent-accent-600" checked={selected.has(n.id)} onchange={() => (selected = toggle(data, selected, n.id))} />
      <span class="truncate {bold ? 'font-semibold' : ''}" title={n.label}>{n.label}</span>
    </label>
    {@render arrows(n.label, index === 0, index === count - 1, () => (order = moveNodeUp(order, parent, n.id)), () => (order = moveNodeDown(order, parent, n.id)))}
  </div>
{/snippet}
