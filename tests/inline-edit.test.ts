import { describe, expect, it, vi } from 'vitest';
import { inlineEdit, type CommitResult, type EditHost } from '../src/lib/inlineEdit';

function host() {
  const ls = new Map<string, ((e: any) => void)[]>();
  const attrs = new Map<string, string>();
  const h: EditHost & { attrs: typeof attrs; fire: (t: string, e?: object) => void } = {
    textContent: '',
    attrs,
    addEventListener: (t, f) => void ls.set(t, [...(ls.get(t) ?? []), f]),
    removeEventListener: (t, f) => void ls.set(t, (ls.get(t) ?? []).filter((x) => x !== f)),
    setAttribute: (n, v) => void attrs.set(n, v),
    removeAttribute: (n) => void attrs.delete(n),
    focus: () => {},
    blur: () => h.fire('blur'),
    fire: (t, e = {}) => (ls.get(t) ?? []).forEach((f) => f({ preventDefault() {}, ...e })),
  };
  return h;
}
const setup = (commit: (t: string) => CommitResult = () => ({ ok: true }), extra = {}) => {
  const h = host();
  const onError = vi.fn();
  const c = vi.fn(commit);
  inlineEdit(h, { display: 'shown', raw: 'stored', commit: c, onError, ...extra });
  return { h, c, onError };
};

describe('inlineEdit', () => {
  it('renders display text with only the data-ie marker (no editing attribute at rest)', () => {
    const { h } = setup();
    expect(h.textContent).toBe('shown');
    expect([...h.attrs.keys()]).toEqual(['data-ie']);
  });
  it('click shows the raw value and makes it editable', () => {
    const { h } = setup();
    h.fire('click');
    expect(h.textContent).toBe('stored');
    expect(h.attrs.has('contenteditable')).toBe(true);
  });
  it('Enter commits the typed text and ends editing', () => {
    const { h, c } = setup();
    h.fire('click');
    h.textContent = '  new\n value ';
    h.fire('keydown', { key: 'Enter' });
    expect(c).toHaveBeenCalledExactlyOnceWith('new value'); // blur after Enter must not commit twice
    expect(h.attrs.has('contenteditable')).toBe(false);
  });
  it('blur commits', () => {
    const { h, c } = setup();
    h.fire('click');
    h.textContent = 'x';
    h.fire('blur');
    expect(c).toHaveBeenCalledWith('x');
  });
  it('Escape cancels and restores the display text', () => {
    const { h, c } = setup();
    h.fire('click');
    h.textContent = 'x';
    h.fire('keydown', { key: 'Escape' });
    expect(c).not.toHaveBeenCalled();
    expect(h.textContent).toBe('shown');
    expect(h.attrs.has('contenteditable')).toBe(false);
  });
  it('unchanged text does not commit', () => {
    const { h, c } = setup();
    h.fire('click');
    h.fire('blur');
    expect(c).not.toHaveBeenCalled();
  });
  it('a rejected commit reverts the text and reports the message', () => {
    const { h, onError } = setup(() => ({ ok: false, message: 'too short' }));
    h.fire('click');
    h.textContent = '';
    h.fire('keydown', { key: 'Enter' });
    expect(h.textContent).toBe('shown');
    expect(onError).toHaveBeenCalledWith('too short', h);
  });
  it('disabled: no marker, click does nothing; update toggles it', () => {
    const h = host();
    const a = inlineEdit(h, { display: 'd', enabled: false, commit: () => ({ ok: true }) });
    expect(h.attrs.size).toBe(0);
    h.fire('click');
    expect(h.attrs.has('contenteditable')).toBe(false);
    a.update({ display: 'e', commit: () => ({ ok: true }) });
    expect(h.attrs.has('data-ie')).toBe(true);
    expect(h.textContent).toBe('e');
  });
});
