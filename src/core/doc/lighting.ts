import type { GridSystem, Point } from '../grid/GridSystem';
import type { Command } from '../history/History';
import type { MapDocument } from './MapDocument';
import type { MapObject, Token } from './objects';
import { DEFAULT_VISION } from './objects';
import { visibleCells } from './vision';

/**
 * Luz ambiente do mapa. `claro` é o comportamento de sempre; `penumbra` só
 * escurece o desenho; em `escuro` os personagens só enxergam o que está
 * iluminado (ou dentro da visão no escuro deles).
 */
export type Ambient = 'claro' | 'penumbra' | 'escuro';
export const AMBIENTS: readonly { key: Ambient; name: string }[] = [
  { key: 'claro', name: 'Claro' },
  { key: 'penumbra', name: 'Penumbra' },
  { key: 'escuro', name: 'Escuro' },
];

/** Luz presa a um objeto ou carregada por um token. */
export interface LightSpec {
  /** Alcance em células. */
  radius: number;
  /** Cor em #rrggbb. */
  color: string;
  /** Apagada: guarda alcance e cor para acender de novo. */
  off?: boolean;
}

export const MIN_LIGHT_RADIUS = 1;
export const MAX_LIGHT_RADIUS = 30;
export const TORCH_LIGHT: LightSpec = { radius: 6, color: '#ffb46b' };

export const LIGHT_COLORS: readonly { color: string; name: string }[] = [
  { color: '#ffb46b', name: 'Fogo' },
  { color: '#ffe3b8', name: 'Lampião' },
  { color: '#ffffff', name: 'Branca' },
  { color: '#a9c8ff', name: 'Luar' },
  { color: '#8dffb0', name: 'Verde mágico' },
  { color: '#c79bff', name: 'Roxo mágico' },
];

/** Objeto sem desenho, só com a luz (o mestre vê um marcador). */
export const LIGHT_POINT = 'luz';

/** Objetos do catálogo que já nascem acesos. */
const OBJECT_LIGHTS: Record<string, LightSpec> = {
  tocha: TORCH_LIGHT,
  fogueira: { radius: 8, color: '#ff9a4d' },
  lareira: { radius: 7, color: '#ff9a4d' },
  [LIGHT_POINT]: { radius: 6, color: '#ffe3b8' },
};

/** Luz do objeto (a própria ou a padrão do catálogo), acesa ou apagada. */
export function objectLight(o: Pick<MapObject, 'asset' | 'light'>): LightSpec | undefined {
  return o.light ?? OBJECT_LIGHTS[o.asset];
}

export interface LightSource extends Point { radius: number; color: string }

/** Todas as luzes acesas do mapa: objetos e tokens. */
export function mapLights(doc: MapDocument): LightSource[] {
  const out: LightSource[] = [];
  const add = (p: Point, l: LightSpec | undefined) => { if (l && !l.off) out.push({ x: p.x, y: p.y, radius: l.radius, color: l.color }); };
  for (const o of doc.objects.all()) add(o, objectLight(o));
  for (const t of doc.tokens.all()) add(t, t.light);
  return out;
}

/** Luz vinda de um arquivo ou da rede: só valores válidos. */
export function cleanLight(raw: unknown): LightSpec | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const { radius, color, off } = raw as Record<string, unknown>;
  if (typeof radius !== 'number' || !Number.isFinite(radius)) return undefined;
  if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  return { radius: clampRadius(radius), color, ...(off ? { off: true } : {}) };
}

export function clampRadius(n: number) {
  return Math.min(MAX_LIGHT_RADIUS, Math.max(MIN_LIGHT_RADIUS, Math.round(n)));
}

const keyOf = (grid: GridSystem, col: number, row: number) => row * grid.cols + col;

/** Células alcançadas por alguma luz (paredes e portas fechadas bloqueiam). */
export function litCells(doc: MapDocument): Set<number> {
  const walls = doc.walls.all();
  const out = new Set<number>();
  for (const l of mapLights(doc)) for (const c of visibleCells(doc.grid, l, l.radius, walls)) out.add(keyOf(doc.grid, c.col, c.row));
  return out;
}

/**
 * O que os personagens de jogador enxergam agora. No mapa escuro só conta a
 * célula iluminada, a que está dentro da visão no escuro e a do próprio token.
 */
export function cellsSeenByPlayers(doc: MapDocument): Set<number> {
  const { grid } = doc;
  const pcs = doc.tokens.all().filter((t) => t.pc);
  const out = new Set<number>();
  if (!pcs.length) return out;
  const walls = doc.walls.all();
  const lit = doc.ambient.get() === 'escuro' ? litCells(doc) : null;
  for (const t of pcs) {
    const range = Math.max(t.vision ?? DEFAULT_VISION, lit ? t.darkvision ?? 0 : 0);
    const seen = visibleCells(grid, t, range, walls);
    if (!lit) { for (const c of seen) out.add(keyOf(grid, c.col, c.row)); continue; }
    for (const c of [...visibleCells(grid, t, t.darkvision ?? 0, walls), ...seen.filter((c) => lit.has(keyOf(grid, c.col, c.row)))]) out.add(keyOf(grid, c.col, c.row));
  }
  return out;
}

/**
 * Testa se a escuridão esconde um token dos jogadores. Personagens de jogador
 * nunca somem; os outros precisam estar na luz ou na visão no escuro de alguém.
 */
export function darknessHides(doc: MapDocument): (t: Point & Pick<Token, 'pc'>) => boolean {
  if (doc.ambient.get() !== 'escuro') return () => false;
  const shown = litCells(doc);
  const walls = doc.walls.all();
  for (const t of doc.tokens.all()) {
    if (t.pc) for (const c of visibleCells(doc.grid, t, t.darkvision ?? 0, walls)) shown.add(keyOf(doc.grid, c.col, c.row));
  }
  return (t) => {
    if (t.pc) return false;
    const c = doc.grid.worldToCell(t);
    return !!c && !shown.has(keyOf(doc.grid, c.col, c.row));
  };
}

/** Guarda a luz ambiente do documento e avisa quem desenha. */
export class AmbientStore {
  private value: Ambient = 'claro';
  private listeners = new Set<() => void>();
  get(): Ambient { return this.value; }
  set(v: Ambient) {
    this.value = v;
    this.listeners.forEach((fn) => fn());
  }
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }
}

export class AmbientCommand implements Command {
  readonly label = 'Luz do mapa';
  constructor(private store: AmbientStore, private before: Ambient, private after: Ambient) {}
  apply() { this.store.set(this.after); }
  revert() { this.store.set(this.before); }
  isEmpty() { return this.before === this.after; }
}
