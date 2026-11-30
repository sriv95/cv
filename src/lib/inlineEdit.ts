/**
 * Click-to-edit for text in the preview. The element's text is owned by this action (the host
 * renders it empty), so Svelte never fights the browser over child nodes. Editing attributes exist
 * only while a field is being edited (contenteditable) plus a static `data-ie` marker for the
 * screen-only hover outline; nothing here is styled for print.
 *
 *   click        start (show `raw`, the stored value, which may differ from the printed `display`)
 *   Enter / blur commit through `commit`; on failure the text reverts and `onError` is called
 *   Escape       cancel, revert
 */
export type CommitResult = { ok: true } | { ok: false; message: string };
export interface InlineEditParams {
  /** Text shown when not editing. */
  display: string;
  /** Stored value shown while editing; defaults to `display`. */
  raw?: string;
  /** False = plain text, no handlers' effect (read-only render). */
  enabled?: boolean;
  commit: (text: string) => CommitResult;
  onError?: (message: string, node: HTMLElement) => void;
  /** Called when editing starts (click), after focus moved into the element. */
  onBegin?: () => void;
}

/** The subset of HTMLElement and Event used, so the logic runs without a DOM. */
export interface EditHost {
  textContent: string | null;
  addEventListener(type: string, fn: (e: any) => void): void;
  removeEventListener(type: string, fn: (e: any) => void): void;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  focus(): void;
  blur(): void;
}

/** One-line text from what the user typed (newlines and runs of blanks collapse). */
const clean = (s: string | null) => (s ?? '').replace(/\s+/g, ' ').trim();

export function inlineEdit(node: EditHost, initial: InlineEditParams) {
  let p = initial;
  let editing = false;
  const on = () => p.enabled !== false;
  const show = () => void (node.textContent = p.display);

  function sync() {
    if (on()) node.setAttribute('data-ie', '');
    else node.removeAttribute('data-ie');
    if (!editing) show();
  }

  function begin() {
    if (!on() || editing) return;
    editing = true;
    node.textContent = p.raw ?? p.display;
    node.setAttribute('contenteditable', 'plaintext-only');
    node.focus();
    p.onBegin?.();
  }

  function finish(save: boolean) {
    if (!editing) return;
    editing = false;
    const text = clean(node.textContent);
    node.removeAttribute('contenteditable');
    show();
    if (!save || text === (p.raw ?? p.display)) return;
    const r = p.commit(text);
    if (!r.ok) p.onError?.(r.message, node as unknown as HTMLElement);
  }

  const onClick = (e: { preventDefault(): void }) => {
    if (!on()) return;
    e.preventDefault(); // a contact link must not navigate while editing
    begin();
  };
  const onKey = (e: { key: string; preventDefault(): void; isComposing?: boolean }) => {
    if (!editing || e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      finish(true);
      node.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      finish(false);
      node.blur();
    }
  };
  const onBlur = () => finish(true);

  node.addEventListener('click', onClick);
  node.addEventListener('keydown', onKey);
  node.addEventListener('blur', onBlur);
  sync();

  return {
    update(next: InlineEditParams) {
      p = next;
      sync();
    },
    destroy() {
      node.removeEventListener('click', onClick);
      node.removeEventListener('keydown', onKey);
      node.removeEventListener('blur', onBlur);
    },
  };
}
