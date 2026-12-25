import type { MapDocument } from '../core/doc/MapDocument';
import { isCustomAsset, objectAsset } from '../core/doc/objects';
import { DEFAULT_WALL_STYLE, IMAGE_WALL_STYLE, wallStyleOf } from '../core/doc/walls';
import { LIGHT_POINT } from '../core/doc/lighting';
import { tokenArtKey } from '../render/tokenArt';
import { tokenBodyKey } from './miniModels';
import { findShelter } from '../core/doc/shelter';
import { ELEV_ZERO, LEVEL_HEIGHT } from '../core/doc/elevation';
import { isRiver, pathLookup } from '../core/doc/paths';
import { sheetOf } from '../core/doc/layers';

/**
 * Descrição da cena 3D calculada a partir do documento, sem three.js.
 * Unidade: 1 = uma célula. Eixo x = colunas, z = linhas, y = altura.
 */

export const WALL_HEIGHTS = { baixa: 0.6, media: 1.2, alta: 2 } as const;
export type WallHeight = keyof typeof WALL_HEIGHTS;

export const WALL_THICKNESS = 0.26;
export const WATER_DEPTH = 0.28;
const WATER_TERRAIN = 3;

export interface Box {
  /** Centro no plano. */
  x: number;
  z: number;
  /** Comprimento (eixo local x), altura e espessura. */
  len: number;
  height: number;
  thick: number;
  /** Altura da base. */
  y0: number;
  /** Rotação em torno do eixo y (radianos, convenção do three.js). */
  rotY: number;
  kind: 'wall' | 'door' | 'jamb';
  style: string;
}

export interface Prop {
  id: string;
  asset: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rotY: number;
  /** Desenho espelhado (só nos objetos rentes ao chão, como as imagens próprias). */
  flip?: boolean;
  /** Altura do volume (0 = rente ao chão). */
  height: number;
  /** Altura onde o volume começa (copa da árvore fica no alto). */
  base: number;
  /** Altura do chão sob o objeto. */
  ground: number;
  /** Tronco (só árvores). */
  trunk?: { radius: number; height: number };
}

export interface Mini {
  id: string;
  name: string;
  color: string;
  x: number;
  z: number;
  size: number;
  ground: number;
  /** Retrato do token: chave do modelo (assets/tokens) ou id da imagem própria (doc.assets). */
  art?: string;
  /** Miniatura com corpo (assets/miniaturas), quando o modelo do token tem uma. */
  body?: string;
}

export interface SceneData {
  cols: number;
  rows: number;
  /** Tamanho do mundo em células (hex é um pouco diferente de cols × rows). */
  width: number;
  depth: number;
  boxes: Box[];
  props: Prop[];
  minis: Mini[];
  hasWater: boolean;
  /** Polígonos da superfície da água, por célula (x, z) e a altura dela. */
  water: Array<{ poly: Array<[number, number]>; y: number }>;
  /** Menor altura do chão (para o fundo do tabuleiro). */
  minHeight: number;
  /** Algum relevo pintado? Sem relevo e sem água o chão é um plano simples. */
  hasRelief: boolean;
}

/** Terreno à vista na célula: o da camada de cima que a cobre ou o básico. */
const floorAt = (doc: MapDocument, col: number, row: number) => doc.sheets.coverAt(col, row) || doc.terrain.get(col, row);

/** Uma camada de terreno criada pelo mestre cobre as estradas e os rios neste ponto? */
function covered(doc: MapDocument, x: number, y: number) {
  if (doc.sheets.plain) return false;
  const c = doc.grid.worldToCell({ x, y });
  return !!c && doc.sheets.coverAt(c.col, c.row) !== 0;
}

/**
 * Altura do chão (em células) num ponto do mundo (px): média da elevação
 * em volta, para as encostas saírem em rampa, menos o fundo da água. Os rios
 * também afundam, e uma estrada por cima da água passa no seco.
 * Com `dry`, a altura sem descontar a água.
 */
