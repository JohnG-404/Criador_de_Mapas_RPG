import { objectAsset } from '../doc/objects';
import { pathFromStroke, pathShape, type MapPath } from '../doc/paths';
import { chapelPlan, housePlan, overlaps, shedPlan, stamp, tavernPlan, type Placed, type Plan, type Rect } from './building';
import { createNoise } from './noise';
import { createRng, type Rng } from './rng';
import type { GenParams, GenResult } from './types';

const GRASS = 1;
const DIRT = 2;
const GRAVEL = 8;
const FOREST = 9;
const PAVING = 10;
const TRAIL = 21;

interface P { x: number; y: number }

/** Guarda coisas por região do mapa, para procurar só na vizinhança (mapas chegam a 1000 × 1000). */
class Buckets<T> {
  private static readonly SIZE = 4;
  private cells = new Map<number, T[]>();

  private keys(r: Rect, pad: number): number[] {
    const k = (v: number) => Math.floor(v / Buckets.SIZE);
    const out: number[] = [];
    for (let y = k(r.y - pad); y <= k(r.y + r.h + pad); y++) for (let x = k(r.x - pad); x <= k(r.x + r.w + pad); x++) out.push((y + 500) * 10_000 + x + 500);
    return out;
  }

  add(item: T, r: Rect) {
    for (const k of this.keys(r, 0)) { const list = this.cells.get(k); if (list) list.push(item); else this.cells.set(k, [item]); }
  }

  some(r: Rect, pad: number, test: (item: T) => boolean) {
    return this.keys(r, pad).some((k) => this.cells.get(k)?.some(test));
  }
}

/** Distância da porta em que um caminho começa: a ponta arredondada não pode entrar na casa. */
const doorstep = (width: number) => width / 2 + 0.25;

/** Terreno em volta das construções: guarda o que já está ocupado. Tudo em células. */
class Site {
  readonly out: GenResult & { paths: Omit<MapPath, 'id'>[] };
  readonly placed: Placed[] = [];
  private taken = new Buckets<Rect>();
  /** Amostras das ruas [x, y, raio]. */
  private road = new Buckets<[number, number, number]>();

  constructor(readonly p: GenParams, readonly rng: Rng) {
    this.out = { terrain: new Uint8Array(p.cols * p.rows).fill(GRASS), walls: [], objects: [], paths: [] };
  }

  inside(r: Rect, margin = 0) {
    return r.x >= margin && r.y >= margin && r.x + r.w <= this.p.cols - margin && r.y + r.h <= this.p.rows - margin;
  }

  onRoad(r: Rect, pad = 0) {
    return this.road.some(r, pad, ([x, y, k]) => {
      const dx = Math.max(r.x - x, 0, x - r.x - r.w), dy = Math.max(r.y - y, 0, y - r.y - r.h);
      return dx * dx + dy * dy < (k + pad) ** 2;
    });
  }

  free(r: Rect, pad = 0, roadPad = pad) {
    return this.inside(r) && !this.hits(r, pad) && !this.onRoad(r, roadPad);
  }

  hits(r: Rect, pad: number) { return this.taken.some(r, pad, (t) => overlaps(r, t, pad)); }

  block(r: Rect) { this.taken.add(r, r); }

  /** Rua suave passando pelos pontos. */
  path(points: P[], terrain: number, w0: number, w1 = w0): MapPath | null {
    const s = this.p.cellSize;
    const made = pathFromStroke(points.map((q) => ({ x: q.x * s, y: q.y * s, p: 1 })), s, { id: '', terrain, w0, w1 });
    if (!made) return null;
    const { id: _, ...rest } = made;
    this.out.paths.push(rest);
    const { samples, count } = pathShape(made, s);
    for (let i = 0; i < count; i++) {
      const [x, y, k] = [samples[i * 3] / s, samples[i * 3 + 1] / s, samples[i * 3 + 2] / s];
      this.road.add([x, y, k], { x: x - k, y: y - k, w: k * 2, h: k * 2 });
    }
    return made;
  }

  build(plan: Plan, x: number, y: number, turn: number): Placed {
    const b = stamp(this.out, this.p.cols, this.p.cellSize, plan, x, y, turn, this.rng.chance(0.5));
    this.placed.push(b);
    this.block(b);
    return b;
  }

