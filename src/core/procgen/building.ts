import { objectAsset } from '../doc/objects';
import type { Rng } from './rng';
import type { GenObject, GenResult } from './types';

/**
 * Construções mobiliadas (casa, taverna, capela, depósito).
 *
 * Cada planta é montada em células, com a frente virada para o sul, e só no
 * fim é espelhada, girada e carimbada no mapa. As paredes saem da divisão dos
 * cômodos (toda aresta entre dois cômodos, ou entre um cômodo e a rua), então
 * nunca sobra um buraco.
 */

const WOOD = 12;
const STONE = 4;

export interface Rect { x: number; y: number; w: number; h: number }
export type RoomKind = 'sala' | 'cozinha' | 'quarto' | 'despensa' | 'salao' | 'corredor' | 'capela';
export interface Room extends Rect { kind: RoomKind }
/** Porta numa aresta do grid: horizontal em (x..x+1, y) ou vertical em (x, y..y+1). `len` em células. */
interface Door { x: number; y: number; vertical: boolean; len: number }
/** Objeto em células. */
interface Item { asset: string; x: number; y: number; rot: number; scale: number }

export interface Plan {
  w: number;
  h: number;
  rooms: Room[];
  /** A primeira é a da rua, sempre no lado sul. */
  doors: Door[];
  items: Item[];
  /** Temas das paredes de fora e de dentro. */
  outer: string;
  inner: string;
}

const OUTER = ['madeira', 'tijolo', 'pedra-antiga', 'pedra'] as const;

// ---- plantas

/** Divide o retângulo em `n` cômodos com pelo menos `min` células de lado, sempre cortando o maior. */
function split(rng: Rng, area: Rect, n: number, min = 3): Rect[] {
  const rooms = [area];
  while (rooms.length < n) {
    const i = rooms.map((r, k) => [r.w * r.h, k]).filter(([, k]) => Math.max(rooms[k].w, rooms[k].h) >= min * 2)
      .sort((a, b) => b[0] - a[0])[0]?.[1];
    if (i === undefined) break;
    const r = rooms[i];
    const across = r.w === r.h ? rng.chance(0.5) : r.w > r.h;
    const side = across ? r.w : r.h;
    const lo = Math.max(min, Math.floor(side * 0.38));
    const cut = rng.int(lo, side - lo);
    rooms.splice(i, 1, ...(across
      ? [{ ...r, w: cut }, { ...r, x: r.x + cut, w: r.w - cut }]
      : [{ ...r, h: cut }, { ...r, y: r.y + cut, h: r.h - cut }]));
  }
  return rooms;
}

/** Aresta comum a dois cômodos (null se não se encostam). */
function shared(a: Rect, b: Rect): Door | null {
  const x0 = Math.max(a.x, b.x), x1 = Math.min(a.x + a.w, b.x + b.w);
  const y0 = Math.max(a.y, b.y), y1 = Math.min(a.y + a.h, b.y + b.h);
  if (x1 > x0 && (a.y + a.h === b.y || b.y + b.h === a.y)) return { x: x0, y: Math.max(a.y, b.y), vertical: false, len: x1 - x0 };
  if (y1 > y0 && (a.x + a.w === b.x || b.x + b.w === a.x)) return { x: Math.max(a.x, b.x), y: y0, vertical: true, len: y1 - y0 };
  return null;
}

/** Porta de `len` células num trecho, longe dos cantos quando há espaço. */
function doorOn(rng: Rng, edge: Door, len = 1): Door {
  const pad = edge.len >= len + 2 ? 1 : 0;
  const k = rng.int(pad, Math.max(pad, edge.len - len - pad));
  return { ...edge, x: edge.x + (edge.vertical ? 0 : k), y: edge.y + (edge.vertical ? k : 0), len: Math.min(len, edge.len) };
}

/**
 * Liga os cômodos a partir do primeiro: quem encosta na sala abre para a sala,
 * e só quem não encosta passa por outro cômodo. Devolve o cômodo anterior de cada um.
 */
function connect(rooms: Rect[]): number[] {
  const from = rooms.map(() => -1);
  from[0] = 0;
  const queue = [0];
  while (queue.length) {
    const i = queue.shift()!;
    const next = rooms.map((_, j) => j).filter((j) => from[j] < 0 && shared(rooms[i], rooms[j]))
      .sort((a, b) => rooms[b].w * rooms[b].h - rooms[a].w * rooms[a].h);
    for (const j of next) { from[j] = i; queue.push(j); }
  }
  return from;
}

