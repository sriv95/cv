<script lang="ts">
  import type { Ctx, Path } from './ui';
  import { errCls, inputCls } from './ui';

  /**
   * One labeled input bound to a value in the store. The text typed is kept in a local draft, so
   * focus and cursor are never disturbed. Each keystroke is offered to the store: valid text is
   * saved, invalid text shows the schema message here and stays a draft (never saved). A change
   * that comes from elsewhere (preview edit, reset) replaces the draft.
   */
  let { ctx, path, value, label, optional = false, multiline = false, placeholder = '', hideLabel = false }: {
    ctx: Ctx;
    path: Path;
    value: unknown;
    label: string;
    optional?: boolean;
    multiline?: boolean;
    placeholder?: string;
    hideLabel?: boolean;
  } = $props();

  const show = (v: unknown) => (v === undefined || v === null ? '' : String(v));
  let draft = $state(show(value));
  let sent = show(value);
  let error = $state('');

  $effect(() => {
    const v = show(value);
    if (v !== sent) {
      sent = v;
      draft = v;
      error = '';
    }
  });

  function input(text: string) {
    draft = text;
    const r = optional && text === '' ? ctx.store.setAt(ctx.file, path, undefined) : ctx.store.setAt(ctx.file, path, text);
    if (r.ok) {
      sent = text;
      error = '';
    } else error = r.error.detail ?? r.error.message;
  }
  const uid = `f-${Math.random().toString(36).slice(2)}`;
</script>

<div class="block">
  <label for={uid} class={hideLabel ? 'sr-only' : 'mb-0.5 block text-xs font-medium text-zinc-600 dark:text-zinc-400'}>{label}</label>
  {#if multiline}
    <textarea
      id={uid} rows="2" class={inputCls} {placeholder} value={draft} aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? `${uid}-e` : undefined} oninput={(e) => input(e.currentTarget.value)}
    ></textarea>
  {:else}
    <input
      id={uid} type="text" class={inputCls} {placeholder} value={draft} aria-invalid={error ? 'true' : undefined}
      aria-describedby={error ? `${uid}-e` : undefined} oninput={(e) => input(e.currentTarget.value)}
    />
  {/if}
  {#if error}<p id="{uid}-e" class={errCls} role="alert">{error}</p>{/if}
</div>
