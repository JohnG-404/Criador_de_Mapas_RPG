import type { Point } from '../grid/GridSystem';
import { newId } from '../doc/ItemLayer';
import { clampRadius, LIGHT_POINT, type Ambient } from '../doc/lighting';
import { MapDocument } from '../doc/MapDocument';
import { CUSTOM_ASSET_PREFIX } from '../doc/objects';
import { EMPTY } from '../doc/terrain';
import { distToSegment, IMAGE_WALL_STYLE, subtractCollinear, type WallSegment } from '../doc/walls';
import { readImageInfo, type ImageInfo } from './imageInfo';

/** Extensões do formato Universal VTT: a mesma coisa, com o nome de quem exportou. */
export const UVTT_EXTENSIONS = ['.dd2vtt', '.uvtt', '.df2vtt'];
export const isUvttName = (name: string) => UVTT_EXTENSIONS.some((e) => name.toLowerCase().endsWith(e));

export interface UvttImport {
  doc: MapDocument;
  image: ImageInfo & { bytes: Uint8Array };
  /** Tamanho da imagem em células (pode ter fração; o grid arredonda para cima). */
  size: { w: number; h: number };
  counts: { walls: number; doors: number; lights: number };
}

const MAX_SIDE = 1000;
/** Uma imagem maior que isto pode derrubar o navegador ao abrir (4 bytes por ponto). */
const MAX_PIXELS = 150_000_000;
const MAX_POINTS = 500_000;
const MAX_WALLS = 20_000;
const MAX_DOORS = 2_000;
const MAX_LIGHTS = 1_000;
/** Pontos por trecho ao simplificar, para uma linha enorme não travar a tela. */
const RUN = 2_000;
/** Quanto uma curva pode sair do lugar ao perder pontos (em células). */
const TOLERANCE = 0.04;

/**
 * Lê um mapa Universal VTT (Dungeondraft, DungeonFog, Arkenforge...): a imagem
 * mais paredes, portas e luzes em unidades de célula. O arquivo vem de fora,
 * então cada valor é conferido; o que não servir é ignorado.
 * Lança um Error com mensagem em português se não der para importar.
 */
export function parseUvtt(text: string, fileName: string): UvttImport {
  let f: Record<string, unknown>;
  try { f = JSON.parse(text); } catch { throw notUvtt(); }
  const res = obj(obj(f)?.resolution);
  const mapSize = obj(res?.map_size);
  if (!res || !mapSize) throw notUvtt();
  const { x: w, y: h } = mapSize;
  if (!num(w) || !num(h) || w <= 0 || h <= 0 || w > MAX_SIDE || h > MAX_SIDE) throw new Error('O tamanho do mapa no arquivo é inválido (o máximo é 1000 × 1000 células).');
  const image = readImage(f.image);

  const doc = new MapDocument({
    name: fileName.replace(/\.[^.]+$/, '').trim().slice(0, 80) || 'Mapa importado',
    gridKind: 'square',
    // 20,001 por arredondamento do programa de origem continua sendo 20.
    cols: Math.max(1, Math.ceil(w - 0.01)),
    rows: Math.max(1, Math.ceil(h - 0.01)),
    // Sem terreno: a imagem aparece por baixo, e o que for pintado cobre a imagem.
    fill: EMPTY,
    cellMeters: 1.5,
  });
  const cell = doc.grid.cellSize;
  // Num pedaço recortado, as posições continuam contadas do mapa inteiro.
  const origin = point(res.map_origin) ?? { x: 0, y: 0 };
  const at = (v: unknown): Point | null => {
    const p = point(v);
    return p && { x: p.x - origin.x, y: p.y - origin.y };
  };
  const toWorld = (p: Point): Point => ({ x: round(p.x * cell), y: round(p.y * cell) });

  const doors: WallSegment[] = [];
  for (const raw of list(f.portals)) {
    if (doors.length >= MAX_DOORS) break;
    const portal = obj(raw);
    const [a, b] = list(portal?.bounds).map(at);
    const cut = a && b ? clip(a, b, w, h) : null;
    if (!cut || Math.hypot(cut[1].x - cut[0].x, cut[1].y - cut[0].y) < 0.05) continue;
    doors.push({ id: newId('w'), a: toWorld(cut[0]), b: toWorld(cut[1]), kind: 'door', ...(portal?.closed === false ? { open: true } : {}) });
  }

  let budget = MAX_POINTS;
  const lines: Point[][] = [];
  for (const raw of [...list(f.line_of_sight), ...list(f.objects_line_of_sight)]) {
    const pts = list(raw).slice(0, budget).map(at).filter((p) => p !== null);
    budget -= pts.length;
    if (pts.length > 1) lines.push(pts);
  }
  let walls = toWalls(lines, TOLERANCE, w, h);
  for (let t = TOLERANCE * 2; walls.length > MAX_WALLS && t < 1; t *= 2) walls = toWalls(lines, t, w, h);
  let segments = walls.slice(0, MAX_WALLS).map(([a, b]) => [toWorld(a), toWorld(b)] as [Point, Point]);
  // Alguns programas passam a parede por baixo da porta: abre o vão.
  for (const d of doors) segments = segments.flatMap(([a, b]) => subtractCollinear({ a, b }, d.a, d.b) ?? [[a, b]]);
  for (const [a, b] of segments) {
    const id = newId('w');
    doc.walls.put(id, { id, a, b, kind: 'wall', style: IMAGE_WALL_STYLE });
  }
  for (const d of doors) doc.walls.put(d.id, d);

  for (const raw of list(f.lights).slice(0, MAX_LIGHTS)) {
    const l = obj(raw);
    const p = at(l?.position);
    if (!l || !p || p.x < 0 || p.y < 0 || p.x > w || p.y > h || !num(l.range) || l.range <= 0) continue;
    if (num(l.intensity) && l.intensity <= 0) continue;
    const id = newId('o');
    doc.objects.put(id, { id, asset: LIGHT_POINT, ...toWorld(p), rot: 0, scale: 1, light: { radius: clampRadius(l.range), color: `#${rgb(l.color) ?? 'ffffff'}` } });
  }

  doc.ambient.set(ambientOf(obj(f.environment)));
  return { doc, image, size: { w, h }, counts: { walls: segments.length, doors: doors.length, lights: doc.objects.size } };
}

