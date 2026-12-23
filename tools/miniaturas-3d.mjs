// Gera as miniaturas 3D dos tokens (assets/miniaturas/*.glb).
//
//   pip install bpy==5.2.* numpy pillow           (o Blender como módulo do Python 3.13)
//   python3 tools/miniaturas/pacotes.py <pasta>   (baixa os corpos, roupas e texturas; todos CC0)
//   npm install --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions sharp
//   node tools/miniaturas-3d.mjs <pasta>            (todas)
//   node tools/miniaturas-3d.mjs <pasta> mago orc   (só algumas)
//
// tools/miniaturas/receitas.py tem uma receita por miniatura: corpo, roupa, pose e
// objetos. Lá o corpo é vestido e posado, os dedos fecham no cabo da arma e sai uma malha
// só; aqui a malha é soldada e quantizada e a textura vira WebP. As fontes estão em
// assets/miniaturas/CREDITOS.md.
import { Logger, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, quantize, textureCompress, weld } from '@gltf-transform/functions';
import sharp from 'sharp';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const OUT = fileURLToPath(new URL('../assets/miniaturas/', import.meta.url));
const RECIPES = fileURLToPath(new URL('./miniaturas/receitas.py', import.meta.url));

const [packs, ...keys] = process.argv.slice(2);
if (!packs) throw new Error('uso: node tools/miniaturas-3d.mjs <pasta dos pacotes> [chaves...]');
const python = (...args) => promisify(execFile)(process.env.PYTHON ?? 'python3', args, { maxBuffer: 1 << 28, env: { ...process.env, MINIATURAS_PACOTES: resolve(packs) } });

const raw = mkdtempSync(join(tmpdir(), 'miniaturas-'));
try {
  // Um processo por miniatura, quatro por vez.
  const all = keys.length ? keys : [...readFileSync(RECIPES, 'utf8').matchAll(/^@receita\ndef (\w+)/gm)].map((m) => m[1].replaceAll('_', '-'));
  const jobs = [...all];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let key; (key = jobs.shift());) {
      const { stdout, stderr } = await python(RECIPES, raw, key);
      if (!existsSync(join(raw, `${key}.glb`))) throw new Error(`${key}: a miniatura não foi gerada\n${stdout}${stderr}`);
    }
  }));
  mkdirSync(OUT, { recursive: true });
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  for (const file of readdirSync(raw).filter((f) => f.endsWith('.glb'))) {
    const doc = (await io.read(join(raw, file))).setLogger(new Logger(Logger.Verbosity.WARN));
    await doc.transform(
      dedup(),
      quantize({ quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12, quantizeColor: 8 }),
      weld(), // depois de quantizar, para juntar os vértices que ficaram iguais
      textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [1024, 1024], quality: 82 }),
      prune(),
    );
    await io.write(join(OUT, file), doc);
    const triangles = doc.getRoot().listMeshes()[0].listPrimitives().reduce((n, p) => n + p.getIndices().getCount() / 3, 0);
    console.log(`${file}: ${triangles} triângulos, ${Math.round(statSync(join(OUT, file)).size / 1024)} KB`);
  }
} finally {
  rmSync(raw, { recursive: true, force: true });
}