export function makeSurface(doc: MapDocument, dry = false) {
  const grid = doc.grid;
  const cell = grid.cellSize;
  const cols = grid.cols;
  const cache = new Map<number, number>();
  const levelAt = (px: number, py: number) => {
    const c = grid.worldToCell({ x: px, y: py });
    if (!c) {
      // Fora do mapa: usa a célula mais próxima da borda.
      const b = grid.worldBounds();
      const q = grid.worldToCell({ x: Math.max(b.x + 1, Math.min(b.x + b.width - 1, px)), y: Math.max(b.y + 1, Math.min(b.y + b.height - 1, py)) });
      return q ? [doc.elevation.get(q.col, q.row) - ELEV_ZERO, floorAt(doc, q.col, q.row) === WATER_TERRAIN ? 1 : 0] : [0, 0];
    }
    const idx = c.row * cols + c.col;
    let v = cache.get(idx);
    if (v === undefined) {
      v = (doc.elevation.get(c.col, c.row) - ELEV_ZERO) * 2 + (floorAt(doc, c.col, c.row) === WATER_TERRAIN ? 1 : 0);
      cache.set(idx, v);
    }
    return [Math.floor(v / 2), v & 1];
  };
  const r = cell * 0.5;
  const offsets = [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r], [r, r], [-r, r], [r, -r], [-r, -r]];
  const near = cell * 0.35;
  const wetOffsets = [[0, 0], [near, 0], [-near, 0], [0, near], [0, -near]];
  const pathAt = pathLookup(dry ? [] : doc.paths.all(), cell);
  const wetAt = (px: number, py: number) => {
    const path = covered(doc, px, py) ? 0 : pathAt(px, py);
    return path ? (path === WATER_TERRAIN ? 1 : 0) : levelAt(px, py)[1];
  };
  /** Altura em células no ponto (px, py) do mundo. */
  return (px: number, py: number) => {
    let sum = 0;
    for (const [ox, oy] of offsets) sum += levelAt(px + ox, py + oy)[0];
    const h = (sum / offsets.length) * LEVEL_HEIGHT;
    if (dry) return h;
    let wet = 0;
    for (const [ox, oy] of wetOffsets) wet += wetAt(px + ox, py + oy);
    return wet ? h - WATER_DEPTH * (wet / 5) ** 1.5 : h;
  };
}

/** Altura (em células) do volume de cada objeto do catálogo. Ausente = rente ao chão. */
export const PROP_HEIGHTS: Record<string, number> = {
  arbusto: 0.7, rochas: 0.6, barril: 0.65, bau: 0.45, mesa: 0.5, tocha: 1.1,
  caixote: 0.45, 'caixote-longo': 0.45, 'bau-ferro': 0.45, pedregulho: 0.85, pedra: 0.4,
  tronco: 0.25, 'mesa-redonda': 0.5, 'mesa-piquenique': 0.5, 'rochas-quebradas': 0.35,
  'rocha-grande': 0.95, 'pedra-vermelha': 0.25, 'rocha-escura': 0.45, 'galho-seco': 0.15,
  samambaia: 0.5, fogueira: 0.25, estatua: 1.4, 'mesa-pequena': 0.5, banco: 0.3,
  cama: 0.5, 'cama-casal': 0.6, estante: 1, balcao: 0.7, lareira: 0.9, poco: 0.8, barraca: 1.5,
  banquinho: 0.3, cadeira: 0.6, comoda: 0.6, balde: 0.3, cesto: 0.3, vaso: 0.45,
};

function segmentBox(ax: number, az: number, bx: number, bz: number, extra: number, base: Omit<Box, 'x' | 'z' | 'len' | 'rotY'>): Box | null {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return null;
  return { ...base, x: (ax + bx) / 2, z: (az + bz) / 2, len: len + extra, rotY: -Math.atan2(dz, dx) };
}