export function housePlan(rng: Rng, w: number, h: number): Plan {
  const area = w * h;
  const count = area <= 25 ? 1 : area <= 42 ? 2 : area <= 80 ? 3 : area <= 120 ? 4 : area <= 170 ? 5 : 6;
  let rects = split(rng, { x: 0, y: 0, w, h }, count);
  // A sala é o maior cômodo com frente para a rua.
  const front = rects.filter((r) => r.y + r.h === h).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  rects = [front, ...rects.filter((r) => r !== front)];
  // Às vezes falta um canto do fundo e a casa vira um L.
  if (rects.length >= 4 && rng.chance(0.5)) {
    const corner = rects.findIndex((r, i) => i > 0 && r.y === 0 && r.y + r.h < h && (r.x === 0 || r.x + r.w === w) && r.w * r.h < area * 0.3);
    const rest = rects.filter((_, i) => i !== corner);
    if (corner > 0 && connect(rest).every((f) => f >= 0)) rects = rest;
  }
  const from = connect(rects);
  const rooms: Room[] = rects.map((r, i) => ({ ...r, kind: i ? 'quarto' : 'sala' }));
  if (rooms.length >= 3) {
    // Cozinha: ao lado da sala, de preferência a que dá passagem para outro cômodo.
    const beside = rooms.map((_, i) => i).filter((i) => i > 0 && from[i] === 0);
    rooms[beside.find((i) => from.includes(i)) ?? beside[beside.length - 1]].kind = 'cozinha';
  }
  if (rooms.length >= 4) {
    const small = rooms.map((r, i) => ({ r, i })).filter(({ r, i }) => r.kind === 'quarto' && !from.includes(i)).sort((a, b) => a.r.w * a.r.h - b.r.w * b.r.h)[0];
    if (small && rooms.filter((r) => r.kind === 'quarto').length > 1) small.r.kind = 'despensa';
  }
  const doors = [doorOn(rng, { x: front.x, y: h, vertical: false, len: front.w })];
  from.forEach((f, i) => { if (i) doors.push(doorOn(rng, shared(rects[f], rects[i])!)); });
  const plan: Plan = { w, h, rooms, doors, items: [], outer: rng.pick(OUTER), inner: 'madeira' };
  furnish(rng, plan);
  return plan;
}

/** Taverna: salão na frente, cozinha e despensa ao lado e, se couber, quartos ao fundo com um corredor. */
export function tavernPlan(rng: Rng, w: number, h: number): Plan {
  if (w < 10 || h < 7) return housePlan(rng, w, h);
  const rooms: Room[] = [];
  const doors: Door[] = [];
  const inn = w >= 14 && h >= 13;
  const top = inn ? 6 : 0;
  const depth = h - top;
  const side = Math.max(4, Math.min(7, Math.round(w * 0.3)));
  const hall: Room = { x: 0, y: top, w: w - side, h: depth, kind: 'salao' };
  const pantry = depth >= 7 ? Math.max(3, Math.round(depth * 0.35)) : 0;
  const kitchen: Room = { x: w - side, y: top, w: side, h: depth - pantry, kind: 'cozinha' };
  rooms.push(hall, kitchen);
  doors.push(doorOn(rng, { x: 1, y: h, vertical: false, len: hall.w - 4 }, 2));
  // A porta da cozinha fica atrás do balcão.
  doors.push({ x: hall.w, y: top + Math.floor(kitchen.h / 2), vertical: true, len: 1 });
  if (pantry) {
    const store: Room = { x: w - side, y: top + kitchen.h, w: side, h: pantry, kind: 'despensa' };
    rooms.push(store);
    doors.push(doorOn(rng, shared(kitchen, store)!));
  }
  if (inn) {
    const corridor: Room = { x: 0, y: 4, w, h: 2, kind: 'corredor' };
    rooms.push(corridor);
    doors.push({ x: rng.int(1, 2), y: top, vertical: false, len: 1 });
    const n = Math.floor(w / 4);
    for (let i = 0; i < n; i++) {
      const x0 = Math.round((i * w) / n), x1 = Math.round(((i + 1) * w) / n);
      const guest: Room = { x: x0, y: 0, w: x1 - x0, h: 4, kind: 'quarto' };
      rooms.push(guest);
      doors.push(doorOn(rng, shared(guest, corridor)!));
    }
  }
  const plan: Plan = { w, h, rooms, doors, items: [], outer: rng.pick(['pedra-antiga', 'tijolo', 'pedra']), inner: 'madeira' };
  furnish(rng, plan);
  return plan;
}

