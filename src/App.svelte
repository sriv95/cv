<script lang="ts">
  import cv from 'virtual:cv-data';
</script>

<main class="p-4 font-serif">
  <h1 class="text-xl font-bold">{cv.header.name}</h1>
  <p>{cv.header.address} | {cv.header.email} | {cv.header.github} | {cv.header.linkedin}</p>
  {#each cv.defaultOrder as sid}
    {@const s = cv.sections[sid]}
    <h2 class="mt-3 font-bold uppercase">{s.title}</h2>
    <pre class="whitespace-pre-wrap text-sm">{JSON.stringify(s.items, null, 1)}</pre>
  {/each}
</main>