  /** Caminho da porta até a rua mais próxima em linha reta (ou até `limit` células). */
  walkway(b: Placed, limit: number, width = 1) {
    let n = 0.5;
    while (n < limit && !this.onRoad({ x: b.door.x + b.out.x * n, y: b.door.y + b.out.y * n, w: 0, h: 0 })) n += 0.25;
    const from = doorstep(width);
    this.path([from, n + 0.4].map((k) => ({ x: b.door.x + b.out.x * k, y: b.door.y + b.out.y * k })), TRAIL, width);
  }

  object(asset: string, x: number, y: number, rot = 0, scale = 1) {
    this.out.objects.push({ asset, x: x * this.p.cellSize, y: y * this.p.cellSize, rot, scale });
  }

  /** Objeto solto, se o lugar estiver livre. */
  place(asset: string, x: number, y: number, { rot = 0, scale = 1, pad = 0.15 } = {}): boolean {
    const a = objectAsset(asset)!;
    // Caixa do objeto girado: serve para qualquer ângulo.
    const c = Math.abs(Math.cos((rot * Math.PI) / 180)), s = Math.abs(Math.sin((rot * Math.PI) / 180));
    const w = (a.w * c + a.h * s) * scale, h = (a.w * s + a.h * c) * scale;
    const r = { x: x - w / 2, y: y - h / 2, w, h };
    if (!this.free(r, pad)) return false;
    this.object(asset, x, y, rot, scale);
    this.block(r);
    return true;
  }

  /** Coisas encostadas do lado de fora de uma construção. */
  clutter(b: Placed, assets: readonly string[], count: number) {
    const { rng } = this;
    for (let k = 0, tries = 0; k < count && tries < count * 8; tries++) {
      const side = rng.int(0, 3), t = 0.6 + rng.next();
      const x = side === 1 ? b.x + b.w + 0.75 : side === 3 ? b.x - 0.75 : b.x + rng.next() * b.w;
      const y = side === 0 ? b.y - 0.75 : side === 2 ? b.y + b.h + 0.75 : b.y + rng.next() * b.h;
      const asset = rng.pick(assets);
      if (this.place(asset, x, y, { rot: side * 90, scale: asset === 'arbusto' ? 0.6 + t * 0.2 : 0.9, pad: 0.05 })) k++;
    }
  }

  /** Horta: canteiro de terra com fileiras de plantas. */
  garden(r: Rect): boolean {
    if (!this.free(r, 1)) return false;
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) this.out.terrain[y * this.p.cols + x] = DIRT;
    for (let y = r.y + 0.5; y < r.y + r.h; y++) for (let x = r.x + 0.5; x < r.x + r.w; x++) {
      if (this.rng.chance(0.9)) this.object('samambaia', x, y, this.rng.int(0, 359), 0.85 + this.rng.next() * 0.25);
    }
    this.block(r);
    return true;
  }

  gardens(count: number) {
    const { rng, p } = this;
    for (let k = 0, tries = 0; k < count && tries < 200; tries++) {
      const w = rng.int(3, 6), h = rng.int(3, 4);
      if (p.cols < w + 4 || p.rows < h + 4) return;
      // Perto de uma casa, não perdida no mato.
      const r = { x: rng.int(1, p.cols - w - 1), y: rng.int(1, p.rows - h - 1), w, h };
      if (this.placed.some((b) => overlaps(r, b, 3)) && this.garden(r)) k++;
    }
  }

  /** Árvores, arbustos e pedras; `density` (0 a 1) diz quanta mata há em cada ponto. */
  nature(density: (x: number, y: number) => number) {
    const { rng, p, out } = this;
    const forest = createNoise(rng);
    // Medir a distância de tudo em cada célula pesa em mapa grande; de 4 em 4 já basta.
    const wide = Math.ceil(p.cols / 4);
    const sparse = Float32Array.from({ length: wide * Math.ceil(p.rows / 4) }, (_, i) => density((i % wide) * 4 + 2, Math.floor(i / wide) * 4 + 2));
    for (let y = 1; y < p.rows - 1; y++) for (let x = 1; x < p.cols - 1; x++) {
      const i = y * p.cols + x;
      if (out.terrain[i] !== GRASS) continue;
      const f = forest.fbm(x / 9, y / 9, 3) + sparse[(y >> 2) * wide + (x >> 2)] - 0.5;
      if (f > 0.32 && this.free({ x, y, w: 1, h: 1 }, 1)) out.terrain[i] = FOREST;
      const px = x + 0.5 + (rng.next() - 0.5) * 0.7, py = y + 0.5 + (rng.next() - 0.5) * 0.7;
      if (rng.chance(Math.max(0.008, Math.min(0.3, f * 0.5)))) {
        // A copa pode encostar em outra copa, mas não em casa nem em rua.
        const r = { x: px - 1.1, y: py - 1.1, w: 2.2, h: 2.2 };
        if (!this.hits(r, 0.2) && !this.onRoad(r, 0)) this.object('arvore', px, py, rng.int(0, 359), 0.8 + rng.next() * 0.45);
      } else if (rng.chance(0.02 + Math.max(0, f) * 0.06)) {
        const asset = rng.pick(['arbusto', 'arbusto', 'arbusto', 'pedra', 'rochas', 'tronco']);
        this.place(asset, px, py, { rot: rng.int(0, 359), scale: 0.7 + rng.next() * 0.4 });
      }
    }
  }
}

