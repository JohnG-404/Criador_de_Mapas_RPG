import { inBounds, type Cell, type GridSystem, type Point } from './GridSystem';

/** Um lado da célula, com a direção que ele olha (vetor unitário) e o nome para ler em voz alta. */
export interface CellSide {
  dir: Point;
  /** "à direita", "acima à esquerda"... */
  name: string;
}

const D = Math.sqrt(3) / 2;
const SQUARE_SIDES: readonly CellSide[] = [
  { dir: { x: 0, y: -1 }, name: 'acima' },
  { dir: { x: 1, y: 0 }, name: 'à direita' },
  { dir: { x: 0, y: 1 }, name: 'abaixo' },
  { dir: { x: -1, y: 0 }, name: 'à esquerda' },
];
const HEX_SIDES: readonly CellSide[] = [
  { dir: { x: 0.5, y: -D }, name: 'acima à direita' },
  { dir: { x: 1, y: 0 }, name: 'à direita' },
  { dir: { x: 0.5, y: D }, name: 'abaixo à direita' },
  { dir: { x: -0.5, y: D }, name: 'abaixo à esquerda' },
  { dir: { x: -1, y: 0 }, name: 'à esquerda' },
  { dir: { x: -0.5, y: -D }, name: 'acima à esquerda' },
];

/** Os lados de uma célula: 4 no quadrado, 6 no hexágono. */
export function cellSides(grid: GridSystem): readonly CellSide[] {
  return grid.kind === 'hex' ? HEX_SIDES : SQUARE_SIDES;
}

/** Ponto na direção de um lado, a partir do centro: 1 é o meio da borda. */
export function towardsSide(grid: GridSystem, cell: Cell, side: CellSide, amount: number): Point {
  const c = grid.cellToWorld(cell);
  const r = (grid.cellSize / 2) * amount;
  return { x: c.x + side.dir.x * r, y: c.y + side.dir.y * r };
}

/** Célula vizinha na direção de uma seta; a mesma célula na borda do mapa. */
export function stepCell(grid: GridSystem, cell: Cell, dir: Point): Cell {
  const next = { col: cell.col + dir.x, row: cell.row + dir.y };
  return inBounds(grid, next) ? next : cell;
}

const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y;

/**
 * Uma seta com a ferramenta Porta: primeiro escolhe o lado da célula naquela
 * direção; se ele já estava escolhido, passa para a célula seguinte.
 */
export function stepSide(grid: GridSystem, cell: Cell, side: number, dir: Point): { cell: Cell; side: number } {
  const sides = cellSides(grid);
  const now = dot(sides[side].dir, dir);
  const best = Math.max(...sides.map((s) => dot(s.dir, dir)));
  if (now > best - 1e-6) return { cell: stepCell(grid, cell, dir), side };
  // Do lado oposto vai direto; senão, ao lado mais perto do atual (no hexágono há dois lados "acima").
  const wanted = sides.map((s, i) => ({ i, d: dot(s.dir, dir), near: dot(s.dir, sides[side].dir) }))
    .filter((s) => (now < -0.99 ? s.d > best - 1e-6 : s.d > Math.max(now, 0) + 1e-6));
  return { cell, side: wanted.reduce((a, b) => (b.near > a.near + 1e-6 ? b : a)).i };
}

/** Canto de célula mais perto do canto superior esquerdo. */
export function cornerOf(grid: GridSystem, cell: Cell): Point {
  const c = grid.cellToWorld(cell);
  return grid.cellPolygon(cell).reduce((a, b) => (dot(b, { x: 1, y: 1.1 }) < dot(a, { x: 1, y: 1.1 }) - 1e-6 ? b : a), c);
}

/**
 * Próximo canto de célula na direção de uma seta (ferramenta Parede).
 * `anchorX` é a coluna onde a pessoa está: subir e descer no hexágono faz
 * zigue-zague em volta dela, sem ir escorregando para um lado.
 */
export function stepCorner(grid: GridSystem, p: Point, near: Cell, dir: Point, anchorX: number): Point {
  const eps = grid.cellSize * 0.05;
  let best = p;
  let bestCost: [number, number] = [Infinity, Infinity];
  for (const c of grid.cellsInRadius(near, 2)) {
    for (const v of grid.cellPolygon(c)) {
      const dx = v.x - p.x, dy = v.y - p.y;
      const ahead = dx * dir.x + dy * dir.y;
      if (ahead < eps) continue;
      if (dir.x && Math.abs(dy) > eps) continue;
      if (dir.y && Math.abs(dx) > grid.cellSize * 0.6) continue;
      const side = dir.y ? Math.abs(v.x - anchorX) : 0;
      if (ahead < bestCost[0] - eps || (ahead < bestCost[0] + eps && side < bestCost[1] - eps)) { best = v; bestCost = [ahead, side]; }
    }
  }
  return best;
}
