import { decodeLayer, encodeLayer, fromBase64, toBase64, type MapFile } from '../core/doc/serialize';

/**
 * O que mudou entre duas versões do mapa que os jogadores recebem. As duas versões já
 * passaram por `forPlayers`: o que está escondido não entra na conta, e um inimigo que
 * some na névoa sai daqui como item apagado.
 */
export interface MapPatch {
  /** Campos trocados inteiros (nome, luz, clima, iniciativa...). */
  set?: Record<string, unknown>;
  /** Campos que deixaram de existir. */
  unset?: string[];
  /** Listas de itens com id: os novos ou alterados, e os apagados. */
  items?: Record<string, { put?: Item[]; del?: string[] }>;
  /** Camadas de células: só as células que mudaram (ver diffCells). */
  cells?: Record<string, string>;
}

interface Item { id: string }
type Fields = Record<string, unknown>;

/** Campos do mapa que são camadas de células comprimidas. */
const LAYERS = ['terrain', 'fog', 'elevation'];
/** Em `cells`, as células de uma camada de terreno criada pelo mestre. */
const SHEET = 'sheet:';

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Os dois são versões do mesmo mapa, com o mesmo grid? Se não, só mandando inteiro. */
export function canDiff(before: MapFile, after: MapFile): boolean {
  const a = before.options, b = after.options;
  return before.id === after.id && a.gridKind === b.gridKind && a.cols === b.cols && a.rows === b.rows;
}

export function diffMap(before: MapFile, after: MapFile): MapPatch {
  const a = before as unknown as Fields, b = after as unknown as Fields;
  const size = after.options.cols * after.options.rows;
  const set: Fields = {}, items: NonNullable<MapPatch['items']> = {}, cells: Record<string, string> = {};
  for (const key of Object.keys(b)) {
    const x = a[key], y = b[key];
    if (y === undefined || same(x, y)) continue;
    if (LAYERS.includes(key) && typeof x === 'string' && typeof y === 'string') {
      cells[key] = diffCells(decodeLayer(x, size), decodeLayer(y, size));
      continue;
    }
    const list = isItems(x) && isItems(y) ? diffItems(x, y) : null;
    if (!list) { set[key] = y; continue; }
    if (key === 'sheets') list.put = list.put.filter((s) => !diffSheet(x as Item[], s, size, cells));
    if (list.put.length || list.del.length) items[key] = { ...(list.put.length ? { put: list.put } : {}), ...(list.del.length ? { del: list.del } : {}) };
  }
  const unset = Object.keys(a).filter((key) => a[key] !== undefined && b[key] === undefined);
  return {
    ...(Object.keys(set).length ? { set } : {}),
    ...(unset.length ? { unset } : {}),
    ...(Object.keys(items).length ? { items } : {}),
    ...(Object.keys(cells).length ? { cells } : {}),
  };
}

/** Aplica as mudanças sem alterar `before`. Lança um erro se elas não servirem para este mapa. */
export function applyPatch(before: MapFile, patch: MapPatch): MapFile {
  const out: Fields = { ...before, ...patch.set };
  const size = before.options.cols * before.options.rows;
  for (const key of patch.unset ?? []) delete out[key];
  for (const [key, change] of Object.entries(patch.items ?? {})) {
    const list = out[key];
    if (!isItems(list)) throw new Error(`Mudança em uma lista que não existe: ${key}`);
    const byId = new Map(list.map((it) => [it.id, it]));
    for (const id of change.del ?? []) byId.delete(id);
    for (const it of change.put ?? []) byId.set(it.id, it);
    out[key] = [...byId.values()];
  }
  for (const [key, delta] of Object.entries(patch.cells ?? {})) {
    if (key.startsWith(SHEET)) {
      const id = key.slice(SHEET.length);
      out.sheets = (out.sheets as (Item & { cells?: string })[]).map((s) => (s.id === id ? { ...s, cells: applyCells(s.cells, delta, size) } : s));
    } else out[key] = applyCells(out[key], delta, size);
  }
  return out as unknown as MapFile;
}

function isItems(v: unknown): v is Item[] {
  return Array.isArray(v) && v.every((it) => typeof it?.id === 'string') && new Set(v.map((it) => it.id)).size === v.length;
}

/** Null se só mandando a lista inteira: a ordem (que é a de desenho) mudou. */
function diffItems(before: Item[], after: Item[]): { put: Item[]; del: string[] } | null {
  const old = new Map(before.map((it) => [it.id, it]));
  const ids = new Set(after.map((it) => it.id));
  const del = before.filter((it) => !ids.has(it.id)).map((it) => it.id);
  // Quem aplica mantém o lugar dos que já existiam e põe os novos no fim.
  const order = [...before.filter((it) => ids.has(it.id)), ...after.filter((it) => !old.has(it.id))];
  if (order.some((it, i) => it.id !== after[i].id)) return null;
  return { put: after.filter((it) => !same(old.get(it.id), it)), del };
}

/** Camada de terreno do mestre em que só as células mudaram: vai como as outras camadas. */
function diffSheet(before: Item[], sheet: Item & { cells?: string }, size: number, cells: Record<string, string>): boolean {
  const old = before.find((s) => s.id === sheet.id) as typeof sheet | undefined;
  if (typeof old?.cells !== 'string' || typeof sheet.cells !== 'string' || !same({ ...old, cells: '' }, { ...sheet, cells: '' })) return false;
  cells[SHEET + sheet.id] = diffCells(decodeLayer(old.cells, size), decodeLayer(sheet.cells, size));
  return true;
}

/** Trechos alterados, em base64: quantas células pular, quantas pintar (os dois em varint) e o valor. */
export function diffCells(before: Uint8Array, after: Uint8Array): string {
  const out: number[] = [];
  const varint = (n: number) => { while (n >= 0x80) { out.push((n & 0x7f) | 0x80); n >>>= 7; } out.push(n); };
  let done = 0;
  for (let i = 0; i < after.length;) {
    if (before[i] === after[i]) { i++; continue; }
    const from = i, v = after[i];
    while (i < after.length && after[i] === v && before[i] !== v) i++;
    varint(from - done);
    varint(i - from);
    out.push(v);
    done = i;
  }
  return toBase64(Uint8Array.from(out));
}

function applyCells(layer: unknown, delta: string, size: number): string {
  if (typeof layer !== 'string') throw new Error('Mudança em uma camada que não existe.');
  const cells = decodeLayer(layer, size);
  const bytes = fromBase64(delta);
  let i = 0, at = 0;
  const byte = () => { if (i >= bytes.length) throw new Error('Mudança corrompida.'); return bytes[i++]; };
  const varint = () => {
    for (let n = 0, scale = 1; ; scale *= 0x80) {
      const b = byte();
      n += (b & 0x7f) * scale;
      if (b < 0x80) return n;
    }
  };
  while (i < bytes.length) {
    const from = at + varint();
    at = from + varint();
    if (at > size) throw new Error('Mudança corrompida.');
    cells.fill(byte(), from, at);
  }
  return encodeLayer(cells);
}
