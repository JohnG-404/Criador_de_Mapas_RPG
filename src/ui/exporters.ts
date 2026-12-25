import type { MapDocument } from '../core/doc/MapDocument';
import { mapFileName } from '../core/doc/serialize';
import { imageScale, type ExportFrame } from '../core/export/area';
import { buildPdf, MM, planPrintPages, type PdfPage } from '../core/export/pdf';
import { buildUvtt } from '../core/export/uvtt';
import { saveBlob } from '../editor/persistence';
import { canvasToBlob, type MapView, type PlayerLook } from '../render/MapView';

const baseName = (doc: MapDocument) => mapFileName(doc.options.name).replace(/\.rpgmap$/, '');

export type ImageFormat = 'png' | 'webp' | 'jpeg';

const FORMATS: Record<ImageFormat, { mime: 'image/png' | 'image/webp' | 'image/jpeg'; ext: string; description: string; quality?: number }> = {
  png: { mime: 'image/png', ext: '.png', description: 'Imagem PNG' },
  webp: { mime: 'image/webp', ext: '.webp', description: 'Imagem WebP', quality: 0.88 },
  jpeg: { mime: 'image/jpeg', ext: '.jpg', description: 'Imagem JPEG', quality: 0.88 },
};

export interface ExportOptions {
  frame: ExportFrame;
  grid: boolean;
  light: boolean;
  effects: boolean;
  /** Versão para os jogadores: com a névoa e sem o que só o mestre vê. */
  players: boolean;
  tokens: boolean;
}

/** O Safari e o app no macOS e no Linux podem não gravar WebP: aí o navegador devolveria um PNG calado. */
export function canSaveWebp() {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  return c.toDataURL('image/webp').startsWith('data:image/webp');
}

const isWhole = (doc: MapDocument, f: ExportFrame) => f.cols === doc.grid.cols && f.rows === doc.grid.rows;

/** Diz no nome do arquivo o que ele é, para o mestre não mandar a versão errada. */
function fileName(doc: MapDocument, o: ExportOptions, ext: string) {
  return `${baseName(doc)}${isWhole(doc, o.frame) ? '' : '-area'}${o.players ? '-jogadores' : ''}${ext}`;
}

/** Tamanho da imagem em pixels, antes de gerar. */
export function imageSize(doc: MapDocument, frame: ExportFrame) {
  const scale = imageScale(frame, isWhole(doc, frame));
  return { width: Math.round(frame.width * scale), height: Math.round(frame.height * scale) };
}

async function withLook<T>(view: MapView, players: boolean, fn: (look?: PlayerLook) => Promise<T>) {
  if (!players) return fn();
  const look = view.playerLook();
  try { return await fn(look); } finally { view.dropPlayerLook(look); }
}

export async function exportImageFile(view: MapView, doc: MapDocument, format: ImageFormat, o: ExportOptions) {
  const f = FORMATS[format];
  const blob = await withLook(view, o.players, (players) => {
    const canvas = view.renderRegion(o.frame, imageScale(o.frame, isWhole(doc, o.frame)), { grid: o.grid, tokens: o.tokens, light: o.light, effects: o.effects, players });
    return canvasToBlob(format === 'jpeg' ? flatten(canvas) : canvas, f.mime, f.quality);
  });
  if (blob.type !== f.mime) throw new Error('Formato de imagem não suportado');
  return saveBlob(blob, fileName(doc, o, f.ext), { description: f.description, accept: { [f.mime]: [f.ext] } });
}

/**
 * Mesa virtual (Universal VTT): imagem sem grid e sem tokens (a mesa virtual
 * desenha os dela), mais paredes, portas e luzes.
 */
export async function exportUvttFile(view: MapView, doc: MapDocument) {
  const wanted = 100 / doc.grid.cellSize; // 100 px por célula, o padrão do formato
  const scale = view.maxExportScale(wanted);
  const b = doc.grid.worldBounds();
  const canvas = view.renderRegion(b, scale, { grid: false, tokens: false });
  const blob = await canvasToBlob(canvas, 'image/png');
  const base64 = await blobToBase64(blob);
  const ppg = Math.round(doc.grid.cellSize * scale * 1000) / 1000;
  const file = buildUvtt(doc, base64, ppg);
  return saveBlob(new Blob([JSON.stringify(file)], { type: 'application/json' }), `${baseName(doc)}.dd2vtt`, {
    description: 'Mapa Universal VTT',
    accept: { 'application/json': ['.dd2vtt', '.uvtt'] },
  });
}

/**
 * PDF para imprimir em escala real: cada célula com `cellMm` milímetros
 * (25,4 mm = 1 polegada, o tamanho padrão das miniaturas), dividido em folhas A4.
 */
export async function exportPdfFile(view: MapView, doc: MapDocument, opts: ExportOptions & { cellMm: number; onProgress?: (done: number, total: number) => void }) {
  const s = doc.grid.cellSize;
  const b = opts.frame;
  const cellPt = opts.cellMm * MM;
  const dpi = 150;
  const pxPerCell = Math.round((opts.cellMm / 25.4) * dpi);
  const scale = pxPerCell / s;
  const plan = pagePlan(doc, b, opts.cellMm);
  // As folhas dizem a coluna e a linha do mapa inteiro, mesmo num trecho.
  const col0 = b.col + 1, row0 = b.row + 1;
  const pages: PdfPage[] = [];
  await withLook(view, opts.players, async (players) => {
    for (const [i, pg] of plan.pages.entries()) {
      const frame = {
        x: b.x + pg.col * s,
        y: b.y + pg.row * s,
        width: Math.min(pg.cols * s, b.width - pg.col * s),
        height: Math.min(pg.rows * s, b.height - pg.row * s),
      };
      const canvas = flatten(view.renderRegion(frame, scale, { grid: opts.grid, tokens: opts.tokens, light: opts.light, effects: opts.effects, players }));
      const jpeg = new Uint8Array(await (await canvasToBlob(canvas, 'image/jpeg', 0.88)).arrayBuffer());
      pages.push({
        jpeg,
        pxWidth: canvas.width,
        pxHeight: canvas.height,
        x: pg.x,
        y: pg.y,
        width: (frame.width / s) * cellPt,
        height: (frame.height / s) * cellPt,
        caption: `Atlas Board - ${doc.options.name} - folha ${i + 1} de ${plan.pages.length} - colunas ${col0 + pg.col} a ${b.col + pg.col + pg.cols}, linhas ${row0 + pg.row} a ${b.row + pg.row + pg.rows}`,
      });
      opts.onProgress?.(i + 1, plan.pages.length);
      // Deixa a interface respirar entre as folhas.
      await new Promise((r) => setTimeout(r, 0));
    }
  });
  const pdf = buildPdf(pages);
  return saveBlob(new Blob([pdf], { type: 'application/pdf' }), fileName(doc, opts, '.pdf'), {
    description: 'PDF para impressão',
    accept: { 'application/pdf': ['.pdf'] },
  });
}

function pagePlan(doc: MapDocument, frame: ExportFrame, cellMm: number) {
  const s = doc.grid.cellSize;
  return planPrintPages(Math.ceil(frame.width / s - 1e-6), Math.ceil(frame.height / s - 1e-6), cellMm * MM);
}

export function printPageCount(doc: MapDocument, frame: ExportFrame, cellMm: number) {
  return pagePlan(doc, frame, cellMm).pages.length;
}

/** JPEG não tem transparência: põe fundo branco (papel). */
function flatten(src: HTMLCanvasElement) {
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, 0, 0);
  return c;
}

async function blobToBase64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
