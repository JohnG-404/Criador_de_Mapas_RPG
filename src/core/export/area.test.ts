import { describe, expect, it } from 'vitest';
import { HexGrid } from '../grid/HexGrid';
import { SquareGrid } from '../grid/SquareGrid';
import { exportFrame, imageScale, wholeMap } from './area';

describe('trecho exportado', () => {
  const grid = new SquareGrid(60, 40, 32);

  it('acerta para as células com o centro dentro da seleção', () => {
    // Pega meia coluna 2 (centro fora) e um pedaço da coluna 6 (centro dentro).
    expect(exportFrame(grid, { x: 90, y: 64, width: 125, height: 96 })).toEqual({ x: 96, y: 64, width: 128, height: 96, col: 3, row: 2, cols: 4, rows: 3 });
  });

  it('corta o que passa da borda do mapa', () => {
    expect(exportFrame(grid, { x: -500, y: -500, width: 9000, height: 9000 })).toEqual(wholeMap(grid));
  });

  it('devolve null fora do mapa ou sem nenhum centro dentro', () => {
    expect(exportFrame(grid, { x: -500, y: 0, width: 100, height: 100 })).toBeNull();
    expect(exportFrame(grid, { x: 33, y: 33, width: 5, height: 5 })).toBeNull();
  });

  it('no hexágono, contém as células inteiras', () => {
    const hex = new HexGrid(20, 20, 32);
    const a = hex.cellToWorld({ col: 3, row: 4 }), b = hex.cellToWorld({ col: 6, row: 7 });
    const f = exportFrame(hex, { x: a.x - 17, y: a.y - 1, width: b.x - a.x + 34, height: b.y - a.y + 2 })!;
    expect(f).toMatchObject({ row: 4, rows: 4 });
    for (const p of [...hex.cellPolygon({ col: 3, row: 4 }), ...hex.cellPolygon({ col: 6, row: 7 })]) {
      expect(p.x).toBeGreaterThanOrEqual(f.x - 1e-6);
      expect(p.x).toBeLessThanOrEqual(f.x + f.width + 1e-6);
      expect(p.y).toBeGreaterThanOrEqual(f.y - 1e-6);
      expect(p.y).toBeLessThanOrEqual(f.y + f.height + 1e-6);
    }
  });
});

describe('escala da imagem', () => {
  it('mapa inteiro em 2×, trecho pequeno mais nítido, e nunca acima do limite', () => {
    const r = (width: number, height = 100) => ({ x: 0, y: 0, width, height });
    expect(imageScale(r(1920), true)).toBe(2);
    expect(imageScale(r(320), true)).toBe(2);
    expect(imageScale(r(320), false)).toBe(4);
    expect(imageScale(r(1280), false)).toBe(3);
    expect(imageScale(r(16384), false)).toBe(0.5);
  });
});
