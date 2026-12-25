import { describe, expect, it } from 'vitest';
import { HexGrid } from './HexGrid';
import { SquareGrid } from './SquareGrid';
import type { Point } from './GridSystem';
import { cellSides, cornerOf, stepCell, stepCorner, stepSide, towardsSide } from './steps';
import { nearestEdge } from '../doc/walls';

const L = { x: -1, y: 0 }, R = { x: 1, y: 0 }, U = { x: 0, y: -1 }, D = { x: 0, y: 1 };
const square = new SquareGrid(6, 5, 32), hex = new HexGrid(6, 5, 32);

describe('passos do cursor do teclado', () => {
  it('para na borda do mapa', () => {
    expect(stepCell(square, { col: 0, row: 0 }, L)).toEqual({ col: 0, row: 0 });
    expect(stepCell(square, { col: 0, row: 0 }, D)).toEqual({ col: 0, row: 1 });
  });

  it('com Porta, a seta escolhe o lado e depois muda de célula', () => {
    let s = { cell: { col: 2, row: 2 }, side: 0 };
    s = stepSide(square, s.cell, s.side, R);
    expect([s.cell.col, cellSides(square)[s.side].name]).toEqual([2, 'à direita']);
    s = stepSide(square, s.cell, s.side, R);
    expect(s.cell.col).toBe(3);
    s = stepSide(square, s.cell, s.side, L);
    expect([s.cell.col, cellSides(square)[s.side].name]).toEqual([3, 'à esquerda']);
  });

  it('no hexágono, as setas chegam aos seis lados', () => {
    const seen = new Set<string>(['0']);
    const queue = [0];
    while (queue.length) {
      const side = queue.shift()!;
      for (const d of [L, R, U, D]) {
        const n = stepSide(hex, { col: 2, row: 2 }, side, d);
        if (n.cell.col === 2 && n.cell.row === 2 && !seen.has(String(n.side))) { seen.add(String(n.side)); queue.push(n.side); }
      }
    }
    expect(seen.size).toBe(6);
  });

  it.each([['quadrado', square], ['hexagonal', hex]] as const)('o ponto de cada lado acha a borda daquele lado (%s)', (_n, grid) => {
    const c = { col: 2, row: 2 };
    for (const s of cellSides(grid)) {
      const e = nearestEdge(grid, towardsSide(grid, c, s, 0.8))!;
      const mid = towardsSide(grid, c, s, 1);
      expect((e.a.x + e.b.x) / 2).toBeCloseTo(mid.x, 1);
      expect((e.a.y + e.b.y) / 2).toBeCloseTo(mid.y, 1);
    }
  });

  const walk = (grid: SquareGrid | HexGrid, from: Point, dir: Point, n: number) => {
    let p = from;
    const path = [p];
    for (let i = 0; i < n; i++) {
      p = stepCorner(grid, p, grid.worldToCell({ x: Math.min(p.x + 1, grid.worldBounds().width - 2), y: Math.min(p.y + 1, grid.worldBounds().height - 2) }) ?? { col: 0, row: 0 }, dir, from.x);
      path.push(p);
    }
    return path;
  };

  it('os cantos vão de uma ponta à outra do mapa quadrado', () => {
    const start = cornerOf(square, { col: 0, row: 0 });
    expect(start).toEqual({ x: 0, y: 0 });
    expect(walk(square, start, R, 9).at(-1)).toEqual({ x: 6 * 32, y: 0 });
    expect(walk(square, start, D, 9).at(-1)).toEqual({ x: 0, y: 5 * 32 });
  });

  it('descer pelos cantos do hexágono não escorrega para o lado', () => {
    const start = cornerOf(hex, { col: 3, row: 0 });
    const path = walk(hex, start, D, 7);
    expect(path.at(-1)!.y).toBeGreaterThan(start.y + 90);
    for (const p of path) expect(Math.abs(p.x - start.x)).toBeLessThanOrEqual(16.1);
  });
});
