import type { Cell, CellRange, GridSystem, Point, Rect } from '../grid/GridSystem';
import { strokeCells } from './strokeCells';

/** Forma do traço do Pincel e da Borracha. */
export type PaintShape = 'free' | 'rect' | 'ellipse' | 'line';
/** O que a ferramenta Parede desenha ao arrastar. */
export type WallShape = 'line' | 'rect' | 'ellipse';

export interface ShapeOptions {
  /** false = só a borda. */
  fill: boolean;
  /** Tamanho do pincel: grossura da borda, em células, e da linha. */
  size: number;
}

/** Intervalo de células entre duas pontas. */
function rangeOf(a: Cell, b: Cell): CellRange {
  return { minCol: Math.min(a.col, b.col), maxCol: Math.max(a.col, b.col), minRow: Math.min(a.row, b.row), maxRow: Math.max(a.row, b.row) };
}

/** Retângulo do mundo que envolve as células entre as duas pontas. */
export function cellsRect(grid: GridSystem, a: Cell, b: Cell): Rect {
  const r = rangeOf(a, b);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  // No hexágono, linhas vizinhas começam meia célula deslocadas: duas linhas de cada ponta bastam.
  for (const row of new Set([r.minRow, Math.min(r.maxRow, r.minRow + 1), r.maxRow])) {
    for (const col of [r.minCol, r.maxCol]) {
      for (const p of grid.cellPolygon({ col, row })) {
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
    }
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Células com o centro dentro da elipse inscrita no retângulo. */
export function ellipseCells(grid: GridSystem, rect: Rect): Cell[] {
  const range = grid.cellRangeInRect(rect);
  if (!range) return [];
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
  // Um pouco menor que a caixa: sem isto, círculos pequenos viram quadrados.
  const shrink = grid.cellSize * 0.1;
  const rx = Math.max(1, rect.width / 2 - shrink), ry = Math.max(1, rect.height / 2 - shrink);
  const out: Cell[] = [];
  for (let row = range.minRow; row <= range.maxRow; row++) {
    for (let col = range.minCol; col <= range.maxCol; col++) {
      const p = grid.cellToWorld({ col, row });
      if (((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 <= 1) out.push({ col, row });
    }
  }
  return out;
}

/** As células mais de fora, `thickness` camadas para dentro (a borda do mapa também conta como fora). */
function borderCells(grid: GridSystem, cells: Cell[], thickness: number): Cell[] {
  const sides = grid.kind === 'hex' ? 6 : 4;
  const key = (c: Cell) => c.row * grid.cols + c.col;
  const inside = new Set(cells.map(key));
  const out: Cell[] = [];
  let rest = cells;
  for (let i = 0; i < thickness && rest.length; i++) {
    const edge: Cell[] = [], inner: Cell[] = [];
    for (const c of rest) {
      const near = grid.neighbors(c);
      (near.length < sides || near.some((n) => !inside.has(key(n))) ? edge : inner).push(c);
    }
    for (const c of edge) { inside.delete(key(c)); out.push(c); }
    rest = inner;
  }
  return out;
}

/** Células de uma forma arrastada da célula `a` até a `b`. */
export function shapeCells(grid: GridSystem, shape: Exclude<PaintShape, 'free'>, a: Cell, b: Cell, { fill, size }: ShapeOptions): Cell[] {
  if (shape === 'line') return strokeCells(grid, grid.cellToWorld(a), grid.cellToWorld(b), size - 1);
  let cells: Cell[] = [];
  if (shape === 'ellipse') cells = ellipseCells(grid, cellsRect(grid, a, b));
  else {
    const r = rangeOf(a, b);
    for (let row = r.minRow; row <= r.maxRow; row++) for (let col = r.minCol; col <= r.maxCol; col++) cells.push({ col, row });
  }
  return fill ? cells : borderCells(grid, cells, size);
}

/** Célula mais perto do ponto, mesmo que ele esteja fora do mapa. */
export function nearestCell(grid: GridSystem, p: Point): Cell | null {
  const b = grid.worldBounds();
  const m = grid.cellSize / 2;
  return grid.worldToCell({ x: Math.min(b.x + b.width - m, Math.max(b.x + m, p.x)), y: Math.min(b.y + b.height - m, Math.max(b.y + m, p.y)) });
}

/** Shift nas formas de células: quadrado e círculo perfeitos, ou linha em ângulos certos. */
export function constrainCell(grid: GridSystem, shape: Exclude<PaintShape, 'free'>, a: Cell, b: Cell): Cell {
  const from = grid.cellToWorld(a), to = grid.cellToWorld(b);
  if (shape === 'line') {
    const step = grid.kind === 'hex' ? Math.PI / 6 : Math.PI / 4;
    const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
    let len = (to.x - from.x) * Math.cos(angle) + (to.y - from.y) * Math.sin(angle);
    // Encurta até caber no mapa, sem sair do ângulo.
    for (; len > 0; len -= grid.cellSize / 2) {
      const c = grid.worldToCell({ x: from.x + Math.cos(angle) * len, y: from.y + Math.sin(angle) * len });
      if (c) return c;
    }
    return a;
  }
  // Linhas de hexágonos ficam mais juntas que colunas: o quadrado precisa de mais linhas.
  const rowStep = grid.rows > 1 ? (grid.cellToWorld({ col: 0, row: 1 }).y - grid.cellToWorld({ col: 0, row: 0 }).y) / grid.cellSize : 1;
  const sc = b.col < a.col ? -1 : 1, sr = b.row < a.row ? -1 : 1;
  const roomCols = sc < 0 ? a.col : grid.cols - 1 - a.col, roomRows = sr < 0 ? a.row : grid.rows - 1 - a.row;
  const n = Math.min(Math.max(Math.abs(b.col - a.col), Math.abs(b.row - a.row) * rowStep), roomCols, roomRows * rowStep);
  return { col: a.col + sc * Math.round(n), row: a.row + sr * Math.min(roomRows, Math.round(n / rowStep)) };
}

/** Shift nas salas: a caixa entre os dois pontos vira um quadrado (o lado maior manda). */
export function squarePoint(grid: GridSystem, a: Point, b: Point): Point {
  const m = grid.worldBounds();
  const sx = b.x < a.x ? -1 : 1, sy = b.y < a.y ? -1 : 1;
  const n = Math.min(
    Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)),
    sx < 0 ? a.x - m.x : m.x + m.width - a.x, sy < 0 ? a.y - m.y : m.y + m.height - a.y,
  );
  return { x: a.x + sx * n, y: a.y + sy * n };
}

const round = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Paredes de uma sala redonda na caixa entre dois pontos: o contorno esticado
 * em volta das células do círculo. Os cantos ficam sempre em vértices do grid,
 * então há trechos retos na borda das células, onde cabem portas.
 */
export function roundRoomSegments(grid: GridSystem, a: Point, b: Point): [Point, Point][] {
  const cells = ellipseCells(grid, { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
  const hull = convexHull(cells.flatMap((c) => grid.cellPolygon(c)).map((p) => ({ x: round(p.x), y: round(p.y) })));
  return hull.map((p, i) => [p, hull[(i + 1) % hull.length]]);
}

/** Contorno convexo dos pontos, sem vértices no meio de um trecho reto. */
function convexHull(points: Point[]): Point[] {
  const pts = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  const half = (list: Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (out.length > 1) {
        const o = out[out.length - 2], q = out[out.length - 1];
        if ((q.x - o.x) * (p.y - o.y) - (q.y - o.y) * (p.x - o.x) > 0.5) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return pts.length ? [...half(pts), ...half(pts.reverse())] : [];
}
