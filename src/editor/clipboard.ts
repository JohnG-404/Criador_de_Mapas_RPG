import { ELEV_ZERO } from '../core/doc/elevation';
import type { MapDocument } from '../core/doc/MapDocument';
import type { CustomAsset, MapObject, Token } from '../core/doc/objects';
import { EMPTY } from '../core/doc/terrain';
import type { WallSegment } from '../core/doc/walls';
import type { Cell, GridKind, Point, Rect } from '../core/grid/GridSystem';
import { nearestCell } from '../core/tools/shapes';
import type { AreaItem, AreaKind, SelectableLayer } from './Editor';

/** Valor de uma célula copiada, pelo centro dela no mapa de origem. */
export interface ClipCell extends Point { v: number }

/**
 * O que foi copiado. Tudo fica nas posições do mapa de origem; colar soma o
 * mesmo deslocamento a cada parte. Vale em qualquer mapa aberto depois.
 */
export interface Clip {
  grid: GridKind;
  /** Ponto que acompanha o mouse: o centro de uma célula ou, com um item só, a posição dele. */
  ref: Point;
  /** Caixa da seleção em área (null = um item só). */
  rect: Rect | null;
  /** Terreno das células (as vazias ficam de fora e não apagam nada ao colar). */
  cells: ClipCell[];
  elevation: ClipCell[];
  walls: WallSegment[];
  items: { layer: SelectableLayer; item: AreaItem }[];
  /** Imagens próprias que os itens usam. */
  assets: CustomAsset[];
}

export interface ClipSource {
  rect: Rect | null;
  /** Camada de terreno de onde saem as células. */
  terrain: MapDocument['terrain'];
  cells: Cell[];
  elevation: Cell[];
  walls: string[];
  items: { layer: SelectableLayer; id: string }[];
}

export function makeClip(doc: MapDocument, src: ClipSource): Clip | null {
  const { grid } = doc;
  const read = (cells: Cell[], layer: MapDocument['terrain'], none: number) =>
    cells.map((c) => ({ ...grid.cellToWorld(c), v: layer.getCell(c) })).filter((c) => c.v !== none);
  const items = src.items.flatMap(({ layer, id }) => {
    const item = doc[layer].get(id) as AreaItem | undefined;
    return item ? [{ layer, item: structuredClone(item) }] : [];
  });
  const cells = read(src.cells, src.terrain, EMPTY);
  const elevation = read(src.elevation, doc.elevation, ELEV_ZERO);
  const walls = src.walls.map((id) => doc.walls.get(id)).filter((w): w is WallSegment => !!w).map((w) => structuredClone(w));
  if (!cells.length && !elevation.length && !walls.length && !items.length) return null;
  const used = new Set(items.map(({ item }) => (item as MapObject).asset ?? (item as Token).art));
  let ref: Point = items[0]?.item ?? { x: 0, y: 0 };
  if (src.rect) {
    const { x, y, width, height } = src.rect;
    const cell = nearestCell(grid, { x: x + width / 2, y: y + height / 2 });
    if (cell) ref = grid.cellToWorld(cell);
  }
  return {
    grid: grid.kind, ref: { x: ref.x, y: ref.y }, rect: src.rect && { ...src.rect }, cells, elevation, walls, items,
    assets: doc.assets.all().filter((a) => used.has(a.key)),
  };
}

/** Quantos de cada tipo. */
export function clipCounts(clip: Clip): Partial<Record<AreaKind, number>> {
  const n: Partial<Record<AreaKind, number>> = {};
  if (clip.cells.length) n.terrain = clip.cells.length;
  if (clip.elevation.length) n.elevation = clip.elevation.length;
  if (clip.walls.length) n.walls = clip.walls.length;
  for (const { layer } of clip.items) n[layer] = (n[layer] ?? 0) + 1;
  return n;
}
