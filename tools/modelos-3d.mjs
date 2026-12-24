// Gera os modelos 3D dos objetos (assets/modelos/*.glb) a partir do Poly Haven (CC0).
//
//   npm install --no-save @gltf-transform/core @gltf-transform/functions @gltf-transform/extensions meshoptimizer sharp
//   node tools/modelos-3d.mjs            (todos)
//   node tools/modelos-3d.mjs barril     (só alguns)
//
// Os que têm `raw` são montados por tools/objetos-blender.py: rode ele antes e diga a
// pasta de saída, como em `OBJETOS=/tmp/objetos node tools/modelos-3d.mjs cama poco`.
//
// Cada modelo sai centralizado, com a base em y = 0 e largura (x) igual a 1:
// no app basta multiplicar pela largura do objeto. São os mesmos modelos que
// deram origem aos desenhos do 2D, na mesma orientação.
//
// Árvore, arbusto e rochas são montados aqui: as árvores do Poly Haven têm
// milhões de triângulos, pesadas demais para um mapa com uma floresta. A copa é
// feita de tufos com o próprio desenho do 2D, então a cor e a forma batem.
import { Document, Logger, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join, normals, prune, quantize, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, readFileSync, statSync } from 'node:fs';
import { join as path } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPRITES = fileURLToPath(new URL('../assets/objetos/realista/', import.meta.url));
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
  // Feitos pelo projeto em tools/objetos-blender.py.
  'cama': { raw: true, tris: 5000 },
  'cama-casal': { raw: true, tris: 7000, alt: 0.6 },
  'estante': { raw: true, tris: 4000 },
  'balcao': { raw: true, tris: 3500 },
  'lareira': { raw: true, tris: 6000 },
  'poco': { raw: true, tris: 6000 },
  'barraca': { raw: true, tris: 8000 },
  // Montados aqui (ver tree, bush e rocks).
  'arvore': { make: tree },
  'arbusto': { make: bush },
  'rochas': { make: rocks },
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

/** Reduz por etapas: a tolerância sobe só até chegar no limite de triângulos. */
async function reduce(doc, tris) {
  for (const error of [0.001, 0.003, 0.01, 0.03, 0.08]) {
    const n = triangles(doc);
    if (n <= tris * 1.05) break;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: tris / n, error }));
  }
}

async function build(asset, { make, raw, ...options }) {
  const doc = make ? await make() : raw ? await fromBlender(asset, options) : await fromPolyHaven(options);
  await finish(asset, doc, options);
}

const sceneOf = (doc) => doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];

/** Modelo bruto gravado por tools/objetos-blender.py. */
async function fromBlender(asset, { tris }) {
  if (!process.env.OBJETOS) throw new Error(`${asset}: rode tools/objetos-blender.py e passe a pasta em OBJETOS`);
  const doc = (await io.read(path(process.env.OBJETOS, `${asset}.glb`))).setLogger(new Logger(Logger.Verbosity.WARN));
  await doc.transform(prune(), dedup(), flatten(), join(), weld());
  await reduce(doc, tris);
  return doc;
}

async function fromPolyHaven({ id, tris, node, smooth, turn }) {
  const doc = await download(id);
  const scene = sceneOf(doc);
  if (node) {
    for (const n of scene.listChildren()) if (!node.test(n.getName())) n.dispose();
    if (!scene.listChildren().length) throw new Error(`${id}: nenhuma peça combina com ${node}`);
  }
  // Normais facetadas impedem a redução: nesses modelos elas são refeitas no fim.
  if (smooth) for (const p of doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives())) p.setAttribute('NORMAL', null).setAttribute('TANGENT', null);
  await doc.transform(prune({ keepAttributes: true }), dedup(), flatten(), join(), weld());
  await reduce(doc, tris);
  if (smooth) await doc.transform(normals({ overwrite: true }));
  if (turn) {
    const r = doc.createNode('giro').setRotation([0, Math.SQRT1_2, 0, Math.SQRT1_2]);
    for (const n of scene.listChildren()) r.addChild(n);
    scene.addChild(r);
  }
  return doc;
}