/** Põe a imagem (já reduzida, em data URL) como fundo do mapa. */
export function attachBackground(doc: MapDocument, data: string, w: number, h: number) {
  const key = newId(CUSTOM_ASSET_PREFIX);
  doc.background = key;
  doc.assets.put(key, { id: key, key, name: doc.options.name.slice(0, 40), w, h, data });
  doc.assets.emit();
}

function readImage(raw: unknown): UvttImport['image'] {
  if (typeof raw !== 'string' || !raw) throw new Error('O arquivo não tem a imagem do mapa.');
  let s: string;
  try { s = atob(raw.slice(0, 40).startsWith('data:') ? raw.slice(raw.indexOf(',') + 1) : raw); } catch { throw badImage(); }
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i);
  const info = readImageInfo(bytes);
  if (!info) throw badImage();
  if (info.width * info.height > MAX_PIXELS) throw new Error('A imagem do mapa é grande demais. Exporte com menos pixels por célula.');
  return { ...info, bytes };
}

/** Segmentos das linhas, simplificados e cortados na borda do mapa. */
function toWalls(lines: Point[][], tolerance: number, w: number, h: number): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const line of lines) {
    for (let start = 0; start < line.length - 1; start += RUN) {
      const pts = simplify(line.slice(start, start + RUN + 1), tolerance);
      for (let i = 1; i < pts.length; i++) {
        const seg = clip(pts[i - 1], pts[i], w, h);
        if (seg) out.push(seg);
      }
    }
  }
  return out;
}

/** Douglas-Peucker: tira os pontos que quase não mudam o desenho da linha. */
function simplify(pts: Point[], tolerance: number): Point[] {
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const todo: [number, number][] = [[0, pts.length - 1]];
  for (let run = todo.pop(); run; run = todo.pop()) {
    const [from, to] = run;
    let far = -1;
    let dist = tolerance;
    for (let i = from + 1; i < to; i++) {
      const d = distToSegment(pts[i], pts[from], pts[to]);
      if (d > dist) { dist = d; far = i; }
    }
    if (far < 0) continue;
    keep[far] = 1;
    todo.push([from, far], [far, to]);
  }
  return pts.filter((_, i) => keep[i]);
}

/** Parte do segmento dentro do mapa (Liang-Barsky); null se não sobrar nada. */
function clip(a: Point, b: Point, w: number, h: number): [Point, Point] | null {
  const dx = b.x - a.x, dy = b.y - a.y;
  let t0 = 0, t1 = 1;
  for (const [d, q] of [[-dx, a.x], [dx, w - a.x], [-dy, a.y], [dy, h - a.y]]) {
    if (d === 0) { if (q < 0) return null; continue; }
    const t = q / d;
    if (d < 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
  }
  if (t0 >= t1 || Math.hypot(dx, dy) * (t1 - t0) < 1e-3) return null;
  const on = (t: number): Point => ({ x: a.x + dx * t, y: a.y + dy * t });
  return [t0 === 0 ? a : on(t0), t1 === 1 ? b : on(t1)];
}

/** Com a iluminação já pintada na imagem, escurecer de novo deixaria o mapa preto. */
function ambientOf(env: Record<string, unknown> | null): Ambient {
  const color = rgb(env?.ambient_light);
  if (!color || env?.baked_lighting === true) return 'claro';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(color.slice(i, i + 2), 16) / 255);
  const brightness = 0.3 * r + 0.59 * g + 0.11 * b;
  return brightness > 0.8 ? 'claro' : brightness > 0.3 ? 'penumbra' : 'escuro';
}

/** "aarrggbb" ou "rrggbb", com ou sem "#", para "rrggbb". */
function rgb(v: unknown): string | null {
  const m = typeof v === 'string' ? /^#?(?:[0-9a-f]{2})?([0-9a-f]{6})$/i.exec(v) : null;
  return m ? m[1].toLowerCase() : null;
}

const notUvtt = () => new Error('O arquivo não é um mapa Universal VTT (.dd2vtt, .uvtt ou .df2vtt).');
const badImage = () => new Error('Não foi possível ler a imagem do mapa (use PNG, WebP ou JPEG).');
const round = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const obj = (v: unknown) => (v && typeof v === 'object' ? v as Record<string, unknown> : null);
function point(v: unknown): Point | null {
  const { x, y } = Array.isArray(v) ? { x: v[0], y: v[1] } : obj(v) ?? {};
  return num(x) && num(y) ? { x, y } : null;
}
