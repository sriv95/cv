// Shared UI motion (Motion mini = WAAPI). Screen chrome only: never used inside the A4 page content or in print.
import { animate } from 'motion/mini';

/** True when the user asked for less motion: every helper then skips or finishes instantly. */
export const calm = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const SPRING = { type: 'spring', visualDuration: 0.3, bounce: 0.18 } as const;
const SOFT = { type: 'spring', visualDuration: 0.35, bounce: 0 } as const;

/** Spring scale on hover/press for glass buttons and pills. Attach once on a container (events are delegated). */
const PRESS = '.g-btn, .g-primary, .g-iconbtn, .g-tab, .zoom-btn';
export function pressable(root: HTMLElement) {
  const to = (el: Element, s: number) => {
    if (calm()) return;
    animate(el, { transform: s === 1 ? 'scale(1)' : `scale(${s})` }, SPRING);
  };
  const target = (e: Event) => (e.target instanceof Element ? e.target.closest<HTMLElement>(PRESS) : null);
  const hover = (e: PointerEvent, s: number) => {
    const el = target(e);
    if (el && !(el as HTMLButtonElement).disabled && !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) to(el, s);
  };
  const down = (e: PointerEvent) => { const el = target(e); if (el && !(el as HTMLButtonElement).disabled) to(el, 0.94); };
  const up = (e: PointerEvent) => { const el = target(e); if (el) to(el, 1.03); };
  const over = (e: PointerEvent) => hover(e, 1.03);
  const out = (e: PointerEvent) => hover(e, 1);
  root.addEventListener('pointerover', over);
  root.addEventListener('pointerout', out);
  root.addEventListener('pointerdown', down);
  root.addEventListener('pointerup', up);
  return () => {
    root.removeEventListener('pointerover', over);
    root.removeEventListener('pointerout', out);
    root.removeEventListener('pointerdown', down);
    root.removeEventListener('pointerup', up);
  };
}

const revealing = new WeakMap<Element, ReturnType<typeof animate>>();
/**
 * Svelte transition (use with `|local`): spring-free height + fade for tree expand/collapse and card open/close.
 * motion commits the last keyframe (a fixed px height) as an inline style when the animation ends, so an open node would stay
 * locked at that height while its content grows or shrinks. We clear the committed height/opacity at the end of every
 * animation; an interrupted one is stopped first and the new one starts from the height the node is showing.
 */
export function reveal(node: HTMLElement, { out = false }: { out?: boolean } = {}) {
  if (calm()) return { duration: 0 };
  const interrupted = revealing.has(node);
  const shown = node.getBoundingClientRect().height;
  const alpha = interrupted ? parseFloat(getComputedStyle(node).opacity) : out ? 1 : 0;
  revealing.get(node)?.stop();
  node.style.height = ''; // natural height, not the px a stopped animation committed
  const prev = node.style.overflow;
  node.style.overflow = 'hidden';
  const full = node.getBoundingClientRect().height;
  const from = interrupted ? shown : out ? full : 0;
  const to = out ? 0 : full;
  const a = animate(node, { height: [`${from}px`, `${to}px`], opacity: [alpha, out ? 0 : 1] }, { duration: 0.2, ease: 'easeOut' });
  revealing.set(node, a);
  const done = () => {
    if (revealing.get(node) !== a) return; // a newer reveal owns the node now
    revealing.delete(node);
    node.style.overflow = prev;
    node.style.height = '';
    node.style.opacity = '';
  };
  a.finished.then(done, done);
  return { duration: 200 };
}
export const collapse = (node: HTMLElement) => reveal(node, { out: true });

/** Slide the glass tab indicator from its previous box to the active tab's box. */
export function moveIndicator(ind: HTMLElement, active: HTMLElement, first: boolean) {
  const left = active.offsetLeft;
  const width = active.offsetWidth;
  const pl = parseFloat(ind.dataset.left ?? '');
  const pw = parseFloat(ind.dataset.width ?? '');
  ind.style.left = `${left}px`;
  ind.style.width = `${width}px`;
  ind.dataset.left = String(left);
  ind.dataset.width = String(width);
  if (first || calm() || Number.isNaN(pl)) return;
  animate(ind, { transform: [`translateX(${pl - left}px)`, 'translateX(0px)'], width: [`${pw}px`, `${width}px`] }, SOFT);
}

/** Pill pop-in. The pill is centred with translateX(-50%), so keep it in the keyframes. */
export function popIn(el: HTMLElement) {
  if (calm()) return;
  animate(el, { opacity: [0, 1], transform: ['translateX(-50%) translateY(12px) scale(0.92)', 'translateX(-50%) translateY(0px) scale(1)'] }, SPRING);
}

const scaleOf = (el: Element) => {
  const m = /matrix\(([^,]+),/.exec(getComputedStyle(el).transform);
  return m ? parseFloat(m[1]) : 1;
};
const running = new WeakMap<Element, ReturnType<typeof animate>>();
/**
 * Ease the page from its visible scale to `to`. The inline style already holds the exact final `scale(to)`,
 * so the animation is cosmetic: it ends on the exact value, and under reduced motion it never starts.
 */
export function zoomEase(page: HTMLElement, from: number, to: number) {
  const prev = running.get(page);
  const start = prev ? scaleOf(page) : from; // read before cancel: mid-flight scale of an interrupted ease
  prev?.cancel();
  running.delete(page);
  if (calm() || start === to) return;
  const a = animate(page, { transform: [`scale(${start})`, `scale(${to})`] }, SOFT);
  running.set(page, a);
  const done = () => { if (running.get(page) === a) running.delete(page); };
  a.finished.then(done, done);
}

/** Highlight a revealed field: yellow fade, instant under reduced motion. */
export function flash(el: HTMLElement) {
  el.classList.add('data-flash'); // marker only (verify:datatree reads it); the colour comes from the animation below
  setTimeout(() => el.classList.remove('data-flash'), 1000);
  if (calm()) return;
  animate(el, { backgroundColor: ['rgba(250, 204, 21, 0.6)', 'rgba(250, 204, 21, 0)'] }, { duration: 1, ease: 'easeOut' });
}

/** FLIP for reordered rows: call `before()` just before the reorder renders and `after()` once it has. */
export function rowFlip(root: () => HTMLElement | undefined, sel = '[data-row]') {
  let rects = new Map<Element, number>();
  const snap = () => {
    rects = new Map();
    root()?.querySelectorAll(sel).forEach((e) => rects.set(e, e.getBoundingClientRect().top));
  };
  return {
    before: snap,
    after() {
      if (!calm()) {
        root()?.querySelectorAll(sel).forEach((e) => {
          const old = rects.get(e);
          if (old === undefined) return;
          const d = old - e.getBoundingClientRect().top;
          if (Math.abs(d) > 1) animate(e, { transform: [`translateY(${d}px)`, 'translateY(0px)'] }, SOFT);
        });
      }
      snap();
    },
  };
}