// ---- uma construção só

/** Construção no meio do mapa, com caminho até a borda de baixo e quintal em volta. */
function single(p: GenParams, plan: (rng: Rng, w: number, h: number) => Plan, size: { w: [number, number]; h: [number, number] }, yard: (s: Site, b: Placed) => void): GenResult {
  const rng = createRng(p.seed);
  const site = new Site(p, rng);
  const { cols, rows } = p;
  // Em mapas pequenos a construção encolhe para sobrar pelo menos uma célula de quintal.
  const fit = ([lo, hi]: [number, number], room: number) => {
    const max = Math.min(hi, room - 2, Math.max(lo, Math.round(room * 0.62)));
    return rng.int(Math.min(max, Math.max(Math.min(lo, max), Math.round(max * 0.8))), max);
  };
  const w = fit(size.w, cols), h = fit(size.h, rows);
  if (w < 3 || h < 3) return site.out;
  const slackX = cols - w, slackY = rows - h;
  const x = Math.max(1, Math.min(slackX - 1, Math.round(slackX / 2 + (rng.next() - 0.5) * slackX * 0.25)));
  const y = Math.max(1, Math.min(slackY - 1, Math.round(slackY * 0.42)));
  const b = site.build(plan(rng, w, h), x, y, 0);
  // Caminho com uma curva leve, da porta até a borda.
  const end = Math.max(2, Math.min(cols - 2, b.door.x + (rng.next() - 0.5) * 8));
  const reach = rows - b.door.y;
  site.path([{ x: b.door.x, y: b.door.y + doorstep(1.5) }, { x: b.door.x, y: b.door.y + reach * 0.35 }, { x: end, y: b.door.y + reach * 0.7 }, { x: end, y: rows }], TRAIL, 1.5, 2);
  yard(site, b);
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  site.nature((px, py) => Math.min(0.75, Math.hypot((px - cx) / cols, (py - cy) / rows) * 1.35));
  return site.out;
}

/** Tenta colocar um objeto em volta da construção, a uma distância dela. */
function near(site: Site, b: Rect, asset: string, distance: number, opts: { rot?: number; scale?: number } = {}) {
  const { rng } = site;
  for (let tries = 0; tries < 40; tries++) {
    const x = b.x - distance + rng.next() * (b.w + distance * 2), y = b.y - distance + rng.next() * (b.h + distance * 2);
    if (site.place(asset, x, y, { ...opts, pad: 0.8 })) return { x, y };
  }
  return null;
}

/** Fogueira com bancos em volta. */
function campfire(site: Site, b: Rect) {
  const at = near(site, b, 'fogueira', 6);
  if (at) for (const [dx, dy, rot] of [[0, -1.6, 0], [1.6, 0, 90], [-1.6, 0, 270]]) site.place('banco', at.x + dx, at.y + dy, { rot, pad: 0 });
}

/** Galpão perto da construção principal, com a porta para o sul. */
function shed(site: Site, b: Rect) {
  const { rng } = site;
  for (let tries = 0; tries < 60; tries++) {
    const w = rng.int(4, 6), h = rng.int(4, 5);
    const r = { x: rng.int(b.x - w - 6, b.x + b.w + 6), y: rng.int(b.y - 4, b.y + b.h + 2), w, h };
    if (!site.inside(r, 1) || !site.free(r, 2, 1)) continue;
    const s = site.build(shedPlan(rng, w, h), r.x, r.y, 0);
    site.walkway(s, 1.5, 1.5);
    return;
  }
}

