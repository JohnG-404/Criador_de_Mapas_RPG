import type { Cell, GridSystem, Point } from '../grid/GridSystem';
import { blocksSight, crossesSegment, type WallSegment } from './walls';

/** Pontos que representam a célula: o centro e perto de cada canto. */
export function cellSamples(grid: GridSystem, cell: Cell): Point[] {
  const c = grid.cellToWorld(cell);
  return [c, ...grid.cellPolygon(cell).map((v) => ({ x: c.x + (v.x - c.x) * 0.7, y: c.y + (v.y - c.y) * 0.7 }))];
}

/**
 * Células que um personagem vê de `origin`, até `radius` células, com as
 * paredes e portas fechadas bloqueando. Uma célula conta como vista se o
 * centro ou algum ponto perto dos cantos estiver à vista (assim o canto de
 * uma sala aparece mesmo olhando de lado).
 */
export function visibleCells(grid: GridSystem, origin: Point, radius: number, walls: WallSegment[]): Cell[] {
  const start = grid.worldToCell(origin);
  if (!start) return [];
  const blockers = walls.filter(blocksSight);
  const reach = (radius + 0.5) * grid.cellSize;
  // Só as paredes que podem estar no caminho.
  const near = blockers.filter((w) => distPointBox(origin, w) <= reach);
  const out: Cell[] = [];
  for (const cell of grid.cellsInRadius(start, radius)) {
    if (cellSamples(grid, cell).some((s) => near.every((w) => !crossesSegment(origin, s, w.a, w.b)))) out.push(cell);
  }
  return out;
}

/** Raios extras em volta da luz, para o contorno redondo sair liso. */
const CIRCLE_RAYS = 96;
const TURN = Math.PI * 2;

/**
 * Contorno exato do que se alcança de `origin` até `reach` pixels, com as
 * paredes e portas fechadas bloqueando: um raio para cada ponta de parede (e
 * um de cada lado dela), como em redblobgames.com/articles/visibility.
 * Uma parede que passa pela própria origem não bloqueia, como em visibleCells.
 */
export function visibilityPolygon(origin: Point, reach: number, walls: WallSegment[]): Point[] {
  const near = walls.filter((w) => blocksSight(w) && distPointBox(origin, w) <= reach)
    .map((w) => ({ ax: w.a.x - origin.x, ay: w.a.y - origin.y, sx: w.b.x - w.a.x, sy: w.b.y - w.a.y }));
  const angles: number[] = [];
  for (let i = 0; i < CIRCLE_RAYS; i++) angles.push((i / CIRCLE_RAYS) * TURN);
  for (const w of near) {
    for (const [x, y] of [[w.ax, w.ay], [w.ax + w.sx, w.ay + w.sy]]) {
      if (x * x + y * y > reach * reach) continue;
      const a = (Math.atan2(y, x) + TURN) % TURN;
      angles.push((a - 1e-4 + TURN) % TURN, a, (a + 1e-4) % TURN);
    }
  }
  angles.sort((a, b) => a - b);
  return angles.map((a) => {
    const dx = Math.cos(a), dy = Math.sin(a);
    let d = reach;
    for (const w of near) {
      const denom = dx * w.sy - dy * w.sx;
      if (Math.abs(denom) < 1e-9) continue;
      const t = (w.ax * w.sy - w.ay * w.sx) / denom;
      const u = (w.ax * dy - w.ay * dx) / denom;
      if (t > 1e-3 && t < d && u >= -1e-6 && u <= 1 + 1e-6) d = t;
    }
    return { x: origin.x + dx * d, y: origin.y + dy * d };
  });
}

function distPointBox(p: Point, w: WallSegment) {
  const minX = Math.min(w.a.x, w.b.x), maxX = Math.max(w.a.x, w.b.x);
  const minY = Math.min(w.a.y, w.b.y), maxY = Math.max(w.a.y, w.b.y);
  const dx = Math.max(minX - p.x, 0, p.x - maxX);
  const dy = Math.max(minY - p.y, 0, p.y - maxY);
  return Math.hypot(dx, dy);
}
