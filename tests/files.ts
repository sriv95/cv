import { resolve } from 'node:path';
import type { DataFile } from '../src/lib/dataset';
import { loadCvData } from '../src/lib/loader';

/** Per-file JSON values of a YAML fixture dir (the YAML-to-JSON step done at build time in the app). */
export const goodFiles = (dir = 'good') =>
  structuredClone(loadCvData(resolve(__dirname, 'fixtures', dir), resolve(__dirname, 'fixtures', 'none')).values) as Record<DataFile, unknown>;
