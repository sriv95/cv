export type TextMode = 'page' | 'remaining';
/** Space between photo and text, px. */
export const PHOTO_GAP = 12;
/** Photo is a 3:4 portrait: width = height * 3/4. */
export const photoWidth = (h: number) => (h * 3) / 4;

/** Text block box for page width `page` and photo height `h`. */
export function textBox(page: number, h: number, mode: TextMode, gap = PHOTO_GAP) {
  const reserve = photoWidth(h) + gap;
  return mode === 'page'
    ? { width: Math.max(0, page - 2 * reserve), left: reserve }
    : { width: Math.max(0, page - reserve), left: reserve };
}

/**
 * Photo height equals the text height, but the text wraps by its width, which depends on the photo width.
 * Iterate height -> width -> height until stable; capped, so a 2-cycle cannot hang. Returns the largest
 * height seen in the cycle so the photo is never shorter than the text.
 */
export function converge(page: number, mode: TextMode, measure: (width: number) => number, max = 8) {
  let h = measure(page);
  let best = h;
  for (let i = 0; i < max; i++) {
    const next = measure(textBox(page, h, mode).width);
    if (Math.abs(next - h) < 0.5) return Math.max(h, next);
    best = Math.max(best, next);
    h = next;
  }
  return best;
}
