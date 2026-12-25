import { darknessHides } from '../doc/lighting';
import { FOG_HIDDEN, type MapDocument } from '../doc/MapDocument';
import { cellSamples } from '../doc/vision';
import { blocksSight, crossesSegment, distToSegment, type WallSegment } from '../doc/walls';
import type { GridSystem, Point, Rect } from '../grid/GridSystem';
import { effectArea, type AreaShape, type EffectArea } from './effectArea';

/** Quem está olhando: os jogadores não podem descobrir pela área uma parede que não enxergam. */
export type AreaView = 'gm' | 'player';

const cache = new WeakMap<MapDocument, Map<string, EffectArea | null>>();

function cacheOf(doc: MapDocument) {
  let byKey = cache.get(doc);
  if (!byKey) {
    const fresh = new Map<string, EffectArea | null>();
    cache.set(doc, (byKey = fresh));
    const clear = () => fresh.clear();
    // Tokens, objetos e luz ambiente mudam o que os jogadores enxergam no escuro.
    for (const layer of [doc.walls, doc.tokens, doc.objects, doc.fog, doc.ambient]) layer.onChange(clear);
  }
  return byKey;
}

/**
 * Área de efeito de `a` até `b` no mapa, cortada por paredes e portas fechadas:
 * uma célula é atingida se a origem alcança alguma parte dela em linha reta,
 * como na visão dos personagens. Uma área que começa em cima de uma parede
 * fica do lado de `b`.
 *
 * Para os jogadores só cortam as paredes que eles enxergam, e `cells` (o que se
 * pinta) deixa de fora a névoa e o escuro. `hit` continua com as células todas,
 * para os tokens; quem desenha filtra os tokens com `shownToPlayers`.
 */
export function areaOnMap(doc: MapDocument, shape: AreaShape, a: Point, b: Point, view: AreaView = 'gm'): EffectArea | null {
  const byKey = cacheOf(doc);
  const key = `${view} ${shape} ${a.x} ${a.y} ${b.x} ${b.y}`;
  let area = byKey.get(key);
  if (area === undefined) {
    if (byKey.size > 32) byKey.clear();
    byKey.set(key, (area = build(doc, shape, a, b, view)));
  }
  return area;
}

function build(doc: MapDocument, shape: AreaShape, a: Point, b: Point, view: AreaView): EffectArea | null {
  const { grid } = doc;
  const full = effectArea(grid, shape, a, b);
  if (!full) return null;
  const seen = view === 'player' ? seenByPlayers(doc) : null;
  // A folga cobre os tokens grandes que passam da borda da área.
  let walls = doc.walls.all().filter((w) => blocksSight(w) && touches(w, full.bounds, grid.cellSize * 3));
  if (seen) walls = walls.flatMap((w) => seenPieces(grid, w, seen));

  let reached = full.cells;
  if (walls.length) {
    const open = reachFrom(offWall(grid, a, b, walls), walls);
    const own = grid.worldToCell(a);
    reached = full.cells.filter((c) => (c.col === own?.col && c.row === own.row) || cellSamples(grid, c).some(open));
  }
  const cells = seen ? reached.filter((c) => seen(grid.cellToWorld(c))) : reached;
  return { ...full, cells, hit: new Set(reached.map((c) => c.row * grid.cols + c.col)), cut: cells.length < full.cells.length, walls };
}

/** Lugares descobertos da névoa e, no mapa escuro, iluminados. */
function seenByPlayers(doc: MapDocument) {
  const inDark = darknessHides(doc);
  return (p: Point) => {
    const c = doc.grid.worldToCell(p);
    return !!c && doc.fog.get(c.col, c.row) !== FOG_HIDDEN && !inDark(p);
  };
}

/** Trechos da parede (de até meia célula) com algum lado à vista dos jogadores. */
function seenPieces(grid: GridSystem, w: WallSegment, seen: (p: Point) => boolean): WallSegment[] {
  const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
  const len = Math.hypot(dx, dy);
  if (!len) return [];
  const n = Math.max(1, Math.ceil(len / (grid.cellSize / 2) - 1e-3));
  const side = (grid.cellSize * 0.05) / len;
  const at = (t: number) => ({ x: w.a.x + dx * t, y: w.a.y + dy * t });
  const out: WallSegment[] = [];
  for (let i = 0; i < n; i++) {
    const m = at((i + 0.5) / n);
    if ([-side, side].some((k) => seen({ x: m.x - dy * k, y: m.y + dx * k }))) out.push({ ...w, a: at(i / n), b: at((i + 1) / n) });
  }
  return out;
}

/** Origem em cima de uma parede: um passo na direção de `b`, para a área ficar de um lado só. */
function offWall(grid: GridSystem, a: Point, b: Point, walls: WallSegment[]): Point {
  if (!walls.some((w) => distToSegment(a, w.a, w.b) < 0.01)) return a;
  const k = (grid.cellSize * 0.02) / Math.hypot(b.x - a.x, b.y - a.y);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

const SECTORS = 256;
const TURN = Math.PI * 2;

/** Teste de alcance a partir de `o`. As paredes ficam separadas por direção, para cada raio só olhar as do caminho. */
function reachFrom(o: Point, walls: WallSegment[]): (p: Point) => boolean {
  const sectors: WallSegment[][] = Array.from({ length: SECTORS }, () => []);
  const angle = (p: Point) => Math.atan2(p.y - o.y, p.x - o.x);
  for (const w of walls) {
    // A área corre ao longo da própria parede: ela não separa nada.
    if (distToSegment(o, w.a, w.b) < 1e-6) continue;
    const from = angle(w.a);
    let turn = angle(w.b) - from;
    if (turn > Math.PI) turn -= TURN; else if (turn < -Math.PI) turn += TURN;
    const first = Math.floor((Math.min(from, from + turn) / TURN) * SECTORS - 1e-3);
    const last = Math.floor((Math.max(from, from + turn) / TURN) * SECTORS + 1e-3);
    for (let i = first; i <= last; i++) sectors[((i % SECTORS) + SECTORS) % SECTORS].push(w);
  }
  return (p) => {
    const i = Math.floor((angle(p) / TURN) * SECTORS);
    return !sectors[((i % SECTORS) + SECTORS) % SECTORS].some((w) => crossesSegment(o, p, w.a, w.b));
  };
}

function touches(w: WallSegment, r: Rect, pad: number) {
  return Math.max(w.a.x, w.b.x) >= r.x - pad && Math.min(w.a.x, w.b.x) <= r.x + r.width + pad
    && Math.max(w.a.y, w.b.y) >= r.y - pad && Math.min(w.a.y, w.b.y) <= r.y + r.height + pad;
}
