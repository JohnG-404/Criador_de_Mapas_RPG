import type { Cell, GridSystem, Point } from '../grid/GridSystem';
import { HexGrid } from '../grid/HexGrid';
import { SquareGrid } from '../grid/SquareGrid';
import { distToSegment, type WallSegment } from './walls';

/** O que fica dentro de salas fechadas, onde a chuva e a névoa do clima não entram. */
export interface Shelter {
  /** O ponto está dentro de uma sala fechada? */
  at(p: Point): boolean;
  /** Polígonos que, juntos, cobrem o lado de dentro das salas. */
  areas: Point[][];
}

/**
 * Células de folga em volta do mapa. Duas, porque no hexágono a primeira ainda
 * invade a borda; e linhas em número par, para ele não trocar de deslocamento.
 */
const MARGIN_COLS = 2;
const MARGIN_ROWS = 2;
/** Folga nas pontas das paredes, em células: frestas menores que isso não abrem a sala. */
const JOINT = 1 / 16;
/** Pedaços de cada fatia (centro, vértice, vértice seguinte) de uma célula. */
const PIECES = 6;

/**
 * Salas fechadas por paredes e portas (abertas ou não): os lugares que não se
 * alcança vindo de fora do mapa. Devolve null se não houver nenhuma.
 *
 * As paredes ligam vértices do grid e podem passar pelo meio das células: no
 * hexágono, toda parede vertical passa pelo centro das células de uma linha
 * sim, outra não. Por isso cada célula tocada por uma parede é dividida em
 * pedaços pelas suas linhas de simetria, e cada pedaço fica de um lado só.
 */
export function findShelter(mapGrid: GridSystem, walls: WallSegment[]): Shelter | null {
  if (walls.length < 3) return null;
  const size = mapGrid.cellSize;
  // O mapa ganha uma margem: a busca começa nela e entra pelos recortes da borda.
  const Grid = mapGrid.kind === 'hex' ? HexGrid : SquareGrid;
  const grid = new Grid(mapGrid.cols + 2 * MARGIN_COLS, mapGrid.rows + 2 * MARGIN_ROWS, size);
  const first = grid.cellToWorld({ col: MARGIN_COLS, row: MARGIN_ROWS });
  const origin = mapGrid.cellToWorld({ col: 0, row: 0 });
  const dx = first.x - origin.x, dy = first.y - origin.y;

  const at = (c: Cell) => c.row * grid.cols + c.col;
  const cellAt = (i: number): Cell => ({ col: i % grid.cols, row: Math.floor(i / grid.cols) });
  const { sides, triangles, centroids, reach } = cellPieces(grid);
  const perCell = triangles.length;

  const joint = size * JOINT;
  const near = new Map<number, WallSegment[]>();
  for (const w of walls) {
    const a = { x: w.a.x + dx, y: w.a.y + dy }, b = { x: w.b.x + dx, y: w.b.y + dy };
    const moved = { ...w, a, b };
    const range = grid.cellRangeInRect({
      x: Math.min(a.x, b.x) - joint, y: Math.min(a.y, b.y) - joint,
      width: Math.abs(a.x - b.x) + 2 * joint, height: Math.abs(a.y - b.y) + 2 * joint,
    });
    if (!range) continue;
    for (let row = range.minRow; row <= range.maxRow; row++) {
      for (let col = range.minCol; col <= range.maxCol; col++) {
        if (distToSegment(grid.cellToWorld({ col, row }), a, b) > reach + joint) continue;
        const i = at({ col, row });
        const list = near.get(i);
        if (list) list.push(moved); else near.set(i, [moved]);
      }
    }
  }

  // Célula longe das paredes: só o pedaço 0 conta, e vale pela célula toda.
  const open = new Uint8Array(grid.cols * grid.rows * perCell);
  const stack: number[] = [];
  const visit = (id: number) => { if (!open[id]) { open[id] = 1; stack.push(id); } };
  const blocked = (i: number, p: Point, q: Point) => !!near.get(i)?.some((w) => separates(w.a, w.b, p, q, joint));
  const pieceAt = (c: Point, j: number): Point => ({ x: c.x + centroids[j].x, y: c.y + centroids[j].y });
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    const { col, row } = cellAt(i);
    if (col && row && col < grid.cols - 1 && row < grid.rows - 1) continue;
    for (let j = 0; j < (near.has(i) ? perCell : 1); j++) visit(i * perCell + j);
  }
  while (stack.length) {
    const id = stack.pop()!;
    const i = Math.floor(id / perCell), j = id % perCell;
    const c = grid.cellToWorld(cellAt(i));
    const split = near.has(i);
    if (split) {
      const p = pieceAt(c, j);
      for (const k of insideNeighbors(j, sides.length)) {
        const next = i * perCell + k;
        if (!open[next] && !blocked(i, p, pieceAt(c, k))) visit(next);
      }
    }
    for (let k = 0; k < sides.length; k++) {
      // Só os pedaços 2 e 3 de cada fatia encostam na célula vizinha.
      for (const half of [2, 3]) {
        const mine = k * PIECES + half;
        if (split && mine !== j) continue;
        const n = grid.worldToCell({ x: c.x + sides[k].x, y: c.y + sides[k].y });
        if (!n) continue;
        const other = at(n);
        const theirs = ((k + sides.length / 2) % sides.length) * PIECES + (5 - half);
        const next = other * perCell + (near.has(other) ? theirs : 0);
        if (open[next]) continue;
        const p = pieceAt(c, mine), q = pieceAt(grid.cellToWorld(n), theirs);
        if (!blocked(i, p, q) && !blocked(other, p, q)) visit(next);
      }
    }
  }

  const back = (c: Point, poly: Point[]) => poly.map((v) => ({ x: c.x + v.x - dx, y: c.y + v.y - dy }));
  const outline = triangles.filter((_, j) => j % PIECES === 1).map((t) => t[1]);
  const areas: Point[][] = [];
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    const c = grid.cellToWorld(cellAt(i));
    const base = i * perCell;
    if (!near.has(i)) {
      if (!open[base]) areas.push(back(c, outline));
      continue;
    }
    const inside = triangles.filter((_, j) => !open[base + j]);
    if (inside.length === perCell) areas.push(back(c, outline));
    else for (const t of inside) areas.push(back(c, t));
  }
  if (!areas.length) return null;

  return {
    areas,
    at(p) {
      const q = { x: p.x + dx, y: p.y + dy };
      const cell = grid.worldToCell(q);
      if (!cell) return false;
      const i = at(cell);
      if (!near.has(i)) return !open[i * perCell];
      const c = grid.cellToWorld(cell);
      const v = { x: q.x - c.x, y: q.y - c.y };
      const j = triangles.findIndex((t) => inTriangle(v, t));
      return j >= 0 && !open[i * perCell + j];
    },
  };
}

