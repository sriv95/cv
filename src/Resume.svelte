<script lang="ts">
  import type { CvData, Sections } from './lib/schema';
  import { applyOrder, type OrderState } from './lib/order';
  import { contactHref, courseworkId, courseworkText, visibleContacts, type Contact } from './lib/selection';
  import { converge, photoWidth, textBox, type TextMode } from './lib/photo';

  let { cv, order, selected, contacts, photo }: {
    cv: CvData;
    order: OrderState;
    selected: ReadonlySet<string>;
    contacts: Contact[];
    /** Header photo; undefined = no photo, header renders exactly as without the feature. */
    photo?: { src: string; mode: TextMode };
  } = $props();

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

<div class="font-serif text-[10.5pt] leading-[1.22] text-black">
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
            <div class="flex justify-between font-bold"><span>{it.org} | {it.location}</span><i class="font-normal">{it.dates}</i></div>
            <div class="italic">{it.degree}</div>
            {#if courseworkText(it.coursework) && selected.has(courseworkId(it.id))}<div><b>Coursework</b>: {courseworkText(it.coursework)}</div>{/if}
            {@render list_(it.bullets)}
          </div>
        {/each}
      {:else if sid === 'skills'}
        {#each itemsOf(sec.items, 'skills') as it (it.id)}
          <div><b>{it.label}:</b> {it.text}</div>
        {/each}
      {:else if sid === 'experience'}
        {#each itemsOf(sec.items, 'experience') as it (it.id)}
          <div class="mb-1">
            <div class="flex justify-between"><b>{it.role} | {it.org}</b><span>{it.location} | <i>{it.dates}</i></span></div>
            {@render list_(it.bullets)}
          </div>
        {/each}
      {:else if sid === 'projects'}
        {#each itemsOf(sec.items, 'projects') as it (it.id)}
          <div class="mb-1">
            <div class="flex justify-between"><span><b>{it.name}</b>{#if it.stack} | <i>{it.stack}</i>{/if}</span><i>{it.date}</i></div>
            {@render list_(it.bullets)}
          </div>
        {/each}
      {:else}
        {#each itemsOf(sec.items, 'awards') as it (it.id)}
          <div class="flex justify-between"><span>{it.text}</span>{#if it.date}<i>{it.date}</i>{/if}</div>
        {/each}
      {/if}
    </section>
  {/each}
</div>

{#snippet list_(bs: { id: string; text: string }[])}
  {#if bs.length}
    <ul class="list-disc pl-5 marker:text-[9pt]">
      {#each bs as b (b.id)}<li class="pl-1">{b.text}</li>{/each}
    </ul>
  {/if}
{/snippet}

{#snippet head()}
  <h1 class="text-center text-[20pt] font-bold leading-tight">{cv.header.name}</h1>
  {#if list.length}
    <p class="mt-0.5 text-center">
      {#each list as c, i (c.key)}{#if i > 0}<span class="px-1">&bull;</span>{/if}{@const href = contactHref(c, cv.header)}{#if href}<span><a {href} class="underline">{c.text}</a></span>{:else}<span class={c.key === 'address' ? '' : 'underline'}>{c.text}</span>{/if}{/each}
    </p>
  {/if}
{/snippet}
