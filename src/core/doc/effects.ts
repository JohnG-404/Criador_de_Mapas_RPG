import type { Cell, GridSystem, Point } from '../grid/GridSystem';
import type { Command } from '../history/History';
import { FOG_HIDDEN, type MapDocument } from './MapDocument';
import { darknessHides } from './lighting';
import { objectAsset, type MapObject, type Token } from './objects';
import { crossesSegment, type WallSegment } from './walls';

/**
 * Efeitos animados do mapa: clima (chuva e névoa), água em movimento e brilho
 * de magia. São só visuais: não mudam a visão dos personagens nem a névoa de
 * guerra, que é desenhada por cima deles.
 */

/** 0 = sem, 1 = fraca, 2 = forte. */
export type Strength = 0 | 1 | 2;

export interface Weather {
  rain: Strength;
  /** Névoa do clima (não confundir com a névoa de guerra). */
  mist: Strength;
  /** Chuva e névoa também dentro de salas fechadas. */
  indoors: boolean;
  /** Água parada, como nas versões antigas. */
  stillWater: boolean;
}

export const CLEAR_WEATHER: Readonly<Weather> = { rain: 0, mist: 0, indoors: false, stillWater: false };

const isStrength = (v: unknown): v is Strength => v === 0 || v === 1 || v === 2;

/** Clima vindo de um arquivo ou da rede: só valores válidos. */
export function cleanWeather(raw: unknown): Weather {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    rain: isStrength(r.rain) ? r.rain : 0,
    mist: isStrength(r.mist) ? r.mist : 0,
    indoors: r.indoors === true,
    stillWater: r.stillWater === true,
  };
}

export function sameWeather(a: Weather, b: Weather) {
  return a.rain === b.rain && a.mist === b.mist && a.indoors === b.indoors && a.stillWater === b.stillWater;
}

/** Guarda o clima do documento e avisa quem desenha. */
export class WeatherStore {
  private value: Weather = { ...CLEAR_WEATHER };
  private listeners = new Set<() => void>();
  get(): Weather { return this.value; }
  set(v: Weather) {
    this.value = v;
    this.listeners.forEach((fn) => fn());
  }
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}

export class WeatherCommand implements Command {
  readonly label = 'Clima do mapa';
  constructor(private store: WeatherStore, private before: Weather, private after: Weather) {}
  apply() { this.store.set(this.after); }
  revert() { this.store.set(this.before); }
  isEmpty() { return sameWeather(this.before, this.after); }
}

// ---- brilho de magia

/** Brilho mágico preso a um objeto ou token. */
export interface GlowSpec {
  /** Raio em células. */
  radius: number;
  /** Cor em #rrggbb. */
  color: string;
  /** Apagado: guarda raio e cor para acender de novo. */
  off?: boolean;
}

export const MIN_GLOW_RADIUS = 1;
export const MAX_GLOW_RADIUS = 10;
export const GLOW_COLORS: readonly { color: string; name: string }[] = [
  { color: '#5ab8ff', name: 'Azul arcano' },
  { color: '#b06bff', name: 'Roxo' },
  { color: '#4dff9a', name: 'Verde' },
  { color: '#ffc94d', name: 'Dourado' },
  { color: '#ff5a4d', name: 'Vermelho' },
  { color: '#eef6ff', name: 'Branco' },
];

/** Objeto que a ferramenta Efeitos põe no chão. */
export const MAGIC_CIRCLE = 'circulo-magico';
/** Objetos do catálogo que já nascem brilhando. */
const OBJECT_GLOWS: Record<string, GlowSpec> = { [MAGIC_CIRCLE]: { radius: 2, color: GLOW_COLORS[0].color } };

export function clampGlowRadius(n: number) {
  return Math.min(MAX_GLOW_RADIUS, Math.max(MIN_GLOW_RADIUS, Math.round(n)));
}

/** Brilho do objeto (o próprio ou o padrão do catálogo), aceso ou apagado. */
export function objectGlow(o: Pick<MapObject, 'asset' | 'glow'>): GlowSpec | undefined {
  return o.glow ?? OBJECT_GLOWS[o.asset];
}

/** Raio inicial que passa um pouco da borda do objeto ou token. */
export function defaultGlow(item: MapObject | Token): GlowSpec {
  const a = 'asset' in item ? objectAsset(item.asset) : undefined;
  const size = 'asset' in item ? Math.max(a?.w ?? 1, a?.h ?? 1) * item.scale : item.size;
  return { radius: clampGlowRadius(size / 2 + 0.6), color: GLOW_COLORS[0].color };
}