/**
 * A célula dividida em fatias (uma por lado) e cada fatia em 6 pedaços, pelas
 * medianas. Coordenadas a partir do centro da célula. Em cada fatia os pedaços
 * dão a volta: 0 e 5 no centro, 1 e 4 nos vértices, 2 e 3 no lado de fora.
 */
function cellPieces(grid: GridSystem) {
  const cell = { col: 0, row: 0 };
  const c = grid.cellToWorld(cell);
  const poly = grid.cellPolygon(cell).map((v) => ({ x: v.x - c.x, y: v.y - c.y }));
  const O = { x: 0, y: 0 };
  const mid = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const triangles: Point[][] = [];
  /** Do centro da célula ao centro da vizinha de cada lado. */
  const sides: Point[] = [];
  poly.forEach((v, k) => {
    const w = poly[(k + 1) % poly.length];
    const g = centroid([O, v, w]);
    const ring = [O, mid(O, v), v, mid(v, w), w, mid(w, O)];
    ring.forEach((p, j) => triangles.push([p, ring[(j + 1) % PIECES], g]));
    sides.push({ x: v.x + w.x, y: v.y + w.y });
  });
  return { sides, triangles, centroids: triangles.map(centroid), reach: Math.max(...poly.map((v) => Math.hypot(v.x, v.y))) };
}

/** Pedaços da mesma célula que encostam no pedaço `j`. */
function insideNeighbors(j: number, sides: number): number[] {
  const k = Math.floor(j / PIECES), part = j % PIECES;
  const piece = (side: number, p: number) => ((side + sides) % sides) * PIECES + p;
  const out = [piece(k, (part + 1) % PIECES), piece(k, (part + PIECES - 1) % PIECES)];
  if (part <= 1) out.push(piece(k - 1, 5 - part));
  if (part >= 4) out.push(piece(k + 1, 5 - part));
  return out;
}

function centroid(t: Point[]): Point {
  return { x: (t[0].x + t[1].x + t[2].x) / 3, y: (t[0].y + t[1].y + t[2].y) / 3 };
}

const cross = (a: Point, b: Point, p: Point) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

/**
 * A parede a→b separa p de q? Um ponto em cima da linha conta sempre como do
 * mesmo lado, então não dá para atravessar parando em cima dela.
 */
function separates(a: Point, b: Point, p: Point, q: Point, joint: number) {
  const sp = cross(a, b, p), sq = cross(a, b, q);
  if (sp >= 0 === sq >= 0) return false;
  const t = sp / (sp - sq);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const along = ((p.x + (q.x - p.x) * t - a.x) * (b.x - a.x) + (p.y + (q.y - p.y) * t - a.y) * (b.y - a.y)) / len;
  return along >= -joint && along <= len + joint;
}

function inTriangle(p: Point, [a, b, c]: Point[]) {
  const e = 1e-6;
  const s1 = cross(a, b, p), s2 = cross(b, c, p), s3 = cross(c, a, p);
  return (s1 >= -e && s2 >= -e && s3 >= -e) || (s1 <= e && s2 <= e && s3 <= e);
}
