import type { Point } from '../grid/GridSystem';
import type { Item } from './ItemLayer';
import { darknessHides } from './lighting';
import { FOG_HIDDEN, type MapDocument } from './MapDocument';

/**
 * Nome escrito no mapa (sala, rua, região). Diferente das notas, os jogadores
 * também veem. Posição = centro do texto, em pixels do mundo.
 */
export interface MapLabel extends Item {
  x: number;
  y: number;
  text: string;
  /** Altura da letra, em células. */
  size: number;
  /** Graus, sentido horário. */
  rot: number;
}

export const MAX_LABEL_CHARS = 60;
export const MIN_LABEL_SIZE = 0.3;
export const MAX_LABEL_SIZE = 6;
export const DEFAULT_LABEL_SIZE = 0.8;
/** O que o mestre vê no lugar de um rótulo ainda vazio. */
export const EMPTY_LABEL_TEXT = 'Rótulo sem texto';

export function clampLabelSize(n: number) {
  return Math.min(MAX_LABEL_SIZE, Math.max(MIN_LABEL_SIZE, Math.round(n * 10) / 10));
}

/** Um passo de tamanho ([ e ]): maior nos textos grandes, para não precisar de dezenas de toques. */
export function stepLabelSize(size: number, step: 1 | -1) {
  return clampLabelSize(size + step * (size + (step < 0 ? -0.01 : 0) >= 2 ? 0.5 : 0.1));
}

export function normalizeRotation(deg: number) {
  return ((Math.round(deg) % 360) + 360) % 360;
}

/** Uma linha só, sem espaços sobrando. */
export function cleanLabelText(raw: unknown): string {
  return typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL_CHARS) : '';
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Lê os rótulos de um arquivo, descartando o que não serve. */
export function cleanLabels(raw: unknown): MapLabel[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((l) => typeof l?.id === 'string' && finite(l.x) && finite(l.y)).map((l) => ({
    id: l.id, x: l.x, y: l.y,
    text: cleanLabelText(l.text),
    size: finite(l.size) ? clampLabelSize(l.size) : DEFAULT_LABEL_SIZE,
    rot: finite(l.rot) ? normalizeRotation(l.rot) : 0,
  }));
}

/** Largura de um texto em relação à altura da letra. Quem desenha troca pela medida exata da fonte. */
let measureWidth = (text: string) => text.length * 0.72;
export function setLabelMeasurer(fn: (text: string) => number) { measureWidth = fn; }

/** Largura e altura da caixa do rótulo, em pixels do mundo, antes de girar. */
export function labelBox(l: MapLabel, cellSize: number) {
  const font = l.size * cellSize;
  return { w: Math.max(font, measureWidth(l.text || EMPTY_LABEL_TEXT) * font), h: font * 1.25 };
}

/** Os quatro cantos da caixa girada, com uma folga em volta. */
export function labelCorners(l: MapLabel, cellSize: number, pad = 0): Point[] {
  const { w, h } = labelBox(l, cellSize);
  const hw = w / 2 + pad, hh = h / 2 + pad;
  const r = (l.rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: l.x + x * cos - y * sin, y: l.y + x * sin + y * cos }));
}

export function hitLabel(l: MapLabel, cellSize: number, p: Point): boolean {
  const { w, h } = labelBox(l, cellSize);
  const r = (-l.rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  const dx = p.x - l.x, dy = p.y - l.y;
  return Math.abs(dx * cos - dy * sin) <= w / 2 && Math.abs(dx * sin + dy * cos) <= h / 2;
}

/**
 * Os rótulos que os jogadores podem ler. Vale o centro do texto: com ele sob a
 * névoa ou no escuro, o nome inteiro some. Com o centro à vista, a névoa ainda
 * cobre as pontas que passarem para dentro dela. Um centro na divisa entre células precisa das duas descobertas, para um nome
 * em cima da parede não entregar a sala do outro lado.
 */
export function labelsForPlayers(doc: MapDocument): MapLabel[] {
  const labels = doc.labels.all().filter((l) => l.text);
  if (!labels.length) return [];
  const inDark = darknessHides(doc);
  const d = doc.grid.cellSize * 0.05;
  return labels.filter((l) => {
    const around = [[-d, -d], [d, -d], [d, d], [-d, d]].map(([x, y]) => ({ x: l.x + x, y: l.y + y })).filter((p) => doc.grid.worldToCell(p));
    return around.length > 0 && around.every((p) => {
      const c = doc.grid.worldToCell(p)!;
      return doc.fog.get(c.col, c.row) !== FOG_HIDDEN && !inDark(p);
    });
  });
}