/** Brilho vindo de um arquivo ou da rede: só valores válidos. */
export function cleanGlow(raw: unknown): GlowSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { radius, color, off } = raw as Record<string, unknown>;
  if (typeof radius !== 'number' || !Number.isFinite(radius)) return undefined;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  return { radius: clampGlowRadius(radius), color, ...(off ? { off: true } : {}) };
}

/**
 * Semente (0 a 1) do desenho de um brilho. Sai do id: dois brilhos lado a lado
 * não pulsam juntos, e o mesmo brilho é igual em todas as telas.
 */
export function glowSeed(id: string) {
  let seed = 0;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
  return seed / 997;
}

export interface GlowSource extends Point { id: string; radius: number; color: string }

/**
 * Brilhos acesos do mapa. Para os jogadores saem os de quem está escondido
 * pela névoa de guerra ou pela escuridão: o clarão passa da célula do dono e
 * denunciaria um inimigo escondido.
 */
export function mapGlows(doc: MapDocument, forPlayers = false): GlowSource[] {
  const out: GlowSource[] = [];
  const add = (item: Point & { id: string }, g: GlowSpec | undefined) => {
    if (!g || g.off) return;
    if (forPlayers) {
      const c = doc.grid.worldToCell(item);
      if (c && doc.fog.get(c.col, c.row) === FOG_HIDDEN) return;
    }
    out.push({ id: item.id, x: item.x, y: item.y, radius: g.radius, color: g.color });
  };
  for (const o of doc.objects.all()) add(o, objectGlow(o));
  const tokens = doc.tokens.all().filter((t) => t.glow && !t.glow.off);
  if (!tokens.length) return out;
  const inDark = forPlayers ? darknessHides(doc) : () => false;
  for (const t of tokens) if (!inDark(t)) add(t, t.glow);
  return out;
}

// ---- salas fechadas

/**
 * Células dentro de salas fechadas por paredes e portas (abertas ou não), onde
 * a chuva não cai: as que não se alcança vindo da borda do mapa. Devolve null
 * se não houver nenhuma.
 */
export function shelteredCells(grid: GridSystem, walls: WallSegment[]): Uint8Array | null {
  if (walls.length < 3) return null;
  const { cols, rows, cellSize } = grid;
  const at = (c: Cell) => c.row * cols + c.col;
  // Só as células encostadas numa parede precisam testar o cruzamento.
  const near = new Map<number, WallSegment[]>();
  for (const w of walls) {
    const range = grid.cellRangeInRect({
      x: Math.min(w.a.x, w.b.x) - cellSize / 2, y: Math.min(w.a.y, w.b.y) - cellSize / 2,
      width: Math.abs(w.a.x - w.b.x) + cellSize, height: Math.abs(w.a.y - w.b.y) + cellSize,
    });
    if (!range) continue;
    for (let row = range.minRow; row <= range.maxRow; row++) {
      for (let col = range.minCol; col <= range.maxCol; col++) {
        const i = at({ col, row });
        const list = near.get(i);
        if (list) list.push(w); else near.set(i, [w]);
      }
    }
  }
  const blocked = (i: number, p: Point, q: Point) => !!near.get(i)?.some((w) => crossesSegment(p, q, w.a, w.b));
  const open = new Uint8Array(cols * rows);
  const queue: number[] = [];
  const visit = (i: number) => { if (!open[i]) { open[i] = 1; queue.push(i); } };
  // Entradas: células da borda sem parede do lado de fora.
  const edge = (col: number, row: number) => {
    const i = at({ col, row });
    if (open[i]) return;
    const c = grid.cellToWorld({ col, row });
    const poly = grid.cellPolygon({ col, row });
    const out = poly.some((v, k) => {
      const n = poly[(k + 1) % poly.length];
      const q = { x: v.x + n.x - c.x, y: v.y + n.y - c.y };
      return !grid.worldToCell(q) && !blocked(i, c, q);
    });
    if (out) visit(i);
  };
  for (let col = 0; col < cols; col++) { edge(col, 0); edge(col, rows - 1); }
  for (let row = 0; row < rows; row++) { edge(0, row); edge(cols - 1, row); }
  while (queue.length) {
    const i = queue.pop()!;
    const cell = { col: i % cols, row: Math.floor(i / cols) };
    const c = near.has(i) ? grid.cellToWorld(cell) : null;
    for (const n of grid.neighbors(cell)) {
      const j = at(n);
      if (open[j] || (c && blocked(i, c, grid.cellToWorld(n)))) continue;
      visit(j);
    }
  }
  let any = false;
  const out = open.map((v) => { if (!v) any = true; return v ? 0 : 1; });
  return any ? out : null;
}
