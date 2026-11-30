import { describe, expect, it } from 'vitest';
import {
  MAX_SCALE, MIN_SCALE, STEPS, anchorShift, clampScale, fitScale, pageCoordAt, stepDown, stepUp, wheelScale,
} from '../src/lib/zoom';

describe('zoom steps', () => {
  it('spec steps, range 25-400', () => {
    expect([...STEPS]).toEqual([0.25, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2, 3, 4]);
    expect([MIN_SCALE, MAX_SCALE]).toEqual([0.25, 4]);
  });
  it('steps up and down through the list', () => {
    expect(stepUp(1)).toBe(1.1);
    expect(stepDown(1)).toBe(0.9);
    expect(stepUp(0.25)).toBe(0.5);
    expect(stepDown(2)).toBe(1.5);
  });
  it('stops at the ends', () => {
    expect(stepUp(4)).toBe(4);
    expect(stepDown(0.25)).toBe(0.25);
  });
  it('off-step value goes to the next step in that direction', () => {
    expect(stepUp(0.8)).toBe(0.9);
    expect(stepDown(0.8)).toBe(0.75);
    expect(stepUp(1.3)).toBe(1.5);
    expect(stepDown(1.3)).toBe(1.25);
    expect(stepUp(3.5)).toBe(4);
    expect(stepDown(0.3)).toBe(0.25);
    expect(stepDown(0.1)).toBe(0.25);
  });
});

describe('clampScale', () => {
  it('clamps and rejects NaN', () => {
    expect(clampScale(0.01)).toBe(0.25);
    expect(clampScale(9)).toBe(4);
    expect(clampScale(1.7)).toBe(1.7);
    expect(clampScale(NaN)).toBe(1);
  });
});

describe('fitScale', () => {
  it('limited by width or by height, with padding', () => {
    expect(fitScale(1064, 5000, 1000, 1000, 32)).toBeCloseTo(1, 6);
    expect(fitScale(5000, 564, 1000, 1000, 32)).toBeCloseTo(0.5, 6);
    expect(fitScale(832, 5000, 1000, 1000, 32)).toBeCloseTo(0.768, 6);
  });
  it('clamps to range; unmeasured gives 1', () => {
    expect(fitScale(100, 100, 1000, 1000)).toBe(0.25);
    expect(fitScale(99999, 99999, 100, 100)).toBe(4);
    expect(fitScale(0, 0, 794, 1123)).toBe(1);
    expect(fitScale(800, 800, 0, 0)).toBe(1);
  });
});

describe('wheelScale', () => {
  it('up zooms in, down zooms out, zero keeps', () => {
    expect(wheelScale(1, -5)).toBeGreaterThan(1);
    expect(wheelScale(1, 5)).toBeLessThan(1);
    expect(wheelScale(1, 0)).toBe(1);
  });
  it('is smooth for pinch deltas', () => {
    expect(wheelScale(1, -2)).toBeCloseTo(Math.exp(0.02), 6);
  });
  it('caps a big mouse-wheel notch and line mode', () => {
    expect(wheelScale(1, -100)).toBeCloseTo(Math.exp(0.3), 6);
    expect(wheelScale(1, -3, 1)).toBeCloseTo(Math.exp(0.3), 6);
  });
  it('clamps to range', () => {
    expect(wheelScale(4, -30)).toBe(4);
    expect(wheelScale(0.25, 30)).toBe(0.25);
  });
});

describe('cursor anchoring', () => {
  it('keeps the page point under the cursor', () => {
    // page edge at x=100 on screen, scale 1, cursor at 400 -> page coord 300
    const coord = pageCoordAt(400, 100, 1);
    expect(coord).toBe(300);
    // zoom to 2: edge (before scroll fix) stays at 100; the point is now at 700; scroll right by 300
    const shift = anchorShift(coord, 2, 100, 400);
    expect(shift).toBe(300);
    // after scrolling by `shift` the edge moves to -200 and the point lands under the cursor
    expect(100 - shift + coord * 2).toBe(400);
  });
  it('no change when scale is the same', () => {
    expect(anchorShift(pageCoordAt(250, 50, 1.5), 1.5, 50, 250)).toBeCloseTo(0, 9);
  });
  it('zooming out gives a negative shift', () => {
    expect(anchorShift(pageCoordAt(400, 100, 2), 1, 100, 400)).toBe(-150);
  });
});