export function chapelPlan(rng: Rng, w: number, h: number): Plan {
  const plan: Plan = {
    w, h, rooms: [{ x: 0, y: 0, w, h, kind: 'capela' }], items: [], outer: 'pedra', inner: 'pedra',
    doors: [{ x: Math.floor((w - 2) / 2), y: h, vertical: false, len: 2 }],
  };
  furnish(rng, plan);
  return plan;
}

export function shedPlan(rng: Rng, w: number, h: number): Plan {
  const plan: Plan = {
    w, h, rooms: [{ x: 0, y: 0, w, h, kind: 'despensa' }], items: [], outer: 'madeira', inner: 'madeira',
    doors: [doorOn(rng, { x: 0, y: h, vertical: false, len: w }, w >= 4 ? 2 : 1)],
  };
  furnish(rng, plan);
  return plan;
}

// ---- móveis

/** Distância do móvel até a linha da parede (metade da espessura e uma folga). */
const WALL_GAP = 0.2;
type Part = [asset: string, x: number, y: number, rot?: number, scale?: number];

export function itemSize(i: Pick<Item, 'asset' | 'scale' | 'rot'>): { w: number; h: number } {
  const a = objectAsset(i.asset)!;
  const turned = Math.round(i.rot / 90) % 2 !== 0;
  return { w: (turned ? a.h : a.w) * i.scale, h: (turned ? a.w : a.h) * i.scale };
}

export function overlaps(a: Rect, b: Rect, pad = 0) {
  return a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
}

/** Área livre dos dois lados de uma porta. */
export function doorway(d: { x: number; y: number; vertical: boolean; len: number }): Rect {
  return d.vertical ? { x: d.x - 1, y: d.y, w: 2, h: d.len } : { x: d.x, y: d.y - 1, w: d.len, h: 2 };
}

