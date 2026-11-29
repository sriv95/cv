<script lang="ts">
  import type { CvData, Sections } from './lib/schema';
  import { applyOrder, type OrderState } from './lib/order';
  import { visibleContacts, type Contact } from './lib/selection';

  let { cv, order, selected, contacts }: {
    cv: CvData;
    order: OrderState;
    selected: ReadonlySet<string>;
    contacts: Contact[];
  } = $props();

  const rendered = $derived(applyOrder(cv, selected, order));
  const itemsOf = <K extends keyof Sections>(items: unknown, _k: K) => items as Sections[K]['items'];
  const list = $derived(visibleContacts(contacts));
</script>

<div class="font-serif text-[10.5pt] leading-[1.22] text-black">
  <h1 class="text-center text-[20pt] font-bold leading-tight">{cv.header.name}</h1>
  {#if list.length}
    <p class="mt-0.5 text-center">
      {#each list as c, i (c.key)}{#if i > 0}<span class="px-1">&bull;</span>{/if}<span class={c.key === 'address' ? '' : 'underline'}>{c.text}</span>{/each}
    </p>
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