/** Tronco e galhos de uma árvore do Poly Haven, em pé na origem e com `height` de altura. */
async function trunk(doc, scene, { height, girth }) {
  const src = await download('tree_small_02');
  for (const m of src.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (!/trunk/.test(p.getMaterial()?.getName() ?? '')) p.dispose();
  await src.transform(prune({ keepAttributes: true }), flatten(), weld());
  await reduce(src, 400);
  await src.transform(prune());
  const prim = src.getRoot().listMeshes()[0].listPrimitives()[0];
  const pos = prim.getAttribute('POSITION'), v = [];
  let bx = 0, bz = 0, n = 0, top = 0;
  for (let i = 0; i < pos.getCount(); i++) {
    pos.getElement(i, v);
    top = Math.max(top, v[1]);
    if (v[1] < 0.2) { bx += v[0]; bz += v[2]; n++; }
  }
  const { mesh, material } = copyPrimitive(doc, prim, 'tronco');
  material.setDoubleSided(false);
  const ky = height / top, k = ky * girth;
  // Galhos compridos são recolhidos para não furar a copa.
  const out = mesh.listPrimitives()[0].getAttribute('POSITION'), reach = 0.3 / k;
  for (let i = 0; i < out.getCount(); i++) {
    out.getElement(i, v);
    const x = v[0] - bx / n, z = v[2] - bz / n, d = Math.hypot(x, z), f = d > reach * 0.5 ? (reach * (1 - 0.5 * Math.exp(1 - d / (reach * 0.5)))) / d : 1;
    out.setElement(i, [bx / n + x * f, v[1], bz / n + z * f]);
  }
  scene.addChild(doc.createNode('tronco').setMesh(mesh).setScale([k, ky, k]).setTranslation([(-bx / n) * k, 0, (-bz / n) * k]));
}

/** Copia uma malha (posição, normal, UV e texturas) para outro documento. */
function copyPrimitive(doc, prim, name, material) {
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const copy = (a) => doc.createAccessor().setType(a.getType()).setArray(a.getArray().slice()).setNormalized(a.getNormalized()).setBuffer(buffer);
  if (!material) {
    const from = prim.getMaterial();
    const tex = (t) => t && doc.createTexture(t.getName()).setImage(t.getImage()).setMimeType(t.getMimeType());
    const arm = tex(from.getMetallicRoughnessTexture());
    material = doc.createMaterial(name).setBaseColorTexture(tex(from.getBaseColorTexture())).setNormalTexture(tex(from.getNormalTexture()))
      .setMetallicRoughnessTexture(arm).setRoughnessFactor(from.getRoughnessFactor()).setMetallicFactor(arm ? from.getMetallicFactor() : 0);
  }
  const out = doc.createPrimitive().setMaterial(material).setIndices(copy(prim.getIndices()));
  for (const s of ['POSITION', 'NORMAL', 'TEXCOORD_0']) if (prim.getAttribute(s)) out.setAttribute(s, copy(prim.getAttribute(s)));
  return { mesh: doc.createMesh(name).addPrimitive(out), material };
}

/** Sorteio com semente: o arquivo sai igual toda vez. */
function random(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Folhagem: tufos planos com o desenho `sprite`, virados para fora de um elipsoide.
 * A luz usa a direção do elipsoide (e não a de cada tufo), o que dá volume à copa,
 * e a cor escurece para baixo e para dentro.
 */
async function foliage(doc, scene, { sprite, count, center, radius, size, floor = -1, seed }) {
  const rnd = random(seed);
  const image = await sharp(readFileSync(path(SPRITES, `${sprite}.webp`))).resize(256, 256, { fit: 'fill' }).modulate({ brightness: 1.35, saturation: 1.3 }).webp({ quality: 85 }).toBuffer();
  const material = doc.createMaterial('folhas').setAlphaMode('MASK').setAlphaCutoff(0.4).setRoughnessFactor(0.9).setMetallicFactor(0)
    .setBaseColorTexture(doc.createTexture('folhas').setImage(image).setMimeType('image/webp'));
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  for (let i = 0; i < count; i++) {
    // Espiral de Fibonacci: cobre a copa por igual, sem buracos.
    const y = 1 - ((i + 0.5) / count) * (1 - floor);
    const ring = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.39996 + rnd() * 0.5;
    const out = [Math.cos(a) * ring, y, Math.sin(a) * ring];
    const depth = 1 - 0.38 * rnd() ** 2;
    const half = (size * (0.8 + 0.4 * rnd())) / 2;
    const c = out.map((o, k) => center[k] + o * (radius[k] - half * 0.45) * depth);
    const facing = unit(out.map((o, k) => o + (rnd() - 0.5) * 0.45 + (k === 1 ? 0.28 : 0)));
    const side = unit(cross(facing, Math.abs(facing[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(side, facing);
    const roll = rnd() * Math.PI * 2, cr = Math.cos(roll), sr = Math.sin(roll);
    const u = side.map((s, k) => s * cr + up[k] * sr), v = side.map((s, k) => -s * sr + up[k] * cr);
    const first = pos.length / 3;
    for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const p = c.map((x, k) => x + (u[k] * s + v[k] * t) * half);
      const rel = p.map((x, k) => (x - center[k]) / radius[k]);
      const light = Math.min(1, 0.5 + 0.34 * (rel[1] + 1) * 0.5 + 0.25 * Math.min(1, Math.hypot(...rel)) ** 3);
      pos.push(...p); nor.push(...unit([rel[0], rel[1] + 0.25, rel[2]])); uv.push((s + 1) / 2, (1 - t) / 2);
      col.push(light, light, light * 0.96);
    }
    // Os dois lados com a mesma normal: por trás, o tufo não fica preto.
    idx.push(first, first + 1, first + 2, first, first + 2, first + 3, first, first + 2, first + 1, first, first + 3, first + 2);
  }
  const buffer = doc.getRoot().listBuffers()[0] ?? doc.createBuffer();
  const acc = (type, array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
  const prim = doc.createPrimitive().setMaterial(material).setIndices(acc('SCALAR', new Uint16Array(idx)))
    .setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor)))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(uv))).setAttribute('COLOR_0', acc('VEC3', new Float32Array(col)));
  scene.addChild(doc.createNode('folhas').setMesh(doc.createMesh('folhas').addPrimitive(prim)));
}

async function tree() {
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.WARN)), scene = doc.createScene();
  await trunk(doc, scene, { height: 0.8, girth: 1.9 });
  await foliage(doc, scene, { sprite: 'arvore', count: 150, center: [0, 0.66, 0], radius: [0.5, 0.32, 0.47], size: 0.42, seed: 7 });
  return doc;
}