export function buildSceneData(doc: MapDocument, wallHeight: WallHeight = 'media'): SceneData {
  const cell = doc.grid.cellSize;
  const surface = makeSurface(doc);
  /** Base e altura extra para uma peça que vai de a até b (em células) acompanhar o chão. */
  const footing = (ax: number, az: number, bx: number, bz: number) => {
    const hs = [surface(ax * cell, az * cell), surface(bx * cell, bz * cell), surface(((ax + bx) / 2) * cell, ((az + bz) / 2) * cell)];
    const lo = Math.min(...hs), hi = Math.max(...hs);
    return { base: lo - 0.04, extra: hi - lo + 0.04 };
  };
  const H = WALL_HEIGHTS[wallHeight];
  const bounds = doc.grid.worldBounds();
  const boxes: Box[] = [];

  for (const s of doc.walls.all()) {
    const ax = s.a.x / cell, az = s.a.y / cell, bx = s.b.x / cell, bz = s.b.y / cell;
    const drawn = wallStyleOf(s);
    const style = drawn === IMAGE_WALL_STYLE ? DEFAULT_WALL_STYLE : drawn;
    if (s.kind === 'wall') {
      // Estende meia espessura em cada ponta para fechar os cantos.
      const f = footing(ax, az, bx, bz);
      const b = segmentBox(ax, az, bx, bz, WALL_THICKNESS, { height: H + f.extra, thick: WALL_THICKNESS, y0: f.base, kind: 'wall', style });
      if (b) boxes.push(b);
      continue;
    }
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const ux = (bx - ax) / len, uz = (bz - az) / len;
    const nx = -uz, nz = ux;
    const jamb = 0.12;
    const doorH = Math.min(H, 1.4) * 0.92;
    const f = footing(ax, az, bx, bz);
    const y = f.base + f.extra;
    // Batentes nas duas pontas e verga por cima (quando a parede é mais alta que a porta).
    for (const [s0, s1] of [[0, jamb], [len - jamb, len]]) {
      const b = segmentBox(ax + ux * s0, az + uz * s0, ax + ux * s1, az + uz * s1, 0, { height: H + f.extra, thick: WALL_THICKNESS * 1.1, y0: f.base, kind: 'jamb', style });
      if (b) boxes.push(b);
    }
    if (H > doorH + 0.02) {
      const b = segmentBox(ax, az, bx, bz, 0, { height: H - doorH, thick: WALL_THICKNESS, y0: y + doorH, kind: 'wall', style });
      if (b) boxes.push(b);
    }
    // Folha: fechada fica no vão; aberta gira 80° em torno da dobradiça (lado "a"), para o lado +n, como no 2D.
    const L = len - jamb * 2;
    const hx = ax + ux * jamb, hz = az + uz * jamb;
    const ang = s.open ? (80 * Math.PI) / 180 : 0;
    const vx = ux * Math.cos(ang) + nx * Math.sin(ang);
    const vz = uz * Math.cos(ang) + nz * Math.sin(ang);
    const leaf = segmentBox(hx, hz, hx + vx * L, hz + vz * L, 0, { height: doorH, thick: 0.08, y0: y, kind: 'door', style });
    if (leaf) boxes.push(leaf);
  }

  const props: Prop[] = [];
  for (const o of doc.objects.all()) {
    const a = objectAsset(o.asset);
    // Camada com opacidade zero não aparece (as outras saem opacas: em 3D não há meio-termo).
    if (!a || o.asset === LIGHT_POINT || !doc.sheets.get(sheetOf(doc.sheets, o))?.opacity) continue;
    const w = a.w * o.scale, d = a.h * o.scale;
    const p: Prop = {
      id: o.id, asset: o.asset, x: o.x / cell, z: o.y / cell, w, d,
      rotY: (-o.rot * Math.PI) / 180, height: 0, base: 0, ground: surface(o.x, o.y),
      ...(o.flip ? { flip: true } : {}),
    };
    if (o.asset === 'arvore') {
      p.base = 1.25 * o.scale;
      p.height = 1.25 * o.scale;
      p.trunk = { radius: 0.13 * o.scale, height: 1.5 * o.scale };
    } else if (!isCustomAsset(o.asset)) {
      p.height = (PROP_HEIGHTS[o.asset] ?? 0) * o.scale;
    }
    props.push(p);
  }

  const minis: Mini[] = doc.tokens.all().map((t) => ({
    id: t.id, name: t.name, color: t.color, x: t.x / cell, z: t.y / cell, size: t.size, ground: surface(t.x, t.y),
    ...(tokenArtKey(t) ? { art: tokenArtKey(t) } : {}),
    ...(tokenBodyKey(t) ? { body: tokenBodyKey(t) } : {}),
  }));

  const { cols, rows } = doc.grid;
  const water: SceneData['water'] = [];
  let minHeight = 0;
  let hasRelief = false;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const level = doc.elevation.get(c, r) - ELEV_ZERO;
      if (level) hasRelief = true;
      minHeight = Math.min(minHeight, level * LEVEL_HEIGHT - WATER_DEPTH);
      if (floorAt(doc, c, r) !== WATER_TERRAIN) continue;
      const poly = doc.grid.cellPolygon({ col: c, row: r }).map((p) => [p.x / cell, p.y / cell] as [number, number]);
      water.push({ poly, y: waterLevel(level) });
    }
  }

  water.push(...riverTiles(doc));

  return { cols, rows, width: bounds.width / cell, depth: bounds.height / cell, boxes, props, minis, hasWater: water.length > 0, water, minHeight, hasRelief };
}

/**
 * Superfície dos rios em quadrados de meia célula. Cada um passa um pouco da
 * margem: o que sobra fica escondido embaixo do chão, que ali é mais alto.
 */
