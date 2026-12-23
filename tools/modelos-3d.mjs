// Gera os modelos 3D dos objetos (assets/modelos/*.glb) a partir do Poly Haven (CC0).
//
//   npm install --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//   node tools/modelos-3d.mjs            (todos)
//   node tools/modelos-3d.mjs barril     (só alguns)
//
// Cada modelo sai centralizado, com a base em y = 0 e largura (x) igual a 1:
// no app basta multiplicar pela largura do objeto. São os mesmos modelos que
// deram origem aos desenhos do 2D, na mesma orientação.
import { Logger, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, normals, prune, quantize, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';
import { join as path } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = fileURLToPath(new URL('../assets/modelos/', import.meta.url));

/**
 * objeto do app → modelo do Poly Haven, máximo de triângulos e ajustes.
 * `alt` limita a altura (em larguras do objeto): os móveis do 2D são maiores que
 * os reais para dar leitura no mapa, e sem isso uma mesa passaria das paredes.
 */
const MODELS = {
  'caixote': { id: 'wooden_crate_01', tris: 2500 },
  'caixote-longo': { id: 'wooden_military_crate', tris: 3500 },
  'bau-ferro': { id: 'treasure_chest', tris: 5000, alt: 0.5 },
  'pedregulho': { id: 'boulder_01', tris: 3000, smooth: true },
  'pedra': { id: 'rock_moss_set_01', tris: 1500, node: /rock_moss_set_01_rock01/ },
  'tronco': { id: 'dead_tree_trunk', tris: 2500 },
  'mesa-redonda': { id: 'round_wooden_table_01', tris: 3000, alt: 0.5 },
  'mesa-piquenique': { id: 'wooden_picnic_table', tris: 3500, turn: true },
  'rochas-quebradas': { id: 'namaqualand_boulder_02', tris: 3500 },
  'rocha-grande': { id: 'namaqualand_boulder_04', tris: 3500 },
  'pedra-vermelha': { id: 'stone_01', tris: 2000 },
  'rocha-escura': { id: 'rock_07', tris: 2000 },
  'galho-seco': { id: 'dead_tree_trunk_02', tris: 3500 },
  'samambaia': { id: 'fern_02', tris: 3000, node: /fern_02_b/ },
  'fogueira': { id: 'stone_fire_pit', tris: 4000 },
  'estatua': { id: 'gothic_statue', tris: 7000 },
  'mesa-pequena': { id: 'wooden_table_02', tris: 500, alt: 0.55 },
  'banco': { id: 'painted_wooden_bench', tris: 1000, alt: 0.5 },
  'banquinho': { id: 'wooden_stool_01', tris: 2000, alt: 0.9 },
  'cadeira': { id: 'painted_wooden_chair_01', tris: 1000, alt: 1.6 },
  'comoda': { id: 'drawer_cabinet', tris: 4000, alt: 0.75 },
  'balde': { id: 'wooden_bucket_01', tris: 2500, alt: 1.2 },
  'cesto': { id: 'wicker_basket_01', tris: 4000 },
  'vaso': { id: 'ceramic_vase_01', tris: 1500, alt: 1.6 },
  // Desenhos do SpriteCook sem modelo próprio: o mais parecido do Poly Haven.
  'barril': { id: 'wine_barrel_01', tris: 3000, alt: 0.95 },
  'bau': { id: 'treasure_chest', tris: 5000, tint: [0.62, 0.72, 0.6], alt: 0.55 },
  'mesa': { id: 'wooden_table_02', tris: 500, tint: [0.62, 0.66, 0.6], alt: 0.26 },
};

const io = new NodeIO(fetch).registerExtensions(ALL_EXTENSIONS).setAllowNetwork(true);
const triangles = (doc) => doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())
  .reduce((n, p) => n + (p.getIndices() ?? p.getAttribute('POSITION')).getCount() / 3, 0);

/** Baixa o glTF 1k e junta os arquivos dele (buffers e texturas) na memória. */
async function download(id) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`)).json();
  const { url, include } = files.gltf['1k'].gltf;
  const json = await (await fetch(url)).json();
  const resources = {};
  await Promise.all(Object.entries(include).map(async ([name, f]) => {
    resources[name] = new Uint8Array(await (await fetch(f.url)).arrayBuffer());
  }));
  const doc = await io.readJSON({ json, resources });
  return doc.setLogger(new Logger(Logger.Verbosity.WARN));
}

async function build(asset, { id, tris, node, tint, smooth, turn, alt = Infinity }) {
  const doc = await download(id);
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (node) {
    for (const n of scene.listChildren()) if (!node.test(n.getName())) n.dispose();
    if (!scene.listChildren().length) throw new Error(`${id}: nenhuma peça combina com ${node}`);
  }
  // Normais facetadas impedem a redução: nesses modelos elas são refeitas no fim.
  if (smooth) for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) p.setAttribute('NORMAL', null).setAttribute('TANGENT', null);
  await doc.transform(prune({ keepAttributes: true }), dedup(), flatten(), join(), weld());
  // Reduz por etapas: a tolerância sobe só até chegar no limite de triângulos.
  for (const error of [0.001, 0.003, 0.01, 0.03, 0.08]) {
    const n = triangles(doc);
    if (n <= tris * 1.05) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: tris / n, error }));
  }
  if (smooth) await doc.transform(normals({ overwrite: true }));
  if (turn) {
    const r = doc.createNode('giro').setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    for (const n of scene.listChildren()) r.addChild(n);
    scene.addChild(r);
  }
  const { min, max } = getBounds(scene);
  const k = 1 / (max[0] - min[0]);
  const ky = Math.min(k, alt / (max[1] - min[1]));
  const base = doc.createNode(asset).setScale([k, ky, k])
    .setTranslation([-k * (min[0] + max[0]) / 2, -ky * min[1], -k * (min[2] + max[2]) / 2]);
  for (const n of scene.listChildren()) base.addChild(n);
  scene.addChild(base);
  if (tint) for (const m of doc.getRoot().listMaterials()) m.setBaseColorFactor([...tint, 1]);
  await doc.transform(
    prune(),
    quantize(),
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 80 }),
  );
  const file = path(OUT, `${asset}.glb`);
  await io.write(file, doc);
  const h = ky * (max[1] - min[1]), d = k * (max[2] - min[2]);
  console.log(`${asset.padEnd(18)} ${String(Math.round(triangles(doc))).padStart(6)} tri ${(statSync(file).size / 1024).toFixed(0).padStart(5)} kB  1 × ${d.toFixed(2)} × ${h.toFixed(2)} alt`);
}

mkdirSync(OUT, { recursive: true });
const only = process.argv.slice(2);
const jobs = Object.entries(MODELS).filter(([k]) => !only.length || only.includes(k));
while (jobs.length) await Promise.all(jobs.splice(0, 4).map(([k, m]) => build(k, m)));
