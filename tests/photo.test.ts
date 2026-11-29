import { describe, expect, it } from 'vitest';
import { converge, photoWidth, textBox } from '../src/lib/photo';

describe('photo width math', () => {
  it('is 3:4', () => expect(photoWidth(100)).toBe(75));
  it('page mode reserves both sides', () => {
    expect(textBox(600, 100, 'page', 10)).toEqual({ width: 430, left: 85 });
  });
  it('remaining mode reserves one side', () => {
    expect(textBox(600, 100, 'remaining', 10)).toEqual({ width: 515, left: 85 });
  });
  it('converges when wrapping adds a line', () => {
    // 2 lines (40px) when narrower than 500px, else 1 line (20px)
    const m = (w: number) => (w < 500 ? 40 : 20);
    const h = converge(520, 'page', m);
    expect(h).toBe(40);
  });
  it('terminates on a 2-cycle', () => {
    let n = 0;
    const h = converge(500, 'page', () => (n++ % 2 ? 20 : 40));
    expect(h).toBeGreaterThanOrEqual(20);
  });
});
