// Gera as miniaturas 3D dos tokens (assets/miniaturas/*.glb) a partir de
// personagens CC0 do OpenGameArt (a lista está em assets/miniaturas/CREDITOS.md).
//
//   npm install --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//   BLENDER=<blender 4.2> node tools/miniaturas-3d.mjs <pasta dos pacotes>            (todas)
//   BLENDER=<blender 4.2> node tools/miniaturas-3d.mjs <pasta dos pacotes> mago orc   (só algumas)
//
// Na pasta, cada pacote fica extraído numa subpasta com o nome da página dele no
// OpenGameArt; o conteúdo de um .zip vai dentro de uma pasta x/ nela, como em
// 3d-wolf/x/dog2.blend. O Blender (tools/miniaturas-3d.py) veste, posa e junta tudo numa
// malha só; aqui a malha é soldada e quantizada e a textura vira WebP.
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const OUT = fileURLToPath(new URL('../assets/miniaturas/', import.meta.url));
const RECIPES = fileURLToPath(new URL('./miniaturas-3d.py', import.meta.url));
const blender = (...args) => promisify(execFile)(process.env.BLENDER ?? 'blender', args, { maxBuffer: 1 << 28 });
const MAX_TRIANGLES = 5000;

const [packs, ...keys] = process.argv.slice(2);
if (!packs) throw new Error('uso: node tools/miniaturas-3d.mjs <pasta dos pacotes> [chaves...]');

const raw = mkdtempSync(join(tmpdir(), 'miniaturas-'));
try {
  // Um Blender por miniatura, quatro por vez.
  const all = keys.length ? keys : [...readFileSync(RECIPES, 'utf8').matchAll(/^@recipe\('([^']+)'/gm)].map((m) => m[1]);
  const jobs = [...all];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let key; (key = jobs.shift());) {
      const { stdout, stderr } = await blender('-b', '--factory-startup', '-P', RECIPES, '--', resolve(packs), raw, key);
      if (!existsSync(join(raw, `${key}.glb`))) throw new Error(`${key}: o Blender não gerou a miniatura\n${stdout}${stderr}`);
    }
  }));
  await MeshoptSimplifier.ready;
  mkdirSync(OUT, { recursive: true });
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (const file of readdirSync(raw).filter((f) => f.endsWith('.glb'))) {
    const doc = (await io.read(join(raw, file))).setLogger(new Logger(Logger.Verbosity.WARN));
    await doc.transform(dedup(), weld());
    const triangles = () => doc.getRoot().listMeshes()[0].listPrimitives().reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
    if (triangles() > MAX_TRIANGLES) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: MAX_TRIANGLES / triangles(), error: 0.004 }));
    await doc.transform(
      quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }),
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
      prune(),
    );
    await io.write(join(OUT, file), doc);
    console.log(`${file}: ${Math.round(triangles())} triângulos, ${Math.round(statSync(join(OUT, file)).size / 1024)} KB`);
  }
} finally {
  rmSync(raw, { recursive: true, force: true });
}
