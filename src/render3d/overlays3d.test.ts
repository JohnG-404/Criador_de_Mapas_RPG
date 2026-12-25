import { describe, expect, it } from 'vitest';
import { MapDocument } from '../core/doc/MapDocument';
import { describeArea } from '../core/tools/areaHits';
import { areaCells, drapeLoop, labelFlipped } from './overlays3d';

const doc = (gridKind: 'square' | 'hex') => new MapDocument({ name: 't', gridKind, cols: 20, rows: 16, fill: 1, cellMeters: 1.5 });

describe('áreas de efeito no 3D', () => {
  it('conta as mesmas células e tokens do 2D, e só destaca os permitidos', () => {
    const d = doc('square');
    const at = (col: number, row: number) => d.grid.cellToWorld({ col, row });
    const put = (id: string, col: number, row: number) => d.tokens.put(id, { id, name: id, ...at(col, row), size: 1, color: '#fff' });
    put('a', 6, 5); put('b', 7, 5); put('longe', 15, 12);
    const area = describeArea(d, 'circle', at(5, 5), at(8, 5), 'gm', () => true)!;
    expect(area.tokens.map((t) => t.id)).toEqual(['a', 'b']);
    expect(area.text).toBe('Raio de 4,5 m (15 pés) · 2 tokens');
    const one = describeArea(d, 'circle', at(5, 5), at(8, 5), 'gm', (t) => t.id !== 'b')!;
    expect(one.tokens.map((t) => t.id)).toEqual(['a']);
    expect(one.text).toMatch(/ · 1 token$/);
    expect(describeArea(d, 'circle', at(5, 5), at(5, 5), 'gm', () => true)).toBeNull();
  });

  it.each(['square', 'hex'] as const)('cobre a superfície das células, virada para cima (%s)', (kind) => {
    const d = doc(kind);
    const at = (col: number, row: number) => d.grid.cellToWorld({ col, row });
    const { area } = describeArea(d, 'circle', at(8, 8), at(11, 8), 'gm', () => true)!;
    const p = areaCells(d, area, (x) => x * 0.1, true).fill.attributes.position;
    let sum = 0;
    for (let i = 0; i < p.count; i += 3) {
      const [ax, az, bx, bz, cx, cz] = [0, 1, 2].flatMap((k) => [p.getX(i + k), p.getZ(i + k)]);
      const up = ((bz - az) * (cx - ax) - (bx - ax) * (cz - az)) / 2;
      expect(up).toBeGreaterThan(0);
      sum += up;
      expect(p.getY(i)).toBeCloseTo(ax * 0.1);
    }
    const poly = d.grid.cellPolygon({ col: 8, row: 8 });
    const one = Math.abs(poly.reduce((s, a, i) => { const b = poly[(i + 1) % poly.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2 / d.grid.cellSize ** 2;
    expect(sum).toBeCloseTo(one * area.cells.length, 3);
  });

  it('o contorno acompanha o relevo em passos de meia célula', () => {
    const square = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    expect(drapeLoop(square, () => 0, false)).toHaveLength(4 * 6);
    expect(drapeLoop(square, (x) => x, true)).toHaveLength(16 * 6);
  });
});

describe('rótulos no 3D', () => {
  it('viram quando a câmera dá a volta, sem piscar quando estão de lado', () => {
    const front = { x: 0, z: -1 }, back = { x: 0, z: 1 };
    expect(labelFlipped(0, front, false)).toBe(false);
    expect(labelFlipped(0, back, false)).toBe(true);
    expect(labelFlipped(180, front, false)).toBe(true);
    expect(labelFlipped(90, front, false)).toBe(false);
    expect(labelFlipped(90, front, true)).toBe(true);
  });
});
