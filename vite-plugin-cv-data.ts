import { resolve } from 'node:path';
import type { Plugin } from 'vite';
import { loadCvData } from './src/lib/loader';

const VIRTUAL = 'virtual:cv-data';
const RESOLVED = '\0' + VIRTUAL;

/** Exposes validated data/*.yaml (or data.example/) as `virtual:cv-data`. Throws on bad data. */
export function cvData(root = process.cwd()): Plugin {
  // CV_DATA_DIR: verify scripts build from a scratch copy instead of data/
  const dataDir = process.env.CV_DATA_DIR ? resolve(process.env.CV_DATA_DIR) : resolve(root, 'data');
  const exampleDir = resolve(root, 'data.example');
  let warned = false;
  return {
    name: 'cv-data',
    resolveId: (s) => (s === VIRTUAL ? RESOLVED : undefined),
    load(this, id) {
      if (id !== RESOLVED) return;
      const r = loadCvData(dataDir, exampleDir);
      if (r.usedExample && !warned) {
        warned = true;
        console.warn('[cv-data] data/ not found, using data.example/ (placeholder content)');
      }
      r.files.forEach((f) => this.addWatchFile(f));
      return `export default ${JSON.stringify(r.data)};\nexport const texts = ${JSON.stringify(r.texts)};\nexport const photoUrl = ${JSON.stringify(r.photoUrl)};`;
    },
    configureServer(server) {
      server.watcher.add([dataDir, exampleDir]);
      const reload = (f: string) => {
        if (!f.startsWith(dataDir) && !f.startsWith(exampleDir)) return;
        const m = server.moduleGraph.getModuleById(RESOLVED);
        if (m) server.moduleGraph.invalidateModule(m);
        server.ws.send({ type: 'full-reload' });
      };
      server.watcher.on('change', reload).on('add', reload).on('unlink', reload);
    },
  };
}
