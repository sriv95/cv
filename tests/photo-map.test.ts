import { describe, expect, it } from 'vitest';
import { lookupPhoto } from '../src/lib/photomap';

const images = { 'a.jpg': '/a.hash.jpg', 'b.png': '/b.hash.png' };
describe('lookupPhoto', () => {
  it('no name clears the photo', () => expect(lookupPhoto(undefined, images, 'a.jpg', 'data:x')).toEqual({ ok: true, url: undefined }));
  it('initial photo keeps its data URL', () => expect(lookupPhoto('a.jpg', images, 'a.jpg', 'data:x')).toEqual({ ok: true, url: 'data:x' }));
  it('other known image uses the map', () => expect(lookupPhoto('b.png', images, 'a.jpg', 'data:x')).toEqual({ ok: true, url: '/b.hash.png' }));
  it('unknown name is an error naming the file', () => {
    const r = lookupPhoto('nope.jpg', images, 'a.jpg', 'data:x');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('nope.jpg');
  });
  it('prototype names are unknown', () => expect(lookupPhoto('constructor', images, undefined, undefined).ok).toBe(false));
});
