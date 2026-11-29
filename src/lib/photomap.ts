export type PhotoLookup = { ok: true; url: string | undefined } | { ok: false; error: string };

/**
 * Resolve `header.photo` to a URL. The build-time photo keeps its data URL (`initialUrl`);
 * any other name comes from `images` (every image in the data dir). Unknown name: error.
 */
export function lookupPhoto(
  name: string | undefined,
  images: Record<string, string>,
  initialName: string | undefined,
  initialUrl: string | undefined,
): PhotoLookup {
  if (!name) return { ok: true, url: undefined };
  if (name === initialName && initialUrl) return { ok: true, url: initialUrl };
  if (Object.hasOwn(images, name)) return { ok: true, url: images[name] };
  const known = Object.keys(images);
  return {
    ok: false,
    error: `photo: "${name}" is not in the data folder (${known.length ? known.join(', ') : 'no images found'}). Showing the previous photo.`,
  };
}
