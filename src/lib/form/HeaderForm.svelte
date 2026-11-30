<script lang="ts">
  import Field from './Field.svelte';
  import type { Ctx } from './ui';

  /** Header fields. The photo file itself is uploaded in the Layout tab; `photo` here is its file name. */
  let { ctx, value }: { ctx: Ctx; value: Record<string, unknown> } = $props();
  const fields = [
    ['name', 'Name', false],
    ['address', 'Address', false],
    ['phone', 'Phone', true],
    ['email', 'Email', false],
    ['github', 'GitHub URL', false],
    ['linkedin', 'LinkedIn URL', false],
    ['photo', 'Photo file name', true],
  ] as const;
</script>

<div class="space-y-2">
  {#each fields as [key, label, optional] (key)}
    <Field {ctx} path={[key]} value={value[key]} {label} {optional} />
  {/each}
</div>
