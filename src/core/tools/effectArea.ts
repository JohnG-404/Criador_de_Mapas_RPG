import { cellSamples } from '../doc/vision';
import { crossesSegment, snapToVertex, type WallSegment } from '../doc/walls';
import type { Token } from '../doc/objects';
import type { Cell, GridSystem, Point, Rect } from '../grid/GridSystem';

/** Áreas de efeito da régua (magias, explosões, sopros). */
export type AreaShape = 'cone' | 'circle' | 'line' | 'square';
export const AREA_SHAPES: { id: AreaShape; name: string }[] = [
  { id: 'cone', name: 'Cone' },
  { id: 'circle', name: 'Círculo' },
  { id: 'line', name: 'Linha' },
  { id: 'square', name: 'Quadrado' },
];
export const isAreaShape = (v: unknown): v is AreaShape => AREA_SHAPES.some((s) => s.id === v);

export interface EffectArea {
  shape: AreaShape;
  /** Raio, comprimento ou lado, em células. */
  size: number;
  outline: { center: Point; radius: number } | { points: Point[] };
  /** Retângulo em volta do contorno. */
  bounds: Rect;
  /** Células atingidas: as que têm o centro dentro do contorno. */
  cells: Cell[];
  /** As mesmas células, para consulta rápida (`row * cols + col`). */
  hit: ReadonlySet<number>;
  /** `cells` não cobre a forma toda: paredes (ou, para os jogadores, a névoa) tiraram um pedaço. */
  cut?: boolean;
  /** Paredes que cortam a área (ver areaOnMap.ts). */
  walls?: readonly WallSegment[];
}

const EPS = 1e-6;

/**
 * Onde a área começa: no centro da célula. O círculo também pode começar num canto
 * (o mais próximo do clique), como manda a regra de explosões do D&D.
 */
export function snapAreaOrigin(grid: GridSystem, shape: AreaShape, p: Point): Point | null {
  const cell = grid.worldToCell(p);
  if (!cell) return null;
  const center = grid.cellToWorld(cell);
  if (shape !== 'circle') return center;
  const corner = snapToVertex(grid, p);
  const far = (q: Point) => Math.hypot(q.x - p.x, q.y - p.y);
  return far(corner) < far(center) && grid.worldToCell(corner) ? corner : center;
}

const cache = new WeakMap<GridSystem, Map<string, EffectArea | null>>();

/** Área que vai de `a` (origem) até `b` (ponta), sem contar as paredes (ver areaOnMap.ts). Null enquanto não há tamanho. */
export function effectArea(grid: GridSystem, shape: AreaShape, a: Point, b: Point): EffectArea | null {
  let byKey = cache.get(grid);
  if (!byKey) cache.set(grid, (byKey = new Map()));
  const key = `${shape} ${a.x} ${a.y} ${b.x} ${b.y}`;
  let area = byKey.get(key);
  if (area === undefined) {
    if (byKey.size > 32) byKey.clear();
    byKey.set(key, (area = build(grid, shape, a, b)));
  }
  return area;
}

