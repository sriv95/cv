<script lang="ts">
  import Field from './Field.svelte';
  import type { Ctx } from './ui';

  /** Header fields. `photo` is the file name; the upload control here is the same handler as the Layout tab. */
  let { ctx, value, onPhotoUpload }: { ctx: Ctx; value: Record<string, unknown>; onPhotoUpload?: (e: Event) => void } = $props();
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
  {#if onPhotoUpload}
    <label class="block text-xs">Upload photo
      <input type="file" accept="image/*" class="mt-0.5 block w-full text-xs" onchange={onPhotoUpload} />
    </label>
  {/if}
</div>
