import { describe, expect, it } from 'vitest';
import { HexGrid } from '../grid/HexGrid';
import { SquareGrid } from '../grid/SquareGrid';
import { constrainCell, roundRoomSegments, shapeCells, squarePoint } from './shapes';

const grid = new SquareGrid(20, 20, 32);
const hex = new HexGrid(20, 20, 32);
const full = { fill: true, size: 1 };
const c = (col: number, row: number) => ({ col, row });

/** Desenho das células, linha a linha, para comparar com o esperado. */
function picture(cells: { col: number; row: number }[], w: number, h: number) {
  const set = new Set(cells.map((x) => `${x.col},${x.row}`));
  return Array.from({ length: h }, (_, row) => Array.from({ length: w }, (_, col) => (set.has(`${col},${row}`) ? '#' : '.')).join(''));
}

describe('formas em células', () => {
  it('retângulo cheio, em qualquer direção', () => {
    expect(shapeCells(grid, 'rect', c(6, 5), c(3, 4), full)).toHaveLength(8);
    expect(shapeCells(hex, 'rect', c(3, 4), c(6, 5), full)).toHaveLength(8);
  });

  it('borda com a grossura do pincel', () => {
    expect(picture(shapeCells(grid, 'rect', c(0, 0), c(4, 3), { fill: false, size: 1 }), 5, 4)).toEqual(['#####', '#...#', '#...#', '#####']);
    expect(shapeCells(grid, 'rect', c(2, 2), c(8, 8), { fill: false, size: 2 })).toHaveLength(49 - 9);
    // Mais grossa que a forma: vira cheia, sem repetir células.
    expect(shapeCells(grid, 'rect', c(2, 2), c(4, 4), { fill: false, size: 9 })).toHaveLength(9);
  });

  it('círculo redondo mesmo quando é pequeno', () => {
    expect(picture(shapeCells(grid, 'ellipse', c(0, 0), c(2, 2), full), 3, 3)).toEqual(['.#.', '###', '.#.']);
    expect(picture(shapeCells(grid, 'ellipse', c(0, 0), c(5, 5), full), 6, 6)).toEqual(['..##..', '.####.', '######', '######', '.####.', '..##..']);
    expect(shapeCells(grid, 'ellipse', c(3, 3), c(3, 3), full)).toEqual([c(3, 3)]);
    expect(shapeCells(hex, 'ellipse', c(3, 3), c(3, 3), full)).toEqual([c(3, 3)]);
  });

  it('linha liga as duas pontas', () => {
    expect(shapeCells(grid, 'line', c(1, 1), c(4, 4), full)).toEqual([c(1, 1), c(2, 2), c(3, 3), c(4, 4)]);
    const cells = shapeCells(hex, 'line', c(2, 2), c(9, 6), full);
    expect(cells[0]).toEqual(c(2, 2));
    expect(cells.at(-1)).toEqual(c(9, 6));
  });

  it('Shift dá quadrado, círculo e linha certos, sem sair do mapa', () => {
    expect(constrainCell(grid, 'rect', c(2, 2), c(8, 4))).toEqual(c(8, 8));
    expect(constrainCell(grid, 'ellipse', c(10, 17), c(4, 18))).toEqual(c(8, 19));
    expect(constrainCell(grid, 'line', c(2, 2), c(9, 3))).toEqual(c(9, 2));
    expect(constrainCell(grid, 'line', c(17, 2), c(19, 4))).toEqual(c(19, 4));
    expect(squarePoint(grid, { x: 64, y: 64 }, { x: 160, y: 96 })).toEqual({ x: 160, y: 160 });
  });
});

describe('sala redonda', () => {
  it('fecha o contorno em vértices do grid, com trechos retos para portas', () => {
    const segs = roundRoomSegments(grid, { x: 64, y: 64 }, { x: 256, y: 256 });
    segs.forEach(([, b], i) => expect(segs[(i + 1) % segs.length][0]).toEqual(b));
    for (const [a] of segs) { expect(a.x % 32).toBe(0); expect(a.y % 32).toBe(0); }
    expect(segs).toHaveLength(8);
    expect(segs.filter(([a, b]) => a.x === b.x || a.y === b.y)).toHaveLength(4);
  });

  it('também no hexagonal, e nada numa caixa sem área', () => {
    expect(roundRoomSegments(hex, { x: 64, y: 64 }, { x: 256, y: 256 }).length).toBeGreaterThan(5);
    expect(roundRoomSegments(grid, { x: 64, y: 64 }, { x: 64, y: 64 })).toEqual([]);
  });
});