function shuffled<T>(rng: Rng, list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Coloca móveis num cômodo sem sobrepor uns aos outros nem tapar as portas. */
class Furnisher {
  private taken: Rect[];

  constructor(private rng: Rng, readonly room: Room, doors: Door[], private items: Item[]) {
    this.taken = doors.map(doorway);
  }

  block(r: Rect) { this.taken.push(r); }

  private free(r: Rect, pad = 0) {
    const { room } = this;
    return r.x >= room.x + WALL_GAP - 1e-6 && r.y >= room.y + WALL_GAP - 1e-6
      && r.x + r.w <= room.x + room.w - WALL_GAP + 1e-6 && r.y + r.h <= room.y + room.h - WALL_GAP + 1e-6
      && !this.taken.some((t) => overlaps(r, t, pad));
  }

  /** Encosta o móvel numa parede, com as costas para ela. `sides`: 0 norte, 1 leste, 2 sul, 3 oeste. */
  wall(asset: string, { sides = [0, 1, 2, 3], corner = false, scale = 1, front = 0 }: { sides?: number[]; corner?: boolean; scale?: number; front?: number } = {}): boolean {
    const { room, rng } = this;
    for (const side of shuffled(rng, sides)) {
      const item: Item = { asset, x: 0, y: 0, rot: side * 90, scale };
      const { w, h } = itemSize(item);
      const flat = side % 2 === 0;
      const along = (flat ? room.w - w : room.h - h) - WALL_GAP * 2;
      if (along < 0) continue;
      const spots = corner ? shuffled(rng, [0, along]) : shuffled(rng, Array.from({ length: Math.floor(along / 0.25) + 1 }, (_, i) => i * 0.25));
      for (const s of spots) {
        const x = room.x + (flat ? WALL_GAP + s : side === 1 ? room.w - WALL_GAP - w : WALL_GAP);
        const y = room.y + (flat ? (side === 2 ? room.h - WALL_GAP - h : WALL_GAP) : WALL_GAP + s);
        // `front`: espaço livre na frente do móvel, para dar para usar.
        const use = {
          x: side === 1 ? x - front : x, y: side === 2 ? y - front : y,
          w: w + (flat ? 0 : front), h: h + (flat ? front : 0),
        };
        if (!this.free(use)) continue;
        this.items.push({ ...item, x: x + w / 2, y: y + h / 2 });
        this.taken.push({ x, y, w, h });
        return true;
      }
    }
    return false;
  }

  /** Conjunto de móveis (mesa e cadeiras) numa área w × h livre, perto do centro ou em qualquer lugar. */
  group(parts: Part[], w: number, h: number, { centered = false, pad = 0.35, turn = this.rng.chance(0.5) } = {}): boolean {
    const { room, rng } = this;
    for (const t of [turn, !turn]) {
      const gw = t ? h : w, gh = t ? w : h;
      const spots: [number, number][] = [];
      for (let y = WALL_GAP; y + gh <= room.h - WALL_GAP + 1e-6; y += 0.25) for (let x = WALL_GAP; x + gw <= room.w - WALL_GAP + 1e-6; x += 0.25) spots.push([x, y]);
      const off = ([x, y]: [number, number]) => Math.hypot(x + gw / 2 - room.w / 2, y + gh / 2 - room.h / 2);
      const order = centered ? spots.sort((a, b) => off(a) - off(b)) : shuffled(rng, spots);
      const at = order.find(([x, y]) => this.free({ x: room.x + x, y: room.y + y, w: gw, h: gh }, pad));
      if (!at) continue;
      const cx = room.x + at[0] + gw / 2, cy = room.y + at[1] + gh / 2;
      for (const [asset, x, y, rot = 0, scale = 1] of parts) {
        this.items.push({ asset, x: cx + (t ? -y : x), y: cy + (t ? x : y), rot: (rot + (t ? 90 : 0)) % 360, scale });
      }
      this.taken.push({ x: cx - gw / 2, y: cy - gh / 2, w: gw, h: gh });
      return true;
    }
    return false;
  }

  /** Móvel num ponto certo do cômodo (em células a partir do canto). */
  put(asset: string, x: number, y: number, rot = 0, scale = 1): boolean {
    const item: Item = { asset, x: this.room.x + x, y: this.room.y + y, rot, scale };
    const { w, h } = itemSize(item);
    const r = { x: item.x - w / 2, y: item.y - h / 2, w, h };
    if (!this.free(r)) return false;
    this.items.push(item);
    this.taken.push(r);
    return true;
  }
}

const DINING: Part[] = [['mesa', 0, 0, 0, 0.8], ['cadeira', -0.5, -0.9], ['cadeira', 0.5, -0.9], ['cadeira', -0.5, 0.9, 180], ['cadeira', 0.5, 0.9, 180]];
const SMALL_TABLE: Part[] = [['mesa-pequena', 0, 0], ['cadeira', -0.85, 0, 270], ['cadeira', 0.85, 0, 90]];
const LONG_TABLE: Part[] = [['mesa', 0, 0], ['banco', -0.62, -1.05], ['banco', 0.62, -1.05], ['banco', -0.62, 1.05, 180], ['banco', 0.62, 1.05, 180]];

const TAVERN_TABLE: Part[] = [['mesa-pequena', 0, 0], ['banquinho', -0.8, 0], ['banquinho', 0.8, 0]];

function roundTable(rng: Rng): Part[] {
  const n = rng.int(2, 4), a0 = rng.next() * Math.PI * 2;
  const stools = Array.from({ length: n }, (_, i): Part => {
    const a = a0 + (i * Math.PI * 2) / n;
    return ['banquinho', Math.cos(a) * 0.93, Math.sin(a) * 0.93];
  });
  return [['mesa-redonda', 0, 0], ...stools];
}

function furnish(rng: Rng, plan: Plan) {
  const kitchen = plan.rooms.some((r) => r.kind === 'cozinha');
  let beds = 0;
  for (const room of plan.rooms) {
    const f = new Furnisher(rng, room, plan.doors, plan.items);
    const area = room.w * room.h;
    if (room.kind === 'sala') {
      f.wall('lareira', { front: 0.8 }) || f.wall('lareira', { scale: 0.7, front: 0.4 });
      if (plan.rooms.length === 1) f.wall('cama', { corner: true });
      const rug = area >= 30 && rng.chance(0.7);
      const parts: Part[] = rug ? [['tapete', 0, 0], ...DINING] : DINING;
      (area >= 20 && f.group(parts, 2.7, 2.6, { centered: true })) || f.group(SMALL_TABLE, 2.4, 0.9, { centered: true, pad: 0.2 });
      f.wall('estante', { front: 0.5 });
      if (area >= 16) f.wall('comoda', { front: 0.4 });
      if (!kitchen) { f.wall('barril', { corner: true, scale: 0.8 }); f.wall('cesto'); }
      f.wall('vaso', { corner: true });
      if (area >= 40) { f.wall('banco', { front: 0.3 }); f.wall('estante', { front: 0.5 }); }
    } else if (room.kind === 'cozinha') {
      f.wall('lareira', { scale: 0.9, front: 0.6 }) || f.wall('lareira', { scale: 0.65, front: 0.4 });
      if (area >= 14) f.group([['mesa-pequena', 0, 0, 0, 1.1]], 1.35, 0.85, { centered: true, pad: 0.5 });
      f.wall('mesa-pequena', { front: 0.4 });
      f.wall('barril', { corner: true, scale: 0.85 });
      f.wall('comoda', { front: 0.3 });
      f.wall('balde'); f.wall('cesto');
      if (area >= 18) { f.wall('caixote'); f.wall('barril', { scale: 0.85 }); f.wall('vaso'); }
    } else if (room.kind === 'quarto') {
      // O primeiro quarto é o do casal; os outros, de solteiro, com duas camas se couber.
      const double = beds++ === 0 && area >= 12 && f.wall('cama-casal', { front: 0.3 });
      if (!double && (f.wall('cama', { corner: true }) || f.wall('cama')) && area >= 16 && rng.chance(0.6)) f.wall('cama', { corner: true });
      f.wall(rng.chance(0.3) ? 'bau-ferro' : 'bau', { scale: 0.85, front: 0.2 });
      f.wall('comoda', { front: 0.3 });
      if (area >= 16) { f.wall('estante', { front: 0.4 }); f.wall('vaso', { corner: true }); }
      if (rng.chance(0.5)) f.wall('banquinho');
    } else if (room.kind === 'despensa') {
      const goods = ['barril', 'barril', 'caixote', 'caixote-longo', 'cesto', 'barril', 'balde', 'caixote'];
      for (const g of goods.slice(0, Math.max(3, Math.min(goods.length, Math.round(area / 2.2))))) f.wall(g, { scale: g === 'barril' ? 0.9 : 1 });
      if (area >= 9 && rng.chance(0.5)) f.wall('bau-ferro');
      if (area >= 24) for (let k = 0; k < area / 12; k++) f.group([['caixote', 0, -0.32], ['caixote', 0, 0.32], ['barril', 1.1, 0]], 2.4, 1.3);
    } else if (room.kind === 'corredor') {
      f.wall('comoda', { sides: [2] });
      if (room.w >= 12) f.wall('vaso', { corner: true });
    } else if (room.kind === 'capela') {
      f.put('estatua', room.w / 2, 1.1);
      f.put('mesa-pequena', room.w / 2, 2.4);
      for (const x of [0.55, room.w - 0.55]) f.put('tocha', x, 0.95, 0, 0.9);
      f.block({ x: room.x + room.w / 2 - 0.5, y: room.y, w: 1, h: room.h });
      for (let y = 3.7; y <= room.h - 1.4; y += 1.1) for (const s of [-1, 1]) f.put('banco', room.w / 2 + s * (room.w / 4 + 0.15), y, 180, Math.min(1.5, (room.w / 2 - 0.8) / 1.2));
    } else {
      hall(rng, f);
    }
  }
}

/** Salão da taverna: balcão na frente da porta da cozinha (lado leste), lareira e mesas. */
function hall(rng: Rng, f: Furnisher) {
  const { room } = f;
  const n = Math.max(1, Math.min(3, Math.floor((room.h - 2) / 2)));
  const x = room.w - 2;
  for (let i = 0; i < n; i++) {
    const y = 0.25 + 1 + i * 2;
    f.put('balcao', x, y, 90);
    for (const dy of [-0.5, 0.5]) f.put('banquinho', x - 0.8, y + dy);
  }
  // Atrás do balcão: estante e barris, sem fechar a passagem de quem serve.
  f.wall('estante', { sides: [1] });
  f.wall('barril', { sides: [1], scale: 0.8 });
  f.wall('barril', { sides: [1], scale: 0.8 });
  f.block({ x: room.x + x - 1.3, y: room.y, w: 3.3, h: n * 2 + 1 });
  f.wall('lareira', { sides: [0, 3], front: 0.8 });
  for (const k of [0.2, 0.55]) f.put('tocha', room.w * k, 0.85);
  const tables = Math.max(1, Math.round((room.w * room.h) / 13));
  for (let k = 0; k < tables; k++) {
    if (k % 3 === 0 && f.group(LONG_TABLE, 2.7, 2.7)) continue;
    if (!f.group(roundTable(rng), 2.4, 2.4) && !f.group(TAVERN_TABLE, 2.2, 0.9)) break;
  }
  f.wall('barril', { corner: true, scale: 0.9 });
  f.wall('vaso', { corner: true });
}

// ---- da planta ao mapa

/** Construção já posicionada no mapa, em células. */
export interface Placed extends Rect {
  /** Meio da porta da rua e a direção para fora. */
  door: { x: number; y: number };
  out: { x: number; y: number };
}

/**
 * Carimba a planta no resultado com o canto em (x, y). `turn` gira em passos de
 * 90° no sentido horário: a frente vai de sul (0) para oeste, norte e leste.
 */
export function stamp(out: GenResult, cols: number, cell: number, plan: Plan, x: number, y: number, turn: number, mirror = false): Placed {
  const { w, h } = plan;
  const at = (px: number, py: number) => {
    const mx = mirror ? w - px : px;
    const [a, b] = [[mx, py], [h - py, mx], [w - mx, h - py], [py, w - mx]][turn];
    return { x: x + a, y: y + b };
  };
  // Dono de cada célula da planta (-1 = fora).
  const owner = new Int16Array(w * h).fill(-1);
  plan.rooms.forEach((r, i) => { for (let cy = r.y; cy < r.y + r.h; cy++) for (let cx = r.x; cx < r.x + r.w; cx++) owner[cy * w + cx] = i; });
  const own = (cx: number, cy: number) => (cx < 0 || cy < 0 || cx >= w || cy >= h ? -1 : owner[cy * w + cx]);
  for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) {
    const room = plan.rooms[own(cx, cy)];
    if (!room) continue;
    const p = at(cx + 0.5, cy + 0.5);
    out.terrain[Math.floor(p.y) * cols + Math.floor(p.x)] = room.kind === 'cozinha' || room.kind === 'despensa' || room.kind === 'capela' ? STONE : WOOD;
  }

  const isDoor = (cx: number, cy: number, vertical: boolean) => plan.doors.some((d) => d.vertical === vertical
    && (vertical ? d.x === cx && cy >= d.y && cy < d.y + d.len : d.y === cy && cx >= d.x && cx < d.x + d.len));
  const segment = (x0: number, y0: number, x1: number, y1: number, kind: 'wall' | 'door', style?: string) => {
    const a = at(x0, y0), b = at(x1, y1);
    out.walls.push({ a: { x: a.x * cell, y: a.y * cell }, b: { x: b.x * cell, y: b.y * cell }, kind, ...(style && style !== 'pedra' ? { style } : {}) });
  };
  // Paredes: trechos seguidos do mesmo tema viram um segmento só.
  const run = (vertical: boolean) => {
    const lines = vertical ? w : h, steps = vertical ? h : w;
    for (let line = 0; line <= lines; line++) {
      let start = 0, style: string | null = null;
      for (let s = 0; s <= steps; s++) {
        const [cx, cy] = vertical ? [line, s] : [s, line];
        const a = vertical ? own(cx - 1, cy) : own(cx, cy - 1), b = own(cx, cy);
        const here = s < steps && a !== b && !isDoor(cx, cy, vertical) ? (a < 0 || b < 0 ? plan.outer : plan.inner) : null;
        if (here === style) continue;
        if (style) { if (vertical) segment(line, start, line, s, 'wall', style); else segment(start, line, s, line, 'wall', style); }
        start = s;
        style = here;
      }
    }
  };
  run(false);
  run(true);
  for (const d of plan.doors) segment(d.x, d.y, d.x + (d.vertical ? 0 : d.len), d.y + (d.vertical ? d.len : 0), 'door');

  for (const i of plan.items) {
    const p = at(i.x, i.y);
    const rot = ((mirror ? -i.rot : i.rot) + turn * 90 + 360) % 360;
    out.objects.push({ asset: i.asset, x: p.x * cell, y: p.y * cell, rot, scale: i.scale } satisfies GenObject);
  }
  const front = plan.doors[0];
  return {
    x, y, w: turn % 2 ? h : w, h: turn % 2 ? w : h,
    door: at(front.x + front.len / 2, front.y),
    out: [{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: 0 }][turn],
  };
}
