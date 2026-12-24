import type { Point, Rect } from '../grid/GridSystem';
import { terrainById, WATER_ID } from './terrain';

/**
 * Estrada ou rio desenhado à mão livre: uma linha suave com largura que muda
 * do começo ao fim, coberta por um terreno (água = rio). Não segue as células
 * do grid; é desenhada por cima do terreno pintado, na ordem da lista.
 */
export interface MapPath {
  id: string;
  /** Primeiro ponto do traço, em coordenadas do mundo. Mover o caminho muda só isto. */
  x: number;
  y: number;
  terrain: number;
  /** Largura no começo e no fim, em células. */
  w0: number;
  w1: number;
  /** Pontos em sequência [dx, dy, p, ...]: distância até (x, y) e quanto a caneta apertou (1 = normal). */
  pts: number[];
}

export type PathMode = 'road' | 'river';

export const MIN_PATH_WIDTH = 0.5;
export const MAX_PATH_WIDTH = 10;
export const PATH_WIDTH_STEP = 0.5;
/** Traços mais curtos que isto (em células) contam como um clique. */
export const MIN_PATH_CELLS = 0.4;

/** Pisos oferecidos para as estradas. */
export const ROAD_TERRAINS: readonly number[] = [21, 2, 10, 11, 8, 4, 7, 6];

export const isRiver = (p: MapPath) => p.terrain === WATER_ID;

export function clampPathWidth(w: number) {
  return Math.min(MAX_PATH_WIDTH, Math.max(MIN_PATH_WIDTH, Math.round(w / PATH_WIDTH_STEP) * PATH_WIDTH_STEP));
}

// ---- do gesto ao caminho

/** Ponto do gesto: posição no mundo e pressão relativa (1 no mouse e no dedo). */
export interface StrokePoint extends Point { p: number }

/** Distância entre amostras ao suavizar e entre os pontos guardados, em células. */
const SMOOTH_STEP = 0.25;
const KEEP_STEP = 0.75;
/** Quantas vezes a média com os vizinhos é aplicada: tira o tremor da mão e mantém as curvas. */
const SMOOTH_PASSES = 12;

function strokeLength(pts: readonly Point[]) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return len;
}

/** Pontos a distâncias iguais ao longo do traço, com as duas pontas. */
function resample(pts: readonly StrokePoint[], step: number): StrokePoint[] {
  const total = strokeLength(pts);
  const n = Math.max(1, Math.round(total / step));
  const gap = total / n;
  const out: StrokePoint[] = [{ ...pts[0] }];
  let walked = 0;
  for (let i = 1; i < pts.length && out.length < n; i++) {
    const a = pts[i - 1], b = pts[i];
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    while (d > 0 && out.length < n && walked + d >= gap * out.length) {
      const t = (gap * out.length - walked) / d;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: a.p + (b.p - a.p) * t });
    }
    walked += d;
  }
  out.push({ ...pts[pts.length - 1] });
  return out;
}

/**
 * Transforma o gesto (irregular e tremido) num caminho suave.
 * Devolve null se o traço for curto demais.
 */
export function pathFromStroke(raw: readonly StrokePoint[], cell: number, style: Pick<MapPath, 'id' | 'terrain' | 'w0' | 'w1'>): MapPath | null {
  if (raw.length < 2 || strokeLength(raw) < cell * MIN_PATH_CELLS) return null;
  let pts = resample(raw, cell * SMOOTH_STEP);
  for (let k = 0; k < SMOOTH_PASSES; k++) {
    const mid = (i: number, key: 'x' | 'y' | 'p') => pts[i - 1][key] / 4 + pts[i][key] / 2 + pts[i + 1][key] / 4;
    pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : { x: mid(i, 'x'), y: mid(i, 'y'), p: mid(i, 'p') }));
  }
  pts = resample(pts, cell * KEEP_STEP);
  const { x, y } = pts[0];
  const r = (n: number, k: number) => Math.round(n * k) / k;
  return { ...style, x, y, pts: pts.flatMap((q) => [r(q.x - x, 10), r(q.y - y, 10), r(q.p, 100)]) };
}

// ---- forma do caminho

export interface PathShape {
  /** Amostras da linha central em sequência [x, y, raio, ...], em coordenadas do mundo. */
  samples: Float32Array;
  count: number;
  bounds: Rect;
}

/** Amostras por trecho entre dois pontos guardados. */
const SUBDIV = 4;
const shapes = new WeakMap<MapPath, { cell: number; shape: PathShape }>();