function build(grid: GridSystem, shape: AreaShape, a: Point, b: Point): EffectArea | null {
  const s = grid.cellSize;
  const dx = b.x - a.x, dy = b.y - a.y;
  const dist = Math.hypot(dx, dy);
  if (dist < EPS) return null;
  const from = grid.worldToCell(a);
  const center = from && grid.cellToWorld(from);
  // Começando no centro de uma célula, o tamanho conta a partir da borda dela.
  const pad = center && Math.hypot(center.x - a.x, center.y - a.y) < s * 0.01 ? 0.5 : 0;
  const reach = (d: number) => Math.max(1, Math.ceil(d / s - pad - 0.001));
  const ux = dx / dist, uy = dy / dist;

  let size: number;
  let outline: EffectArea['outline'];
  let inside: (p: Point) => boolean;
  if (shape === 'circle') {
    size = reach(dist);
    const radius = (size + pad) * s;
    outline = { center: a, radius };
    inside = (p) => Math.hypot(p.x - a.x, p.y - a.y) <= radius + EPS;
  } else if (shape === 'square') {
    // Lado contado em células, da célula de origem para o lado do arraste.
    size = Math.max(0, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / s - 0.5 - 0.001)) + 1;
    const sx = dx < 0 ? -1 : 1, sy = dy < 0 ? -1 : 1;
    const x0 = a.x - (sx * s) / 2, y0 = a.y - (sy * s) / 2;
    const x1 = x0 + sx * size * s, y1 = y0 + sy * size * s;
    outline = { points: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] };
    const within = (v: number, p: number, q: number) => v >= Math.min(p, q) - EPS && v <= Math.max(p, q) + EPS;
    inside = (p) => within(p.x, x0, x1) && within(p.y, y0, y1);
  } else {
    // Cone (largura igual à distância) e linha (uma célula de largura) não pegam a célula de origem.
    size = reach(dist);
    const len = (size + pad) * s;
    const half = (t: number) => (shape === 'cone' ? t / 2 : s / 2);
    const at = (t: number, w: number) => ({ x: a.x + ux * t - uy * w, y: a.y + uy * t + ux * w });
    outline = { points: [at(0, -half(0)), at(len, -half(len)), at(len, half(len)), at(0, half(0))] };
    inside = (p) => {
      const t = (p.x - a.x) * ux + (p.y - a.y) * uy;
      const w = Math.abs((p.y - a.y) * ux - (p.x - a.x) * uy);
      return t > s * 0.01 && t <= len + EPS && w <= half(t) + EPS;
    };
  }

  const pts = 'points' in outline ? outline.points
    : [{ x: a.x - outline.radius, y: a.y - outline.radius }, { x: a.x + outline.radius, y: a.y + outline.radius }];
  const x = Math.min(...pts.map((p) => p.x)), y = Math.min(...pts.map((p) => p.y));
  const bounds = { x, y, width: Math.max(...pts.map((p) => p.x)) - x, height: Math.max(...pts.map((p) => p.y)) - y };
  const range = grid.cellRangeInRect(bounds);
  const cells: Cell[] = [];
  if (range) {
    for (let row = range.minRow; row <= range.maxRow; row++) {
      for (let col = range.minCol; col <= range.maxCol; col++) if (inside(grid.cellToWorld({ col, row }))) cells.push({ col, row });
    }
  }
  return { shape, size, outline, bounds, cells, hit: new Set(cells.map((c) => c.row * grid.cols + c.col)) };
}

/** Tokens atingidos: basta uma célula embaixo do token estar na área (tokens grandes ocupam várias), do mesmo lado da parede que ele. */
export function tokensInArea<T extends Pick<Token, 'x' | 'y' | 'size'>>(grid: GridSystem, area: EffectArea, tokens: readonly T[]): T[] {
  const sameSide = (t: Point, cell: Cell) => !area.walls?.length
    || cellSamples(grid, cell).some((p) => area.walls!.every((w) => !crossesSegment(t, p, w.a, w.b)));
  return tokens.filter((t) => {
    const own = grid.worldToCell(t);
    if (own && area.hit.has(own.row * grid.cols + own.col)) return true;
    const r = (t.size * grid.cellSize * 0.9) / 2;
    const range = grid.cellRangeInRect({ x: t.x - r, y: t.y - r, width: r * 2, height: r * 2 });
    if (!range) return false;
    for (let row = range.minRow; row <= range.maxRow; row++) {
      for (let col = range.minCol; col <= range.maxCol; col++) {
        if (area.hit.has(row * grid.cols + col) && distanceToEdges(t, grid.cellPolygon({ col, row })) < r && sameSide(t, { col, row })) return true;
      }
    }
    return false;
  });
}

function distanceToEdges(p: Point, poly: Point[]): number {
  let best = Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
    best = Math.min(best, Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t));
  });
  return best;
}

/** "6 m (20 pés)": 1,5 m valem 5 pés, como nos livros. */
export function areaLength(size: number, cellMeters: number): string {
  const n = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');
  return `${n(size * cellMeters)} m (${n((size * cellMeters) / 0.3)} pés)`;
}

const LABELS: Record<AreaShape, string> = { cone: 'Cone de', circle: 'Raio de', line: 'Linha de', square: 'Quadrado de' };
export const areaLabel = (area: EffectArea, cellMeters: number) => `${LABELS[area.shape]} ${areaLength(area.size, cellMeters)}`;
