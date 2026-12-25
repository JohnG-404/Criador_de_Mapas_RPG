import type { GridKind, GridSystem, Point, Rect } from '../grid/GridSystem';
import { nearestCell } from './shapes';

/** Espelhar da esquerda para a direita, de cima para baixo, ou girar um passo do grid. */
export type TransformOp = 'flip-x' | 'flip-y' | 'cw' | 'ccw';

export const isFlip = (op: TransformOp) => op === 'flip-x' || op === 'flip-y';

/** Um passo de giro que mantém as células encaixadas: 90° no grid quadrado, 60° no hexagonal. */
export const turnStep = (kind: GridKind) => (kind === 'hex' ? 60 : 90);

/** Leva pontos do mundo de um lugar para outro: a parte linear em volta de `from`, que cai em `to`. */
export interface Transform {
  op: TransformOp;
  /** Graus, sentido horário (0 ao espelhar). */
  angle: number;
  map(p: Point): Point;
  /** Só o giro ou o espelho, para distâncias. */
  vector(v: Point): Point;
}

const clean = (n: number) => Math.round(n * 1000) / 1000 + 0;

export function makeTransform(kind: GridKind, op: TransformOp, from: Point, to: Point = from): Transform {
  const angle = isFlip(op) ? 0 : op === 'cw' ? turnStep(kind) : -turnStep(kind);
  const r = (angle * Math.PI) / 180;
  const cos = angle % 90 ? Math.cos(r) : 0, sin = angle % 90 ? Math.sin(r) : Math.sign(angle);
  const vector = op === 'flip-x' ? (v: Point) => ({ x: -v.x, y: v.y })
    : op === 'flip-y' ? (v: Point) => ({ x: v.x, y: -v.y })
      : (v: Point) => ({ x: v.x * cos - v.y * sin, y: v.x * sin + v.y * cos });
  return {
    op, angle, vector,
    map: (p) => { const v = vector({ x: p.x - from.x, y: p.y - from.y }); return { x: clean(to.x + v.x), y: clean(to.y + v.y) }; },
  };
}

export function boundsOf(points: readonly Point[], pad = 0): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return { x: clean(x0 - pad), y: clean(y0 - pad), width: clean(x1 - x0 + pad * 2), height: clean(y1 - y0 + pad * 2) };
}

export function transformRect(t: Transform, r: Rect): Rect {
  return boundsOf([t.map(r), t.map({ x: r.x + r.width, y: r.y + r.height }), t.map({ x: r.x + r.width, y: r.y }), t.map({ x: r.x, y: r.y + r.height })]);
}

/** Primeira e última célula com o centro dentro da caixa, por eixo (uma só, se a caixa não pega nenhum centro). */
function frameOf(grid: GridSystem, rect: Rect) {
  let l = { x: Infinity, row: 0 }, r = -Infinity, top = Infinity, bottom = -Infinity;
  const range = grid.cellRangeInRect(rect);
  if (range) {
    for (let row = range.minRow; row <= range.maxRow; row++) {
      for (const cols of [[range.minCol, 1], [range.maxCol, -1]]) {
        for (let col = cols[0], k = 0; k < 4 && col >= range.minCol && col <= range.maxCol; col += cols[1], k++) {
          const c = grid.cellToWorld({ col, row });
          if (c.x < rect.x || c.x > rect.x + rect.width || c.y < rect.y || c.y > rect.y + rect.height) continue;
          if (c.x < l.x) l = { x: c.x, row };
          r = Math.max(r, c.x); top = Math.min(top, row); bottom = Math.max(bottom, row);
        }
      }
    }
  }
  if (l.x === Infinity) {
    const cell = nearestCell(grid, { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }) ?? { col: 0, row: 0 };
    const c = grid.cellToWorld(cell);
    return { left: c.x, leftRow: cell.row, right: c.x, top: cell.row, bottom: cell.row };
  }
  return { left: l.x, leftRow: l.row, right: r, top, bottom };
}

/**
 * Transformação de uma caixa no próprio lugar, com as células caindo em cima de
 * outras células. Espelhar duas vezes, ou dar uma volta inteira, traz tudo de
 * volta. Perto da borda a caixa é empurrada para dentro do mapa; devolve null se
 * o conteúdo (`points`) não cabe nele.
 */
export function transformInPlace(grid: GridSystem, op: TransformOp, rect: Rect, points: readonly Point[], pivot?: Point): Transform | null {
  const s = grid.cellSize;
  const f = frameOf(grid, rect);
  const rowY = (row: number) => grid.cellToWorld({ col: 0, row }).y;
  const from = { x: (f.left + f.right) / 2, y: (rowY(f.top) + rowY(f.bottom)) / 2 };
  const to = { ...from };
  if (grid.kind === 'square') {
    const w = Math.round((f.right - f.left) / s) + 1, h = f.bottom - f.top + 1;
    // Com um lado par e outro ímpar o centro não encaixa: vai meia célula para um lado, e na volta para o outro.
    if (!isFlip(op) && (w + h) % 2) { const half = w > h ? -s / 2 : s / 2; to.x += half; to.y += half; }
  } else if (!isFlip(op)) {
    const cell = nearestCell(grid, pivot ?? from);
    if (cell) Object.assign(from, grid.cellToWorld(cell));
    Object.assign(to, from);
  } else {
    // As linhas do hexágono são deslocadas: às vezes o espelho só encaixa meia célula ao lado.
    const half = f.leftRow % 2 ? -s / 2 : s / 2;
    const off = op === 'flip-x' ? Math.abs(((f.left + f.right) / s) % 1) > 0.25 : (f.top + f.bottom) % 2 !== 0;
    if (off) to.x += half;
  }
  const at = (dx: number, dy: number) => makeTransform(grid.kind, op, from, { x: to.x + dx, y: to.y + dy });
  if (!points.length) return at(0, 0);
  const b = boundsOf(points.map(at(0, 0).map));
  const map = grid.worldBounds();
  const need = (min: number, max: number, size: number, step: number) => (min < 0 ? Math.ceil(-min / step) : max >= size ? -Math.ceil((max - size + 0.01) / step) : 0);
  const step = s * Math.sqrt(3) / 2;
  const rows = need(b.y, b.y + b.height, map.height, grid.kind === 'square' ? s : step);
  const dy = rows * (grid.kind === 'square' ? s : step);
  const skew = grid.kind === 'hex' && rows % 2 ? s / 2 : 0;
  const cols = need(b.x + skew, b.x + skew + b.width, map.width, s);
  for (const extra of [0, 1, -1]) {
    const t = at(skew + (cols + extra) * s, dy);
    if (points.every((p) => grid.worldToCell(t.map(p)))) return t;
    if (grid.kind === 'square') break;
  }
  return null;
}