/** A curva que passa pelos pontos (Catmull-Rom), com o raio em cada amostra. */
export function pathShape(path: MapPath, cell: number): PathShape {
  // Os itens do mapa nunca são alterados no lugar, então a forma pode ficar guardada.
  const hit = shapes.get(path);
  if (hit && hit.cell === cell) return hit.shape;
  const n = Math.floor(path.pts.length / 3);
  const at = (i: number, k: number) => path.pts[Math.max(0, Math.min(n - 1, i)) * 3 + k];
  const count = (n - 1) * SUBDIV + 1;
  const samples = new Float32Array(count * 3);
  const river = isRiver(path);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let run = 0;
  for (let s = 0; s < count; s++) {
    const i = Math.min(n - 2, Math.floor(s / SUBDIV));
    const t = s / SUBDIV - i;
    const curve = (k: number) => {
      const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k);
      return b + (t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))) / 2;
    };
    const x = path.x + curve(0), y = path.y + curve(1);
    if (s) run += Math.hypot(x - samples[s * 3 - 3], y - samples[s * 3 - 2]) / cell;
    const f = s / (count - 1);
    // As margens de um rio nunca são paralelas: a largura ondula um pouco ao longo dele.
    const sway = river ? 1 + 0.09 * Math.sin(run * 0.8) + 0.06 * Math.sin(run * 1.7 + 1) : 1;
    const r = ((path.w0 + (path.w1 - path.w0) * f) * (at(i, 2) * (1 - t) + at(i + 1, 2) * t) * sway * cell) / 2;
    samples[s * 3] = x; samples[s * 3 + 1] = y; samples[s * 3 + 2] = r;
    x0 = Math.min(x0, x - r); y0 = Math.min(y0, y - r); x1 = Math.max(x1, x + r); y1 = Math.max(y1, y + r);
  }
  const shape = { samples, count, bounds: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } };
  shapes.set(path, { cell, shape });
  return shape;
}

/** Quanto o ponto está fora da borda do trecho `i` (negativo = dentro), e o raio ali. */
function segmentGap(s: Float32Array, i: number, x: number, y: number): [number, number] {
  const o = i * 3;
  const ax = s[o], ay = s[o + 1], dx = s[o + 3] - ax, dy = s[o + 4] - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
  const r = s[o + 2] + (s[o + 5] - s[o + 2]) * t;
  return [Math.hypot(x - ax - dx * t, y - ay - dy * t) - r, r];
}

/** O ponto está sobre o caminho (com `slack` px de folga)? */
export function hitPath(path: MapPath, cell: number, p: Point, slack = 0): boolean {
  const { samples, count, bounds: b } = pathShape(path, cell);
  if (p.x < b.x - slack || p.y < b.y - slack || p.x > b.x + b.width + slack || p.y > b.y + b.height + slack) return false;
  for (let i = 0; i < count - 1; i++) if (segmentGap(samples, i, p.x, p.y)[0] <= slack) return true;
  return false;
}

/** O caminho que aparece neste ponto (o último desenhado fica por cima). */
export function topPathAt(paths: readonly MapPath[], cell: number, p: Point, slack = 0): MapPath | undefined {
  for (let i = paths.length - 1; i >= 0; i--) if (hitPath(paths[i], cell, p, slack)) return paths[i];
  return undefined;
}

/** Todos os trechos do caminho que ficam no mapa estão dentro do retângulo? */
export function pathInRect(path: MapPath, cell: number, rect: Rect, map: Rect): boolean {
  const { samples, count } = pathShape(path, cell);
  const inside = (r: Rect, x: number, y: number) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  let any = false;
  for (let i = 0; i < count; i++) {
    const x = samples[i * 3], y = samples[i * 3 + 1];
    if (!inside(map, x, y)) continue;
    if (!inside(rect, x, y)) return false;
    any = true;
  }
  return any;
}

/** Terreno do caminho em cada ponto (0 = nenhum), rápido para muitas consultas (vista 3D). */
export function pathLookup(paths: readonly MapPath[], cell: number): (x: number, y: number) => number {
  if (!paths.length) return () => 0;
  const key = (cx: number, cy: number) => (cy + 10_000) * 100_000 + cx + 10_000;
  const buckets = new Map<number, { samples: Float32Array; i: number; order: number }[]>();
  paths.forEach((path, order) => {
    const { samples, count } = pathShape(path, cell);
    for (let i = 0; i < count - 1; i++) {
      const o = i * 3;
      const r = Math.max(samples[o + 2], samples[o + 5]);
      const lo = (k: number) => Math.floor((Math.min(samples[o + k], samples[o + k + 3]) - r) / cell);
      const hi = (k: number) => Math.floor((Math.max(samples[o + k], samples[o + k + 3]) + r) / cell);
      for (let cy = lo(1); cy <= hi(1); cy++) {
        for (let cx = lo(0); cx <= hi(0); cx++) {
          const list = buckets.get(key(cx, cy));
          if (list) list.push({ samples, i, order }); else buckets.set(key(cx, cy), [{ samples, i, order }]);
        }
      }
    }
  });
  return (x, y) => {
    const list = buckets.get(key(Math.floor(x / cell), Math.floor(y / cell)));
    if (!list) return 0;
    for (let k = list.length - 1; k >= 0; k--) if (segmentGap(list[k].samples, list[k].i, x, y)[0] <= 0) return paths[list[k].order].terrain;
    return 0;
  };
}