function riverTiles(doc: MapDocument): SceneData['water'] {
  const cell = doc.grid.cellSize;
  const paths = doc.paths.all();
  if (!paths.some(isRiver)) return [];
  const pathAt = pathLookup(paths, cell);
  const dry = makeSurface(doc, true);
  const b = doc.grid.worldBounds();
  const s = cell / 2;
  const nx = Math.floor(b.width / s), ny = Math.floor(b.height / s);
  // Molhado em cada canto e em cada centro dos quadrados.
  const wet = (i: number, j: number) => pathAt(b.x + (i * s) / 2, b.y + (j * s) / 2) === WATER_TERRAIN;
  const out: SceneData['water'] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = b.x + (i + 0.5) * s, y = b.y + (j + 0.5) * s;
      const c = doc.grid.worldToCell({ x, y });
      // Onde o terreno já é água, a célula inteira tem a sua superfície.
      if (!c || doc.sheets.coverAt(c.col, c.row) || doc.terrain.get(c.col, c.row) === WATER_TERRAIN) continue;
      if (![[1, 1], [0, 0], [2, 0], [0, 2], [2, 2]].some(([di, dj]) => wet(i * 2 + di, j * 2 + dj))) continue;
      const x0 = (x - s / 2) / cell, z0 = (y - s / 2) / cell;
      out.push({ poly: [[x0, z0], [x0 + 0.5, z0], [x0 + 0.5, z0 + 0.5], [x0, z0 + 0.5]], y: dry(x, y) - WATER_DEPTH * 0.3 });
    }
  }
  return out;
}

/**
 * Altura do chão nos vértices de uma malha (segX × segZ divisões sobre o mundo):
 * a água afunda, com borda suave.
 */
export function groundHeights(doc: MapDocument, segX: number, segZ: number): Float32Array {
  const b = doc.grid.worldBounds();
  const surface = makeSurface(doc);
  const out = new Float32Array((segX + 1) * (segZ + 1));
  for (let j = 0; j <= segZ; j++) {
    for (let i = 0; i <= segX; i++) {
      const h = surface(b.x + (i / segX) * b.width, b.y + (j / segZ) * b.height);
      out[j * (segX + 1) + i] = h || 0;
    }
  }
  return out;
}

/** Altura da superfície da água numa célula com o nível de relevo dado. */
const waterLevel = (level: number) => level * LEVEL_HEIGHT - WATER_DEPTH * 0.3;

/**
 * Onde a chuva bate e a névoa pousa: a altura do chão (de groundHeights) ou,
 * onde há água (terreno ou rio à mão livre), a superfície dela.
 */
export function effectsSurface(doc: MapDocument, heights: Float32Array, segX: number, segZ: number): Float32Array {
  const b = doc.grid.worldBounds();
  const out = heights.slice();
  const pathAt = pathLookup(doc.paths.all(), doc.grid.cellSize);
  const dry = makeSurface(doc, true);
  for (let j = 0; j <= segZ; j++) {
    for (let i = 0; i <= segX; i++) {
      const x = b.x + (i / segX) * b.width, y = b.y + (j / segZ) * b.height;
      const k = j * (segX + 1) + i;
      if (!covered(doc, x, y) && pathAt(x, y) === WATER_TERRAIN) out[k] = Math.max(out[k], dry(x, y) - WATER_DEPTH * 0.3);
      const c = doc.grid.worldToCell({ x, y });
      if (!c || floorAt(doc, c.col, c.row) !== WATER_TERRAIN) continue;
      out[k] = Math.max(out[k], waterLevel(doc.elevation.get(c.col, c.row) - ELEV_ZERO));
    }
  }
  return out;
}

/** Pontos por célula e lado máximo da máscara do clima. */
const COVER_RES = 4;
const COVER_MAX = 1024;

/** Máscara do clima: 255 onde chove e 0 dentro das salas fechadas. Null se não há sala fechada. */
export function weatherCover(doc: MapDocument): { data: Uint8Array; width: number; height: number } | null {
  const { grid } = doc;
  const shelter = findShelter(grid, doc.walls.all());
  if (!shelter) return null;
  const b = grid.worldBounds();
  const k = Math.min(COVER_RES / grid.cellSize, COVER_MAX / b.width, COVER_MAX / b.height);
  const width = Math.max(1, Math.round(b.width * k)), height = Math.max(1, Math.round(b.height * k));
  const data = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (shelter.at({ x: b.x + ((x + 0.5) / width) * b.width, y: b.y + ((y + 0.5) / height) * b.height })) data[y * width + x] = 0;
    }
  }
  return { data, width, height };
}
