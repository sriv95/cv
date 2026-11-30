import type { VersionInfo } from './api';
import type { DataFile } from './dataset';
import type { Layout } from './layout';
import type { CvData } from './schema';

/** Everything App needs to start on one version. `versionId` null = offline (no server). */
export interface Init {
  versionId: number | null;
  versions: VersionInfo[];
  files: Record<DataFile, unknown>;
  data: CvData;
  layout: Partial<Layout>;
  photoUrl: string | undefined;
}

/** Version-picker actions, wired to the server by Root. */
export interface Actions {
  switchTo: (id: number) => Promise<void>;
  create: (name: string) => Promise<void>;
  rename: (name: string) => Promise<void>;
  remove: () => Promise<void>;
}