/**
 * Cobertura do caminho (0 a 1) numa imagem de `width` × `height` pixels de
 * lado `px`, que começa em (x, y) do mundo. A borda vai de 0 a 1 aos poucos,
 * para se misturar com o terreno; em caminhos finos a faixa é menor.
 * Chama `put` só para os pixels cobertos. Devolve quantos foram.
 */
export function rasterPath(path: MapPath, cell: number, area: { x: number; y: number; width: number; height: number; px: number }, buffer: Float32Array, put: (index: number, coverage: number) => void): number {
  const { samples, count } = pathShape(path, cell);
  const { px, width, height } = area;
  let i0 = width, i1 = -1, j0 = height, j1 = -1;
  for (let s = 0; s < count - 1; s++) {
    const o = s * 3;
    const reach = Math.max(samples[o + 2], samples[o + 5]) + cell / 2;
    const a = Math.max(0, Math.floor((Math.min(samples[o], samples[o + 3]) - reach - area.x) / px));
    const b = Math.min(width - 1, Math.ceil((Math.max(samples[o], samples[o + 3]) + reach - area.x) / px));
    const c = Math.max(0, Math.floor((Math.min(samples[o + 1], samples[o + 4]) - reach - area.y) / px));
    const d = Math.min(height - 1, Math.ceil((Math.max(samples[o + 1], samples[o + 4]) + reach - area.y) / px));
    if (a > b || c > d) continue;
    i0 = Math.min(i0, a); i1 = Math.max(i1, b); j0 = Math.min(j0, c); j1 = Math.max(j1, d);
    // Mesma conta de segmentGap, aberta aqui porque roda dezenas de milhares de vezes por quadro.
    const ax = samples[o], ay = samples[o + 1], ra = samples[o + 2];
    const dx = samples[o + 3] - ax, dy = samples[o + 4] - ay, dr = samples[o + 5] - ra;
    const inv = dx || dy ? 1 / (dx * dx + dy * dy) : 0;
    for (let j = c; j <= d; j++) {
      const qy = area.y + (j + 0.5) * px - ay;
      for (let i = a; i <= b; i++) {
        const at = j * width + i;
        if (buffer[at] >= 1) continue;
        const qx = area.x + (i + 0.5) * px - ax;
        let t = (qx * dx + qy * dy) * inv;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = qx - dx * t, ey = qy - dy * t;
        const r = ra + dr * t;
        const soft = Math.min(cell, Math.max(px * 2, r * 1.6));
        const cov = 0.5 - (Math.sqrt(ex * ex + ey * ey) - r) / soft;
        if (cov > buffer[at]) buffer[at] = cov;
      }
    }
  }
  let n = 0;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const at = j * width + i;
      if (buffer[at] > 0) { put(at, Math.min(1, buffer[at])); buffer[at] = 0; n++; }
    }
  }
  return n;
}

// ---- arquivo

const MAX_PATHS = 1000;
const MAX_PATH_POINTS = 4000;

/** Lê os caminhos de um arquivo, descartando o que não servir. */
export function cleanPaths(raw: unknown): MapPath[] {
  if (!Array.isArray(raw)) return [];
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const out: MapPath[] = [];
  for (const p of raw.slice(0, MAX_PATHS) as Partial<MapPath>[]) {
    if (!p || typeof p.id !== 'string' || !num(p.x) || !num(p.y) || !num(p.w0) || !num(p.w1)) continue;
    if (!num(p.terrain) || !terrainById(p.terrain) || !Array.isArray(p.pts) || !p.pts.every(num)) continue;
    const pts = p.pts.slice(0, Math.min(MAX_PATH_POINTS, Math.floor(p.pts.length / 3)) * 3);
    if (pts.length < 6) continue;
    // A pressão fica numa faixa segura, para a largura nunca zerar nem explodir.
    for (let i = 2; i < pts.length; i += 3) pts[i] = Math.min(2, Math.max(0.2, pts[i]));
    out.push({ id: p.id, x: p.x, y: p.y, terrain: p.terrain, w0: clampPathWidth(p.w0), w1: clampPathWidth(p.w1), pts });
  }
  return out;
}
