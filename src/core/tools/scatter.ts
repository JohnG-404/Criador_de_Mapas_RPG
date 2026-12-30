import type { MapDocument } from '../doc/MapDocument';
import { objectAsset, type MapObject } from '../doc/objects';
import { topPathAt } from '../doc/paths';
import { WATER_ID } from '../doc/terrain';
import { distToSegment } from '../doc/walls';
import type { Cell, Point } from '../grid/GridSystem';
import type { Rng } from '../procgen/rng';

/** Como o pincel de objetos espalha. */
export interface ScatterSettings {
  /** Ligado: a ferramenta Objeto espalha enquanto arrasta. Desligado: um objeto por clique. */
  on: boolean;
  /** Tira os objetos da mistura em vez de pôr (Alt inverte durante o traço). */
  erase: boolean;
  /** Objetos sorteados. */
  assets: string[];
  /** 1 (poucos) a 5 (muitos). */
  density: number;
  varySize: boolean;
  /** Cada objeto virado para um lado. */
  spin: boolean;
  /** Não põe nada em cima de água, estradas, rios, paredes e portas. */
  avoid: boolean;
}

/** Misturas prontas. */
export const SCATTER_MIXES: readonly { id: string; name: string; assets: string[] }[] = [
  { id: 'floresta', name: 'Floresta', assets: ['arvore', 'arbusto', 'samambaia'] },
  { id: 'pedras', name: 'Pedras', assets: ['rochas', 'rocha-grande', 'pedregulho', 'pedra'] },
  { id: 'destrocos', name: 'Destroços', assets: ['rochas-quebradas', 'galho-seco', 'tronco', 'caixote', 'barril'] },
];

export const DEFAULT_SCATTER: ScatterSettings = { on: false, erase: false, assets: SCATTER_MIXES[0].assets, density: 3, varySize: true, spin: true, avoid: true };

export const MAX_DENSITY = 5;
/** Tentativas por célula e distância entre vizinhos (1 = encostados) em cada quantidade. */
const TRIES = [0.12, 0.3, 0.6, 1.2, 2.5];
const GAP = [1.5, 1.25, 1.05, 0.85, 0.65];

/** Raio aproximado que o objeto ocupa, em pixels do mundo. */
export function objectRadius(asset: string, scale: number, cell: number) {
  const a = objectAsset(asset);
  return a ? (Math.sqrt(a.w * a.h) / 2) * scale * cell : 0;
}

export type Scattered = Pick<MapObject, 'asset' | 'x' | 'y' | 'rot' | 'scale'>;

/**
 * Sorteia objetos nas células por onde o pincel passou, sem amontoar em cima
 * dos que já existem. Com `force`, insiste até pôr pelo menos um (um clique
 * tem de fazer alguma coisa), se houver lugar.
 */
export function scatterIn(doc: MapDocument, cells: readonly Cell[], s: ScatterSettings, rng: Rng, force = false): Scattered[] {
  const { grid } = doc;
  const cell = grid.cellSize;
  const level = Math.min(MAX_DENSITY, Math.max(1, Math.round(s.density))) - 1;
  const assets = s.assets.filter((k) => objectAsset(k));
  if (!assets.length || !cells.length) return [];
  // Os grandes precisam de mais tentativas para achar lugar entre os pequenos.
  const weights = assets.map((k) => objectRadius(k, 1, 1));
  const total = weights.reduce((a, b) => a + b, 0);
  const pick = () => {
    let n = rng.next() * total;
    return assets[Math.max(0, weights.findIndex((w) => (n -= w) < 0))];
  };
  const map = grid.worldBounds();
  const near = doc.objects.all().map((o) => ({ x: o.x, y: o.y, r: objectRadius(o.asset, o.scale, cell) }));
  const walls = s.avoid ? doc.walls.all() : [];
  const paths = s.avoid ? doc.paths.all() : [];
  const out: Scattered[] = [];

  const attempt = (c: Cell) => {
    const asset = pick();
    const scale = s.varySize ? Math.round((0.75 + rng.next() * 0.5) * 100) / 100 : 1;
    const rot = s.spin ? rng.int(0, 359) : 0;
    const at = grid.cellToWorld(c);
    // Arredonda para baixo: para cima, o objeto podia cair na célula vizinha, fora do traço que o apaga.
    const spot = (center: number) => Math.floor((center + (rng.next() - 0.5) * cell) * 10) / 10;
    const p: Point = { x: spot(at.x), y: spot(at.y) };
    const on = grid.worldToCell(p);
    if (!on) return;
    const r = objectRadius(asset, scale, cell);
    // A copa não passa da borda do mapa.
    if (p.x < r || p.y < r || p.x > map.width - r || p.y > map.height - r) return;
    if (near.some((o) => Math.hypot(o.x - p.x, o.y - p.y) < (o.r + r) * GAP[level])) return;
    if (s.avoid) {
      if ((doc.sheets.coverAt(on.col, on.row) || doc.terrain.getCell(on)) === WATER_ID) return;
      if (walls.some((w) => distToSegment(p, w.a, w.b) < r * 0.8)) return;
      if (topPathAt(paths, cell, p, r * 0.6)) return;
    }
    near.push({ ...p, r });
    out.push({ asset, ...p, rot, scale });
  };

  for (const c of cells) {
    const n = TRIES[level];
    for (let i = 0; i < Math.floor(n); i++) attempt(c);
    if (rng.chance(n % 1)) attempt(c);
  }
  for (let i = 0; force && !out.length && i < 60; i++) attempt(rng.pick(cells));
  return out;
}
