declare module 'virtual:cv-data' {
  const data: import('./lib/schema').CvData;
  export default data;
  /** Build-time value of each data file (converted from YAML to JSON at build). */
  export const files: Record<import('./lib/dataset').DataFile, unknown>;
  /** Data URL of header.photo (original bytes); undefined when no photo is set. */
  export const photoUrl: string | undefined;
  /** Every image in the data dir: filename -> asset URL (hashed in build). */
  export const images: Record<string, string>;
}
