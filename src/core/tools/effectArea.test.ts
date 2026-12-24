import { describe, expect, it } from 'vitest';
import { FOG_HIDDEN, MapDocument } from '../doc/MapDocument';
import { shownToPlayers } from '../doc/playerSight';
import { HexGrid } from '../grid/HexGrid';
import { SquareGrid } from '../grid/SquareGrid';
import type { GridSystem } from '../grid/GridSystem';
import { AREA_SHAPES, areaLabel, effectArea, snapAreaOrigin, tokensInArea, type AreaShape } from './effectArea';

const sq = new SquareGrid(20, 20, 32);
const at = (col: number, row: number, g: GridSystem = sq) => g.cellToWorld({ col, row });
const area = (s: AreaShape, a: [number, number], b: [number, number]) => effectArea(sq, s, at(...a), at(...b))!;
const has = (r: { hit: ReadonlySet<number> }, col: number, row: number) => r.hit.has(row * 20 + col);

describe('áreas de efeito', () => {
  it('círculo num canto cobre o raio exato (bola de fogo de 6 m: 4 células de cada lado)', () => {
    const o = snapAreaOrigin(sq, 'circle', { x: 10 * 32 + 3, y: 10 * 32 - 2 })!;
    expect(o).toEqual({ x: 320, y: 320 });
    const r = effectArea(sq, 'circle', o, at(13, 10))!;
    expect(r.size).toBe(4);
    expect([has(r, 6, 10), has(r, 13, 9), has(r, 5, 10), has(r, 14, 10), has(r, 6, 6)]).toEqual([true, true, false, false, false]);
    expect(areaLabel(r, 1.5)).toBe('Raio de 6 m (20 pés)');
  });

  it('círculo no centro de uma célula conta a partir da borda dela', () => {
    const r = area('circle', [10, 10], [12, 10]);
    expect(r.size).toBe(2);
    expect([has(r, 10, 10), has(r, 8, 10), has(r, 7, 10), has(r, 12, 12)]).toEqual([true, true, false, false]);
  });

  it('cone abre com a distância e poupa a célula de origem', () => {
    const r = area('cone', [5, 5], [8, 5]);
    expect(r.size).toBe(3);
    expect(r.cells.map((c) => `${c.col},${c.row}`).sort()).toEqual(['6,5', '7,4', '7,5', '7,6', '8,4', '8,5', '8,6']);
  });

  it('linha tem uma célula de largura, também na diagonal', () => {
    expect(area('line', [2, 2], [6, 2]).cells).toEqual([3, 4, 5, 6].map((col) => ({ col, row: 2 })));
    expect(area('line', [2, 2], [5, 5]).cells).toEqual([3, 4, 5].map((n) => ({ col: n, row: n })));
  });

  it('quadrado cresce da célula de origem para o lado do arraste', () => {
    const r = area('square', [10, 10], [8, 9]);
    expect(r.size).toBe(3);
    expect(r.cells).toHaveLength(9);
    expect([has(r, 8, 8), has(r, 10, 10), has(r, 11, 10)]).toEqual([true, true, false]);
  });

  it('em qualquer direção e nos dois grids, a célula da ponta é atingida e nada sai do mapa', () => {
    for (const g of [sq, new HexGrid(20, 20, 32)]) {
      for (const { id } of AREA_SHAPES) {
        for (let row = 0; row < 20; row++) for (let col = 0; col < 20; col++) {
          if (col === 9 && row === 9) continue;
          const r = effectArea(g, id, at(9, 9, g), at(col, row, g))!;
          expect(r.hit.has(row * 20 + col), `${g.kind} ${id} ${col},${row}`).toBe(true);
          expect(r.cells.every((c) => c.col >= 0 && c.row >= 0 && c.col < 20 && c.row < 20)).toBe(true);
        }
      }
    }
  });

  it('sem arrastar não há área', () => {
    for (const { id } of AREA_SHAPES) expect(effectArea(sq, id, at(3, 3), at(3, 3))).toBeNull();
  });

  it('token grande é atingido por qualquer parte dele; o médio, só na própria célula', () => {
    const line = area('line', [2, 2], [8, 2]);
    const token = (name: string, col: number, row: number, size: number) => ({ name, ...at(col, row), size });
    const list = [token('dentro', 5, 2, 1), token('ao lado', 5, 3, 1), token('ogro', 7, 3, 2), token('longe', 7, 5, 2), token('origem', 2, 2, 1)];
    expect(tokensInArea(sq, line, list).map((t) => t.name)).toEqual(['dentro', 'ogro']);
  });

  it('inimigo na névoa não é revelado aos jogadores', () => {
    const doc = new MapDocument({ name: 'm', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    doc.fog.set(3, 3, FOG_HIDDEN);
    const p = doc.grid.cellToWorld({ col: 3, row: 3 });
    const t = { id: 'a', name: 'a', ...p, size: 1, color: '#fff' };
    expect(shownToPlayers(doc)(t)).toBe(false);
    expect(shownToPlayers(doc)({ ...t, pc: true })).toBe(true);
    expect(shownToPlayers(doc)({ ...t, ...doc.grid.cellToWorld({ col: 4, row: 3 }) })).toBe(true);
  });
});
