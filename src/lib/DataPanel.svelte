<script module lang="ts">
  // Stored editor states outlive the component instance that created them, so their update
  // listener must reach the live instance, not the one captured when the state was made.
  let onDocChanged: (() => void) | undefined;
</script>

<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { basicSetup } from 'codemirror';
  import { Compartment, EditorState as CmState } from '@codemirror/state';
  import { EditorView } from '@codemirror/view';
  import { yaml } from '@codemirror/lang-yaml';
  import { lintGutter, setDiagnostics } from '@codemirror/lint';
  import { oneDark } from '@codemirror/theme-one-dark';
  import { DATA_FILES, type DataFile } from './dataset';
  import { openWorkspace, type ParseError } from './parse';
  import { editAndSave, type SaveStatus } from './autosave';
  import type { Session } from './session';
  import type { CvData } from './schema';

  /**
   * YAML editor for the data files. Valid edits call `onData(next)` (App reconciles selection and
   * order) and `onSave(file, text)`; invalid ones are never saved, keep the last valid preview and
   * show the error plus an editor marker. Without `onSave` (offline) nothing is saved.
   */
  let { onData, session, onSave, status }: {
    onData: (next: CvData) => void;
    session: Session;
    onSave?: (file: DataFile, text: string) => void;
    status?: SaveStatus;
  } = $props();
  const original = session.original;

  let host: HTMLDivElement;
  let view: EditorView | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const theme = new Compartment();
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const themeExt = () => (dark.matches ? oneDark : []);

  let active = $state<DataFile>(session.active);
  let error = $state<ParseError | null>(session.error);
  const textOf = (f: DataFile) => session.states.get(f)?.doc.toString() ?? session.ws.texts[f];
  let dirty = $state(Object.fromEntries(DATA_FILES.map((f) => [f, textOf(f) !== original[f]])) as Record<DataFile, boolean>);

  const base = EditorView.theme({
    '&': { height: '100%', fontSize: '12px' },
    '.cm-scroller': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
    '&.cm-focused': { outline: '2px solid var(--color-indigo-500)' },
  });

  function makeState(f: DataFile, doc: string) {
    return CmState.create({
      doc,
      extensions: [
        basicSetup, yaml(), lintGutter(), base, theme.of(themeExt()),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) onDocChanged?.();
        }),
      ],
    });
  }

  function docChanged() {
    if (!view) return;
    dirty[active] = view.state.doc.toString() !== original[active];
    clearTimeout(timer);
    timer = setTimeout(flush, 250);
  }

  function mark() {
    if (!view) return;
    const e = error;
    const diags = [];
    if (e && e.file === active && e.line) {
      const doc = view.state.doc;
      const line = doc.line(Math.min(e.line, doc.lines));
      const from = Math.min(line.from + Math.max((e.col ?? 1) - 1, 0), line.to);
      diags.push({ from, to: Math.max(line.to, from), severity: 'error' as const, message: e.message });
    }
    view.dispatch(setDiagnostics(view.state, diags));
  }

  /** Apply the active editor's text now. */
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    if (!view) return;
    apply(active, view.state.doc.toString());
    mark();
  }

  function apply(f: DataFile, text: string) {
    const res = editAndSave(session.ws, f, text, (file, t) => onSave?.(file, t));
    if (res.ok) {
      session.ws = res.ws;
      session.error = error = null;
      onData(res.data);
    } else {
      session.error = error = res.error;
    }
  }

  function show(f: DataFile) {
    if (view) {
      flush();
      session.states.set(active, view.state);
    }
    active = session.active = f;
    view?.setState(session.states.get(f) ?? makeState(f, textOf(f)));
    view?.dispatch({ effects: theme.reconfigure(themeExt()) });
    mark();
  }

  function replace(f: DataFile, text: string) {
    if (f !== active || !view) return;
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
    flush();
  }

  function resetFile() {
    replace(active, original[active]);
  }

  function resetAll() {
    clearTimeout(timer);
    session.ws = openWorkspace(original).ws;
    session.states.clear();
    session.error = error = null;
    for (const f of DATA_FILES) {
      dirty[f] = false;
      onSave?.(f, original[f]);
    }
    onData(openWorkspace(original).data);
    view?.setState(makeState(active, original[active]));
    mark();
  }

  const onScheme = () => view?.dispatch({ effects: theme.reconfigure(themeExt()) });

  onMount(() => {
    onDocChanged = docChanged;
    view = new EditorView({ parent: host, state: session.states.get(active) ?? makeState(active, textOf(active)) });
    view.dispatch({ effects: theme.reconfigure(themeExt()) });
    mark();
    dark.addEventListener('change', onScheme);
  });

  onDestroy(() => {
    if (onDocChanged === docChanged) onDocChanged = undefined;
    dark.removeEventListener('change', onScheme);
    if (view) {
      if (timer) flush();
      session.states.set(active, view.state);
      view.destroy();
      view = undefined;
    }
  });

  const anyDirty = $derived(DATA_FILES.some((f) => dirty[f]));
  const btn =
    'rounded-md border border-zinc-300 bg-white px-2 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-accent-500 disabled:pointer-events-none disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800';
</script>

<div class="no-print space-y-2">
  <div role="tablist" aria-label="Data files" class="flex flex-wrap gap-1">
    {#each DATA_FILES as f (f)}
      <button
        role="tab" aria-selected={active === f} id="data-tab-{f}"
        class="rounded-md px-2 py-1 text-xs font-medium focus-visible:outline-2 focus-visible:outline-accent-500 {active === f ? 'bg-accent-600 text-white' : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700'}"
        onclick={() => show(f)}
      >{f}{dirty[f] ? '*' : ''}</button>
    {/each}
  </div>

  <div bind:this={host} class="h-[55vh] overflow-hidden rounded-lg border border-zinc-300 dark:border-zinc-700" aria-label="{active}.yaml editor"></div>

  <div class="min-h-5 text-xs" role="status">
    {#if error}
      <p class="rounded-md bg-red-50 px-2 py-1 text-red-700 dark:bg-red-500/10 dark:text-red-400">
        {onSave ? 'Not saved: ' : ''}{error.file}.yaml{error.line ? `:${error.line}` : ''}: {error.message}
      </p>
    {:else if !onSave}
      <p class="text-green-700 dark:text-green-400">Valid. Preview updated.</p>
    {:else if status?.state === 'failed'}
      <p class="rounded-md bg-red-50 px-2 py-1 text-red-700 dark:bg-red-500/10 dark:text-red-400">Not saved: {status.message}</p>
    {:else if status?.state === 'saving'}
      <p class="text-zinc-600 dark:text-zinc-400">Saving...</p>
    {:else}
      <p class="text-green-700 dark:text-green-400">Saved</p>
    {/if}
  </div>

  <div class="flex gap-2">
    <button type="button" class={btn} disabled={!dirty[active]} onclick={resetFile}>Reset file</button>
    <button type="button" class={btn} disabled={!anyDirty && !error} onclick={resetAll}>Reset all</button>
  </div>
</div>