async function bush() {
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.WARN)), scene = doc.createScene();
  await foliage(doc, scene, { sprite: 'arbusto', count: 90, center: [0, 0.2, 0], radius: [0.5, 0.36, 0.48], size: 0.5, floor: -0.35, seed: 3 });
  return doc;
}

/** Pedras do Poly Haven nas mesmas posições do desenho: [peça, x, z, largura, giro]. */
async function rocks() {
  const doc = new Document().setLogger(new Logger(Logger.Verbosity.WARN)), scene = doc.createScene();
  const src = await download('rock_moss_set_02');
  await src.transform(weld());
  await reduce(src, 7 * 450);
  const nodes = sceneOf(src).listChildren();
  const [stone] = src.getRoot().listMaterials();
  // O desenho é de pedra cinza e clara; o conjunto original é mais terroso.
  const diffuse = stone.getBaseColorTexture();
  diffuse.setImage(new Uint8Array(await sharp(diffuse.getImage()).modulate({ saturation: 0.3, brightness: 1.45 }).jpeg({ quality: 92 }).toBuffer())).setMimeType('image/jpeg');
  let material;
  [
    [0, 0.08, -0.27, 0.48, 0.4], [2, -0.02, 0.13, 0.58, 1.9], [6, -0.32, -0.17, 0.3, 1.2], [3, 0.36, -0.02, 0.32, 1.5],
    [1, 0.32, 0.25, 0.32, 2.6], [4, -0.23, 0.35, 0.26, 0.2], [5, -0.37, 0.13, 0.22, 3],
  ].forEach(([i, x, z, w, turn], n) => {
    const node = nodes[i], { min, max } = getBounds(node), t = node.getWorldTranslation();
    const made = copyPrimitive(doc, node.getMesh().listPrimitives()[0], `pedra-${n}`, material);
    material = made.material;
    // Largura e profundidade iguais: as pedras do desenho são arredondadas.
    const k = w / (max[0] - min[0]), kz = w / (max[2] - min[2]);
    const ky = (w * 0.68) / (max[1] - min[1]);
    // A peça é centrada, escalada e só depois girada no lugar dela.
    const inner = doc.createNode().setMesh(made.mesh).setScale([k, ky, kz])
      .setTranslation([k * (t[0] - (min[0] + max[0]) / 2), ky * (t[1] - min[1]) - w * 0.06, kz * (t[2] - (min[2] + max[2]) / 2)]);
    scene.addChild(doc.createNode(`pedra-${n}`).setTranslation([x, 0, z]).setRotation([0, Math.sin(turn / 2), 0, Math.cos(turn / 2)]).addChild(inner));
  });
  await doc.transform(flatten(), join());
  return doc;
}

/** Normaliza o tamanho, comprime e grava. */
async function finish(asset, doc, { tint, alt = Infinity }) {
  const scene = sceneOf(doc);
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
const jobs = Object.entries(MODELS).filter(([k, m]) => (only.length ? only.includes(k) : !m.raw || process.env.OBJETOS));
while (jobs.length) await Promise.all(jobs.splice(0, 4).map(([k, m]) => build(k, m)));
