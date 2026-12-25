import type { Cell, GridSystem, Rect } from '../grid/GridSystem';
import { cellsRect } from '../tools/shapes';

/** Trecho do mapa que vai para a imagem ou o PDF: células inteiras. */
export interface ExportFrame extends Rect {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

export function wholeMap(grid: GridSystem): ExportFrame {
  return { ...grid.worldBounds(), col: 0, row: 0, cols: grid.cols, rows: grid.rows };
}

/**
 * Acerta um retângulo qualquer (seleção em área, pedaço visível na tela) para
 * as células com o centro dentro dele, a mesma regra da seleção em área.
 * null quando nenhuma célula entra.
 */
export function exportFrame(grid: GridSystem, rect: Rect): ExportFrame | null {
  const range = grid.cellRangeInRect(rect);
  if (!range) return null;
  const inside = (cell: Cell) => {
    const p = grid.cellToWorld(cell);
    return p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
  };
  let a: Cell | null = null, b: Cell | null = null;
  for (let row = range.minRow; row <= range.maxRow; row++) {
    for (let col = range.minCol; col <= range.maxCol; col++) {
      if (!inside({ col, row })) continue;
      a = a ? { col: Math.min(a.col, col), row: Math.min(a.row, row) } : { col, row };
      b = b ? { col: Math.max(b.col, col), row: Math.max(b.row, row) } : { col, row };
    }
  }
  if (!a || !b) return null;
  return { ...cellsRect(grid, a, b), col: a.col, row: a.row, cols: b.col - a.col + 1, rows: b.row - a.row + 1 };
}

/** Escala normal da imagem do mapa inteiro. */
const BASE_SCALE = 2;
/** Um trecho pequeno sai mais nítido, até este lado maior (px) ou esta escala. */
const AREA_SIDE = 3840;
const AREA_SCALE = 4;
/** Maior lado (px) de uma imagem exportada; texturas maiores falham em muitas GPUs. */
export const MAX_EXPORT_SIDE = 8192;

export function imageScale(frame: Rect, whole: boolean) {
  const side = Math.max(frame.width, frame.height);
  const wanted = whole ? BASE_SCALE : Math.max(BASE_SCALE, Math.min(AREA_SCALE, AREA_SIDE / side));
  return Math.min(wanted, MAX_EXPORT_SIDE / side);
}
