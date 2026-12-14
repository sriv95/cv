<script lang="ts">
  import type { CvData, Sections } from './lib/schema';
  import { applyOrder, type OrderState } from './lib/order';
  import { contactHref, courseworkId, courseworkText, visibleContacts, type Contact } from './lib/selection';
  import { inlineEdit, type CommitResult, type InlineEditParams } from './lib/inlineEdit';
  import type { DataFile } from './lib/dataset';
  import type { Mutation, Path } from './lib/store';
  import { converge, photoWidth, textBox, type TextMode } from './lib/photo';

  let { cv, order, selected, contacts, photo, edit, reveal }: {
    cv: CvData;
    order: OrderState;
    selected: ReadonlySet<string>;
    contacts: Contact[];
    /** Header photo; undefined = no photo, header renders exactly as without the feature. */
    photo?: { src: string; mode: TextMode };
    /** Commits an edit to the data store (`store.updateAt`). Unset = read-only preview, no edit markers. */
    edit?: (file: DataFile, path: Path, value: unknown) => Mutation;
    /** Called when a field's inline edit starts: App shows the matching Data-tab field. */
    reveal?: (file: DataFile, path: Path) => void;
  } = $props();

  let err = $state<{ msg: string; top: number; left: number } | null>(null);
  let errTimer: ReturnType<typeof setTimeout> | undefined;
  function showError(msg: string, node: HTMLElement) {
    const r = node.getBoundingClientRect();
    err = { msg, top: r.bottom + 4, left: Math.max(4, r.left) };
    clearTimeout(errTimer);
    errTimer = setTimeout(() => (err = null), 5000);
  }
  /** Action params for one editable field: `path` is the exact location inside `file`. `raw` = stored text when it differs from the printed one. */
  function f(file: DataFile, path: Path, display: string, raw: string = display, conv?: (t: string) => unknown): InlineEditParams {
    return {
      display, raw, enabled: !!edit,
      onError: showError,
      onBegin: () => reveal?.(file, path),
      commit: (t): CommitResult => {
        const r = edit!(file, path, conv ? conv(t) : t);
        return r.ok ? { ok: true } : { ok: false, message: r.error.message };
      },
    };
  }
  const idx = <K extends keyof Sections>(sid: K, id: string) => cv.sections[sid].items.findIndex((x) => x.id === id);
  /** Path of field `k` of item `id` in section `sid`. */
  const ip = (sid: keyof Sections, id: string, k: string): Path => ['items', idx(sid, id), k];
  /** Path of bullet text; the bullet's index is found in the stored list, not the rendered (filtered, ordered) one. */
  const bp = (sid: keyof Sections, id: string, bid: string): Path => {
    const item = cv.sections[sid].items.find((x) => x.id === id) as { bullets: { id: string }[] };
    return ['items', idx(sid, id), 'bullets', item.bullets.findIndex((b) => b.id === bid), 'text'];
  };
  const splitList = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean);
  const hdr = (k: 'address' | 'phone' | 'email' | 'github' | 'linkedin') => (cv.header[k] ?? '') as string;

  const rendered = $derived(applyOrder(cv, selected, order));
  const itemsOf = <K extends keyof Sections>(items: unknown, _k: K) => items as Sections[K]['items'];
  const list = $derived(visibleContacts(contacts));

  let box: HTMLDivElement | undefined = $state();
  let text: HTMLDivElement | undefined = $state();
  let ph = $state(0);
  let tb = $state({ width: 0, left: 0 });
  let lastW = 0;

  function sync() {
    if (!box || !text || !photo) return;
    const page = box.clientWidth;
    const mode = photo.mode;
    const el = text;
    const prev = el.style.width; // measuring overwrites it; Svelte will not rewrite an unchanged value, so restore
    const h = converge(page, mode, (w) => {
      el.style.width = `${w}px`;
      return el.offsetHeight;
    });
    el.style.width = prev;
    ph = h;
    tb = textBox(page, h, mode);
  }

  $effect(() => {
    if (!box || !photo) return;
    void [cv.header.name, list, photo.mode];
    sync();
  });
  $effect(() => {
    if (!box || !photo) return;
    const b = box;
    lastW = b.clientWidth;
    // Only a width change reruns: our own height change must not re-trigger (no RO loop).
    const ro = new ResizeObserver(() => {
      if (b.clientWidth !== lastW) {
        lastW = b.clientWidth;
        requestAnimationFrame(sync);
      }
    });
    ro.observe(b);
    const again = () => sync();
    window.addEventListener('beforeprint', again);
    document.fonts?.ready.then(again);
    return () => {
      ro.disconnect();
      window.removeEventListener('beforeprint', again);
    };
  });
</script>