export function generateHouse(p: GenParams): GenResult {
  return single(p, housePlan, { w: [7, 17], h: [6, 13] }, (site, b) => {
    const big = p.cols * p.rows >= 700;
    if (big) shed(site, b);
    if (big || site.rng.chance(0.6)) site.gardens(big ? 2 : 1);
    near(site, b, 'poco', 5);
    site.clutter(b, ['barril', 'caixote', 'arbusto', 'arbusto', 'balde', 'banco'], Math.round((b.w + b.h) / 4));
    if (big && site.rng.chance(0.5)) campfire(site, b);
  });
}

export function generateTavern(p: GenParams): GenResult {
  return single(p, tavernPlan, { w: [10, 24], h: [8, 18] }, (site, b) => {
    const big = p.cols * p.rows >= 900;
    if (big) shed(site, b);
    for (let k = 0; k < 2; k++) near(site, { x: b.x, y: b.y + b.h, w: b.w, h: 1 }, 'mesa-piquenique', 3);
    near(site, b, 'poco', 5);
    site.clutter(b, ['barril', 'barril', 'caixote', 'caixote-longo', 'arbusto', 'banco'], Math.round((b.w + b.h) / 3));
    if (big) { campfire(site, b); site.gardens(1); }
  });
}

// ---- vila

