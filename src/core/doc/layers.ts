import type { Command } from '../history/History';
import { newId } from './ItemLayer';
import { TerrainLayer } from './TerrainLayer';
import { EMPTY } from './terrain';

/** O que uma camada livre guarda: objetos ou terreno. */
export type SheetKind = 'objects' | 'terrain';

/**
 * Camada de objetos ou de terreno. As duas básicas ("Objetos" e "Terreno",
 * com o id igual ao tipo) existem em todo mapa; as outras são criadas pelo mestre.
 */
export interface Sheet {
  id: string;
  kind: SheetKind;
  name: string;
  /** 0 (invisível) a 1. Vale também para os jogadores e nas exportações. */
  opacity: number;
}

export const SHEET_KINDS: SheetKind[] = ['objects', 'terrain'];
/** Limite de camadas criadas por mapa (cada uma de terreno é desenhada à parte). */
export const MAX_FREE_SHEETS = 20;
export const MAX_SHEET_NAME = 40;
/** A partir desta opacidade o terreno de uma camada conta como o chão (nome na barra e água na vista 3D). */
const SOLID = 0.5;

export const BASE_SHEETS: readonly Sheet[] = [
  { id: 'terrain', kind: 'terrain', name: 'Terreno', opacity: 1 },
  { id: 'objects', kind: 'objects', name: 'Objetos', opacity: 1 },
];

export const isBaseSheet = (id: string) => id === 'objects' || id === 'terrain';
export const newSheetId = () => newId('k-');
const validSheetId = (v: unknown): v is string => typeof v === 'string' && /^k-[\w-]{1,40}$/.test(v);

export const cleanSheetName = (v: string) => v.replace(/\s+/g, ' ').trim().slice(0, MAX_SHEET_NAME).trim();
export const clampOpacity = (v: number) => Math.min(1, Math.max(0, Math.round(v * 100) / 100));

/** "Nova camada", depois "Nova camada 2"... */
export function freeSheetName(list: readonly Sheet[]) {
  const used = new Set(list.map((s) => s.name));
  for (let i = 1; ; i++) {
    const name = i === 1 ? 'Nova camada' : `Nova camada ${i}`;
    if (!used.has(name)) return name;
  }
}

/**
 * Sobe (+1) ou desce (-1) uma camada entre as do mesmo tipo. O Terreno básico
 * fica sempre no fundo. Devolve a mesma lista se não há para onde ir.
 */
export function moveSheet(list: readonly Sheet[], id: string, delta: 1 | -1): readonly Sheet[] {
  const i = list.findIndex((s) => s.id === id);
  if (i < 0 || id === 'terrain') return list;
  let j = i + delta;
  while (list[j] && list[j].kind !== list[i].kind) j += delta;
  if (!list[j] || list[j].id === 'terrain') return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Camadas vindas de um arquivo ou da rede, sempre com as duas básicas. */
export function cleanSheets(raw: unknown): Sheet[] {
  const out: Sheet[] = [];
  const seen = new Set<string>();
  let free = 0;
  for (const r of Array.isArray(raw) ? raw : []) {
    const base = BASE_SHEETS.find((b) => b.id === r?.id);
    const kind: SheetKind | undefined = base?.kind ?? SHEET_KINDS.find((k) => k === r?.kind);
    if (!kind || (!base && !validSheetId(r.id)) || seen.has(r.id)) continue;
    if (!base && ++free > MAX_FREE_SHEETS) continue;
    seen.add(r.id);
    out.push({
      id: r.id, kind,
      name: base?.name ?? ((typeof r.name === 'string' && cleanSheetName(r.name)) || 'Camada'),
      opacity: typeof r.opacity === 'number' && Number.isFinite(r.opacity) ? clampOpacity(r.opacity) : 1,
    });
  }
  const floor = out.find((s) => s.id === 'terrain') ?? { ...BASE_SHEETS[0] };
  const rest = out.filter((s) => s !== floor);
  if (!seen.has('objects')) rest.unshift({ ...BASE_SHEETS[1] });
  return [floor, ...rest];
}

const sameSheets = (a: readonly Sheet[], b: readonly Sheet[]) =>
  a.length === b.length && a.every((s, i) => s.id === b[i].id && s.name === b[i].name && s.opacity === b[i].opacity);

/** As camadas de objetos e de terreno do mapa, de baixo para cima. */
export class SheetStore {
  private list: readonly Sheet[] = BASE_SHEETS;
  private terrains = new Map<string, TerrainLayer>();
  private listeners = new Set<() => void>();
  private terrainListeners = new Set<() => void>();

  constructor(private base: TerrainLayer) {}

  all(): readonly Sheet[] { return this.list; }
  ofKind(kind: SheetKind) { return this.list.filter((s) => s.kind === kind); }
  get(id: string) { return this.list.find((s) => s.id === id); }
  /** Só as duas básicas, como num mapa novo? */
  get plain() { return sameSheets(this.list, BASE_SHEETS); }

  set(list: readonly Sheet[]) {
    this.list = list;
    this.listeners.forEach((fn) => fn());
  }

  /**
   * Terreno de uma camada. O de uma camada apagada continua guardado, para o
   * desfazer trazê-la de volta com o que estava pintado.
   */
  terrain(id: string): TerrainLayer {
    if (id === 'terrain') return this.base;
    let t = this.terrains.get(id);
    if (!t) {
      t = new TerrainLayer(this.base.cols, this.base.rows, EMPTY);
      t.onChange(() => this.terrainListeners.forEach((fn) => fn()));
      this.terrains.set(id, t);
    }
    return t;
  }

  /**
   * Terreno das camadas criadas que cobre a célula (EMPTY = o Terreno básico está à vista).
   * Com `shown`, só conta as camadas que ele aceita.
   */
  coverAt(col: number, row: number, shown?: (id: string) => boolean): number {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i];
      if (s.kind !== 'terrain' || s.id === 'terrain' || s.opacity < SOLID || (shown && !shown(s.id))) continue;
      const v = this.terrains.get(s.id)?.get(col, row);
      if (v) return v;
    }
    return EMPTY;
  }

  /** A lista mudou (camada nova, apagada, renomeada, ordem ou opacidade). */
  onChange(fn: () => void) {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  }

  /** Pintaram numa camada de terreno criada pelo mestre. */
  onTerrainChange(fn: () => void) {
    this.terrainListeners.add(fn);
    return () => { this.terrainListeners.delete(fn); };
  }
}

export class SheetsCommand implements Command {
  constructor(readonly label: string, private store: SheetStore, private before: readonly Sheet[], private after: readonly Sheet[]) {}
  apply() { this.store.set(this.after); }
  revert() { this.store.set(this.before); }
  isEmpty() { return sameSheets(this.before, this.after); }
}

/** Camada em que o objeto está (a básica, se a dele não existe mais). */
export function sheetOf(store: SheetStore, o: { sheet?: string }): string {
  return o.sheet && store.get(o.sheet)?.kind === 'objects' ? o.sheet : 'objects';
}
