/** Pure math for the preview-only zoom (no DOM). Scale 1 = 100%. */

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 4;
export const STEPS = [0.25, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4] as const;
/** Page-to-edge padding of the preview area (px) used by `fitScale`; matches the canvas `p-8`. */
export const FIT_PAD = 32;

export const clampScale = (s: number): number => (Number.isFinite(s) ? Math.min(MAX_SCALE, Math.max(MIN_SCALE, s)) : 1);

const EPS = 1e-6;

/** Next step above `s`; from an off-step value, the nearest step above it. Stays at the max. */
export function stepUp(s: number): number {
  return STEPS.find((x) => x > s + EPS) ?? MAX_SCALE;
}

/** Next step below `s`; from an off-step value, the nearest step below it. Stays at the min. */
export function stepDown(s: number): number {
  for (let i = STEPS.length - 1; i >= 0; i--) if (STEPS[i] < s - EPS) return STEPS[i];
  return MIN_SCALE;
}

/** Scale at which the whole page fits the container (all sizes in px), clamped to the range. Unmeasured sizes give 1. */
export function fitScale(cw: number, ch: number, pw: number, ph: number, pad = FIT_PAD): number {
  if (!(cw > 0 && ch > 0 && pw > 0 && ph > 0)) return 1;
  return clampScale(Math.min((cw - 2 * pad) / pw, (ch - 2 * pad) / ph));
}

/**
 * New scale from a ctrl+wheel (pinch) event. Wheel up (negative deltaY) zooms in.
 * Line/page delta modes are converted to px; the delta is capped so a mouse wheel notch is not a jump.
 */
export function wheelScale(s: number, deltaY: number, deltaMode = 0): number {
  const px = deltaY * (deltaMode === 1 ? 16 : deltaMode === 2 ? 400 : 1);
  const d = Math.max(-30, Math.min(30, px));
  return clampScale(s * Math.exp(-d * 0.01));
}

/** Page coordinate (unscaled px) under the cursor: `edge` = where the page edge is on screen along this axis. */
export const pageCoordAt = (cursor: number, edge: number, scale: number): number => (cursor - edge) / scale;

/**
 * Scroll change that keeps page coordinate `coord` under `cursor` after the scale changed,
 * where `edgeAfter` = on-screen page edge after the change but before scrolling. Add the result to scrollLeft/Top.
 */
export const anchorShift = (coord: number, scale: number, edgeAfter: number, cursor: number): number =>
  edgeAfter + coord * scale - cursor;
