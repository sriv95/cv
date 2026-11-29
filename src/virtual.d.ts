declare module 'virtual:cv-data' {
  const data: import('./lib/schema').CvData;
  export default data;
  /** Raw build-time YAML text of each data file. */
  export const texts: Record<import('./lib/dataset').DataFile, string>;
  /** Data URL of header.photo (original bytes); undefined when no photo is set. */
  export const photoUrl: string | undefined;
}
