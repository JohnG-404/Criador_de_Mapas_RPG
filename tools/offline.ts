import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

/** Pesados e opcionais: só vão para o navegador quando usados ou pedidos. */
const EXTRA = /\.(glb|mp3)$/;
/** O navegador que tem service worker usa as fontes .woff2, então as .woff não precisam ser guardadas. */
const SKIP = /(^sw\.js|^index\.html|\.woff|\.map)$/;

/** Gera dist/sw.js (uso sem internet) com a lista de tudo que o build produziu. */
export function offline(): Plugin {
  let root = '';
  let outDir = '';
  return {
    name: 'atlas-offline',
    apply: 'build',
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const entries = (await readdir(outDir, { recursive: true, withFileTypes: true })).filter((e) => e.isFile());
      const files = await Promise.all(entries.map(async (e) => {
        const full = join(e.parentPath, e.name);
        return { path: relative(outDir, full).split(sep).join('/'), size: (await stat(full)).size };
      }));
      const wanted = files.filter((f) => !SKIP.test(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
      const build = {
        core: wanted.filter((f) => !EXTRA.test(f.path)),
        extras: wanted.filter((f) => EXTRA.test(f.path)),
        html: await readFile(join(outDir, 'index.html'), 'utf8'),
      };
      const source = await readFile(join(root, 'src/offline/sw.js'), 'utf8');
      // Função na troca: o HTML pode ter "$&" e parecidos, que o replace interpretaria.
      await writeFile(join(outDir, 'sw.js'), source.replace('= __ATLAS_BUILD__;', () => `= ${JSON.stringify(build)};`));
    },
  };
}
