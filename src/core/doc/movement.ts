import type { Cell, Point } from '../grid/GridSystem';
import { sameCell } from '../grid/GridSystem';
import { FOG_HIDDEN, type MapDocument } from './MapDocument';
import { blocksSight, type WallSegment } from './walls';

/** Por que um personagem não pode andar até um lugar. */
export type WalkBlock = 'fora' | 'parede' | 'nevoa';
export type WalkResult = { ok: true; x: number; y: number } | { ok: false; reason: WalkBlock };

/** Limite de células visitadas na busca, para um pedido não travar a tela do mestre num mapa enorme. */
const MAX_VISITED = 60_000;

/**
 * Um personagem de jogador consegue andar de `from` até `to`?
 * Procura um caminho célula a célula que não atravesse paredes nem portas
 * fechadas e não entre na névoa. No mapa escuro, onde só o que está iluminado
 * se revela, dá para tatear: entrar numa célula coberta que seja vizinha.
 * Devolve o centro da célula de destino. Distância não é limitada.
 */
export function checkWalk(doc: MapDocument, from: Point, to: Point): WalkResult {
  const grid = doc.grid;
  const start = grid.worldToCell(from);
  const goal = grid.worldToCell(to);
  if (!start || !goal) return { ok: false, reason: 'fora' };
  const done: WalkResult = { ok: true, ...grid.cellToWorld(goal) };
  if (sameCell(start, goal)) return done;
  const blocked = wallIndex(doc.walls.all().filter(blocksSight), grid.cellSize);
  const hidden = (c: Cell) => doc.fog.get(c.col, c.row) === FOG_HIDDEN;
  if (hidden(goal)) {
    const groping = doc.ambient.get() === 'escuro' && grid.neighbors(start).some((c) => sameCell(c, goal));
    if (!groping) return { ok: false, reason: 'nevoa' };
    return blocked(grid.cellToWorld(start), grid.cellToWorld(goal)) ? { ok: false, reason: 'parede' } : done;
  }
  const key = (c: Cell) => c.row * grid.cols + c.col;
  const seen = new Set([key(start)]);
  const queue: Cell[] = [start];
  for (let i = 0; i < queue.length && i < MAX_VISITED; i++) {
    const c = queue[i];
    const p = grid.cellToWorld(c);
    for (const n of grid.neighbors(c)) {
      const k = key(n);
      if (seen.has(k) || hidden(n) || blocked(p, grid.cellToWorld(n))) continue;
      if (sameCell(n, goal)) return done;
      seen.add(k);
      queue.push(n);
    }
  }
  return { ok: false, reason: 'parede' };
}

/** Vizinha da célula do ponto na direção pedida (setas do teclado); null na borda do mapa. */
export function stepTowards(doc: MapDocument, from: Point, dir: Point): Point | null {
  const cell = doc.grid.worldToCell(from);
  if (!cell) return null;
  const c = doc.grid.cellToWorld(cell);
  let best: Point | null = null;
  let bestDot = 0.1;
  for (const n of doc.grid.neighbors(cell)) {
    const p = doc.grid.cellToWorld(n);
    const len = Math.hypot(p.x - c.x, p.y - c.y);
    const dot = ((p.x - c.x) * dir.x + (p.y - c.y) * dir.y) / len;
    if (dot > bestDot + 1e-6) { best = p; bestDot = dot; }
  }
  return best;
}

/** Paredes separadas por quadrantes, para cada passo só olhar as que estão perto. */
function wallIndex(walls: WallSegment[], size: number) {
  const buckets = new Map<string, WallSegment[]>();
  const each = (a: Point, b: Point, fn: (k: string) => boolean | void) => {
    const x1 = Math.floor((Math.max(a.x, b.x) + 1) / size), y1 = Math.floor((Math.max(a.y, b.y) + 1) / size);
    for (let y = Math.floor((Math.min(a.y, b.y) - 1) / size); y <= y1; y++) {
      for (let x = Math.floor((Math.min(a.x, b.x) - 1) / size); x <= x1; x++) if (fn(`${x},${y}`)) return true;
    }
    return false;
  };
  for (const w of walls) {
    each(w.a, w.b, (k) => {
      const list = buckets.get(k);
      if (list) list.push(w); else buckets.set(k, [w]);
    });
  }
  return (p: Point, q: Point) => each(p, q, (k) => !!buckets.get(k)?.some((w) => crosses(p, q, w.a, w.b)));
}

/**
 * O passo p→q bate na parede a→b? Chegar em cima dela conta (uma parede na
 * diagonal passa pelo centro das células); sair de cima dela, não.
 */
function crosses(p: Point, q: Point, a: Point, b: Point) {
  const rx = q.x - p.x, ry = q.y - p.y;
  const sx = b.x - a.x, sy = b.y - a.y;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-9) return false;
  const t = ((a.x - p.x) * sy - (a.y - p.y) * sx) / denom;
  const u = ((a.x - p.x) * ry - (a.y - p.y) * rx) / denom;
  return t > 1e-6 && t <= 1 + 1e-6 && u >= -1e-6 && u <= 1 + 1e-6;
}
