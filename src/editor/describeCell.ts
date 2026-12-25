import type { Cell } from '../core/grid/GridSystem';
import { cellSides, towardsSide } from '../core/grid/steps';
import { ELEV_ZERO } from '../core/doc/elevation';
import { FOG_HIDDEN } from '../core/doc/MapDocument';
import { hitObject, hitToken, objectAsset } from '../core/doc/objects';
import { topPathAt } from '../core/doc/paths';
import { terrainById, WATER_ID } from '../core/doc/terrain';
import { hitSegment } from '../core/doc/walls';
import type { Editor } from './Editor';

/** O que há numa célula, em uma frase para o leitor de tela. Só o que está nas camadas visíveis. */
export function describeCell(editor: Editor, cell: Cell): string {
  const { doc } = editor;
  const { grid } = doc;
  const { layers } = editor.getState();
  const size = grid.cellSize;
  const at = grid.cellToWorld(cell);
  const here = (p: { x: number; y: number }) => { const c = grid.worldToCell(p); return c?.col === cell.col && c.row === cell.row; };
  const parts: string[] = [];
  const cover = doc.sheets.coverAt(cell.col, cell.row, (id) => editor.layerState(id).visible);
  if (cover) parts.push(terrainById(cover)?.name ?? 'Vazio');
  else if (layers.terrain.visible) {
    parts.push(terrainById(doc.terrain.getCell(cell))?.name ?? 'Vazio');
    const path = layers.paths.visible ? topPathAt(doc.paths.all(), size, at) : undefined;
    if (path) parts.push(path.terrain === WATER_ID ? 'rio' : 'estrada');
  }
  const level = doc.elevation.getCell(cell) - ELEV_ZERO;
  if (layers.elevation.visible && level) parts.push(`altura ${level > 0 ? 'mais' : 'menos'} ${Math.abs(level)}`);
  if (layers.tokens.visible) for (const t of doc.tokens.all()) if (hitToken(t, size, at)) parts.push(`token ${t.name}`);
  for (const o of doc.objects.all()) if (editor.objectVisible(o) && (here(o) || hitObject(o, size, at))) parts.push(`objeto ${objectAsset(o.asset)?.name ?? ''}`.trim());
  if (layers.labels.visible) for (const l of doc.labels.all()) if (here(l)) parts.push(l.text ? `rótulo ${l.text}` : 'rótulo vazio');
  if (layers.links.visible) for (const l of doc.links.all()) if (here(l)) parts.push(l.label ? `passagem para ${l.label}` : 'passagem');
  if (layers.notes.visible) for (const n of doc.notes.all()) if (here(n)) parts.push(n.text ? `nota: ${n.text.slice(0, 80)}` : 'nota vazia');
  if (layers.walls.visible) {
    const walls = doc.walls.all();
    for (const side of cellSides(grid)) {
      const w = hitSegment(walls, towardsSide(grid, cell, side, 1), size * 0.05);
      if (w) parts.push(`${w.kind === 'door' ? (w.open ? 'porta aberta' : 'porta fechada') : 'parede'} ${side.name}`);
    }
  }
  if (layers.fog.visible && doc.fog.getCell(cell) === FOG_HIDDEN) parts.push('coberta pela névoa');
  return `Célula ${cell.col + 1}, ${cell.row + 1}${parts.length ? `: ${parts.join(', ')}` : ''}`;
}
