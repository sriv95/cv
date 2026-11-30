import { readdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { loadCvData } from './src/lib/loader';

const VIRTUAL = 'virtual:cv-data';
const IMG = /^\.(jpe?g|png|webp)$/i;
const RESOLVED = '\0' + VIRTUAL;

/** Exposes validated data/*.yaml (or data.example/) as `virtual:cv-data`, converted to JSON values at build time. Throws on bad data. */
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
      // Every image in the data dir as an asset URL, so a photo: edited at runtime resolves without a rebuild.
      const imgs = readdirSync(r.dir).filter((n) => IMG.test(extname(n))).sort();
      const imports = imgs.map((n, i) => `import i${i} from ${JSON.stringify(join(r.dir, n) + '?url')};`).join('\n');
      const images = `{${imgs.map((n, i) => `${JSON.stringify(n)}: i${i}`).join(', ')}}`;
      return `${imports}\nexport const images = ${images};\nexport default ${JSON.stringify(r.data)};\nexport const files = ${JSON.stringify(r.values)};\nexport const photoUrl = ${JSON.stringify(r.photoUrl)};`;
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