/** Vila: praça no meio, ruas até as bordas e construções com a porta virada para a rua. */
export function generateVillage(p: GenParams): GenResult {
  const rng = createRng(p.seed);
  const site = new Site(p, rng);
  const { cols, rows } = p;
  const short = Math.min(cols, rows);
  if (short < 14) return generateHouse(p);

  const c = { x: cols / 2 + (rng.next() - 0.5) * cols * 0.16, y: rows / 2 + (rng.next() - 0.5) * rows * 0.14 };
  const radius = Math.max(3, Math.min(6, short / 8.5));

  // Ruas: a principal atravessa o mapa no lado comprido; as outras saem da praça.
  const terrain = rng.pick([TRAIL, TRAIL, DIRT, GRAVEL]);
  const roads: MapPath[] = [];
  const street = (to: P, width: number) => {
    const dx = to.x - c.x, dy = to.y - c.y, len = Math.hypot(dx, dy);
    const bend = (rng.next() - 0.5) * Math.min(7, len * 0.3), sway = (rng.next() - 0.5) * 3;
    const start = (radius * 0.75) / len;
    const points = Array.from({ length: 13 }, (_, i) => {
      const t = start + (1 - start) * (i / 12);
      const side = (bend * Math.sin(Math.PI * t) + sway * Math.sin(2 * Math.PI * t)) / len;
      return { x: c.x + dx * t - dy * side, y: c.y + dy * t + dx * side };
    });
    const made = site.path(points, terrain, width);
    if (made) roads.push(made);
  };
  const wide = cols >= rows;
  const along = (k: number) => (wide ? { x: k ? cols : 0, y: rows * (0.3 + rng.next() * 0.4) } : { x: cols * (0.3 + rng.next() * 0.4), y: k ? rows : 0 });
  const across = (k: number) => (wide ? { x: cols * (0.35 + rng.next() * 0.3), y: k ? rows : 0 } : { x: k ? cols : 0, y: rows * (0.35 + rng.next() * 0.3) });
  street(along(0), 2);
  street(along(1), 2);
  const first = rng.int(0, 1);
  street(across(first), 1.5);
  if (short >= 28 && rng.chance(0.6)) street(across(1 - first), 1.5);

  // Praça.
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const d = Math.hypot(x + 0.5 - c.x, y + 0.5 - c.y);
    if (d <= radius + Math.sin(Math.atan2(y + 0.5 - c.y, x + 0.5 - c.x) * 5) * 0.25) site.out.terrain[y * cols + x] = PAVING;
  }
  // Ocupada para as casas, mas não para a feira.
  const plaza = { x: c.x - radius, y: c.y - radius, w: radius * 2, h: radius * 2 };
  site.object(rng.chance(0.7) ? 'poco' : 'estatua', c.x, c.y, 0, 1.1);
  site.block({ x: c.x - 1, y: c.y - 1, w: 2, h: 2 });
  const stalls = radius >= 4 ? rng.int(2, 4) : rng.int(1, 2);
  const a0 = rng.next() * Math.PI * 2;
  for (let k = 0, i = 0; i < 24 && k < stalls; i++) {
    const a = a0 + i * 2.4;
    // Sem lugar na praça (as ruas ocupam as pequenas), a feira fica na beirada dela.
    const far = radius - 1.2 + Math.floor(i / 12) * 1.8;
    const x = c.x + Math.cos(a) * far, y = c.y + Math.sin(a) * far;
    // O balcão da barraca olha para o centro da praça.
    const rot = Math.abs(Math.cos(a)) > Math.abs(Math.sin(a)) ? (Math.cos(a) > 0 ? 90 : 270) : Math.sin(a) > 0 ? 180 : 0;
    if (site.place('barraca', x, y, { rot, scale: 0.95, pad: 0.2 })) k++;
  }

  // Lugares possíveis: ao longo das ruas, dos dois lados.
  const spots: { x: number; y: number; r: number; turn: number; d: number }[] = [];
  for (const road of roads) {
    const { samples, count } = pathShape(road, p.cellSize);
    const at = (i: number) => ({ x: samples[i * 3] / p.cellSize, y: samples[i * 3 + 1] / p.cellSize, r: samples[i * 3 + 2] / p.cellSize });
    for (let i = 0; i < count - 4; i += 4) {
      const a = at(i), b = at(i + 4);
      const flat = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
      // Casa ao norte da rua olha para o sul (0), a leste olha para o oeste (1), e assim por diante.
      for (const turn of flat ? [0, 2] : [1, 3]) spots.push({ ...a, turn, d: Math.hypot(a.x - c.x, a.y - c.y) });
    }
  }
  /** Procura um lugar para a planta e constrói. `spread` embaralha a preferência por perto da praça. */
  const settle = (plan: Plan, spread: number): Placed | null => {
    const order = spots.map((s) => ({ s, k: s.d * (1 + rng.next() * spread) })).sort((a, b) => a.k - b.k);
    for (const { s } of order) {
      const w = s.turn % 2 ? plan.h : plan.w, h = s.turn % 2 ? plan.w : plan.h;
      const setback = s.r + 0.6 + rng.next();
      const slide = (rng.next() - 0.5) * 2;
      const r = {
        x: Math.round(s.turn === 1 ? s.x + setback : s.turn === 3 ? s.x - setback - w : s.x - w / 2 + slide),
        y: Math.round(s.turn === 2 ? s.y + setback : s.turn === 0 ? s.y - setback - h : s.y - h / 2 + slide), w, h,
      };
      if (!site.inside(r, 1) || overlaps(r, plaza, 0.3) || !site.free(r, 2, 0.4)) continue;
      const b = site.build(plan, r.x, r.y, s.turn);
      site.walkway(b, 6);
      return b;
    }
    return null;
  };

  const area = cols * rows;
  const roomy = short >= 34 && area >= 2000;
  const tavern = settle(roomy ? tavernPlan(rng, rng.int(14, 17), 13) : tavernPlan(rng, rng.int(10, 12), rng.int(7, 8)), 0.3)
    ?? settle(tavernPlan(rng, 10, 7), 0.3);
  if (tavern) site.clutter(tavern, ['barril', 'barril', 'caixote', 'banco'], 4);
  if (area >= 1500) settle(chapelPlan(rng, 6, rng.int(9, 10)), 0.6);
  // Num mapa enorme a vila não passa de umas 60 construções; o resto é mata.
  const target = Math.max(3, Math.min(60, Math.round(area / 170))) - site.placed.length;
  for (let k = 0, misses = 0; k < target && misses < 6; k++) {
    const plan = k % 6 === 4 ? shedPlan(rng, rng.int(4, 6), rng.int(4, 5)) : housePlan(rng, rng.int(5, 8), rng.int(5, 7));
    const b = settle(plan, 0.9);
    if (!b) { misses++; continue; }
    site.clutter(b, ['barril', 'caixote', 'arbusto', 'arbusto', 'balde', 'cesto'], rng.int(1, 3));
  }
  site.gardens(Math.round(Math.min(site.placed.length * 170, area) / 600));
  // A mata fica do lado de fora, longe das casas.
  site.nature((x, y) => {
    const d = Math.min(...site.placed.map((b) => Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h))), Math.hypot(x - c.x, y - c.y) - radius);
    return Math.min(0.8, d / 11);
  });
  return site.out;
}