<div class="resume font-serif text-[10.5pt] leading-[1.22] text-black">
  {#if err}<div role="alert" class="no-print fixed z-50 max-w-xs rounded bg-red-700 px-2 py-1 font-sans text-xs text-white shadow" style="top:{err.top}px;left:{err.left}px">Not saved: {err.msg}</div>{/if}
  {#if photo}
    <div bind:this={box} class="relative">
      <img src={photo.src} alt="" class="absolute left-0 top-0 object-cover" style="height:{ph}px;width:{photoWidth(ph)}px" />
      <div bind:this={text} style="margin-left:{tb.left}px;width:{tb.width}px">{@render head()}</div>
    </div>
  {:else}
    {@render head()}
  {/if}

  {#each rendered as sec (sec.id)}
    {@const sid = sec.id}
    <section class="mt-3">
      <h2 class="mb-1.5 text-[11pt] font-bold uppercase underline">{sec.title}</h2>
      {#if sid === 'education'}
        {#each itemsOf(sec.items, 'education') as it (it.id)}
          <div class="mb-1">
            <div class="flex justify-between font-bold"><span><span use:inlineEdit={f('education', ip('education', it.id, 'org'), it.org)}></span> | <span use:inlineEdit={f('education', ip('education', it.id, 'location'), it.location)}></span></span><i class="font-normal" use:inlineEdit={f('education', ip('education', it.id, 'dates'), it.dates)}></i></div>
            <div class="italic" use:inlineEdit={f('education', ip('education', it.id, 'degree'), it.degree)}></div>
            {#if courseworkText(it.coursework) && selected.has(courseworkId(it.id))}<div><b>Coursework</b>: <span use:inlineEdit={f('education', ip('education', it.id, 'coursework'), courseworkText(it.coursework) ?? '', courseworkText(it.coursework) ?? '', splitList)}></span></div>{/if}
            {@render list_('education', it.id, it.bullets)}
          </div>
        {/each}
      {:else if sid === 'skills'}
        {#each itemsOf(sec.items, 'skills') as it (it.id)}
          <div><b><span use:inlineEdit={f('skills', ip('skills', it.id, 'label'), it.label)}></span>:</b> <span use:inlineEdit={f('skills', ip('skills', it.id, 'text'), it.text)}></span></div>
        {/each}
      {:else if sid === 'experience'}
        {#each itemsOf(sec.items, 'experience') as it (it.id)}
          <div class="mb-1">
            <div class="flex justify-between"><b><span use:inlineEdit={f('experience', ip('experience', it.id, 'role'), it.role)}></span> | <span use:inlineEdit={f('experience', ip('experience', it.id, 'org'), it.org)}></span></b><span><span use:inlineEdit={f('experience', ip('experience', it.id, 'location'), it.location)}></span> | <i use:inlineEdit={f('experience', ip('experience', it.id, 'dates'), it.dates)}></i></span></div>
            {@render list_('experience', it.id, it.bullets)}
          </div>
        {/each}
      {:else}
        {#each itemsOf(sec.items, sid === 'projects' ? 'projects' : 'awards') as it (it.id)}
          {@const sub = 'stack' in it ? it.stack : 'description' in it ? it.description : undefined}
          {@const loc = 'location' in it ? it.location : undefined}
          {@const subKey = sid === 'projects' ? 'stack' : 'description'}
          <div class="mb-1">
            <div class="flex justify-between"><span><b use:inlineEdit={f(sid, ip(sid, it.id, 'name'), it.name)}></b>{#if sub}{' | '}<i use:inlineEdit={f(sid, ip(sid, it.id, subKey), sub)}></i>{/if}</span>{#if loc}<span><span use:inlineEdit={f(sid, ip(sid, it.id, 'location'), loc)}></span>{#if it.date}{' | '}<i use:inlineEdit={f(sid, ip(sid, it.id, 'date'), it.date)}></i>{/if}</span>{:else if it.date}<i use:inlineEdit={f(sid, ip(sid, it.id, 'date'), it.date)}></i>{/if}</div>
            {@render list_(sid, it.id, it.bullets)}
          </div>
        {/each}
      {/if}
    </section>
  {/each}
</div>

{#snippet list_(sid: keyof Sections, itemId: string, bs: { id: string; text: string }[])}
  {#if bs.length}
    <ul class="list-disc pl-5 marker:text-[9pt]">
      {#each bs as b (b.id)}<li class="pl-1" use:inlineEdit={f(sid, bp(sid, itemId, b.id), b.text)}></li>{/each}
    </ul>
  {/if}
{/snippet}

{#snippet head()}
  <h1 class="text-center text-[20pt] font-bold leading-tight" use:inlineEdit={f('header', ['name'], cv.header.name)}></h1>
  {#if list.length}
    <p class="mt-0.5 text-center">
      {#each list as c, i (c.key)}{#if i > 0}<span class="px-1">&bull;</span>{/if}{@const href = contactHref(c, cv.header)}{#if href}<span><a {href} class="underline"><span use:inlineEdit={f('header', [c.key], c.text, hdr(c.key))}></span></a></span>{:else}<span class={c.key === 'address' ? '' : 'underline'} use:inlineEdit={f('header', [c.key], c.text, hdr(c.key))}></span>{/if}{/each}
    </p>
  {/if}
{/snippet}

<style>
  /* Edit affordances are screen-only; print gets neither outline nor cursor. */
  @media screen {
    :global(.resume [data-ie]:hover) { outline: 1px dotted #6366f1; outline-offset: 1px; cursor: text; }
    :global(.resume [data-ie][contenteditable]) { outline: 1px solid #6366f1; outline-offset: 1px; background: #eef2ff; }
  }
  @media print {
    :global(.resume [data-ie]), :global(.resume [contenteditable]) { outline: none !important; background: none !important; cursor: auto !important; }
  }
</style>
