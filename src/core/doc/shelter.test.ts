import { describe, expect, it } from 'vitest';
import type { GridSystem, Point } from '../grid/GridSystem';
import { HexGrid } from '../grid/HexGrid';
import { SquareGrid } from '../grid/SquareGrid';
import { findShelter } from './shelter';
import { distToSegment, rectangleSegments, snapToVertex, type WallSegment } from './walls';

const toWalls = (segs: [Point, Point][]): WallSegment[] => segs.map(([a, b], i) => ({ id: `w${i}`, a, b, kind: 'wall' }));
const ring = (pts: Point[]) => toWalls(pts.map((a, i) => [a, pts[(i + 1) % pts.length]]));
const P = (c: number, r: number) => ({ x: c * 32, y: r * 32 });
const room = (x0: number, y0: number, x1: number, y1: number) => toWalls(rectangleSegments(P(x0, y0), P(x1, y1)));
const area = (poly: Point[]) => Math.abs(poly.reduce((s, p, i) => {
  const q = poly[(i + 1) % poly.length];
  return s + p.x * q.y - q.x * p.y;
}, 0)) / 2;
/** Área protegida, em células do grid quadrado. */
const dry = (grid: GridSystem, walls: WallSegment[]) => (findShelter(grid, walls)?.areas.reduce((s, p) => s + area(p), 0) ?? 0) / 1024;

/** Compara a proteção com a resposta certa em pontos espalhados pelo mapa, longe das paredes. */
function check(grid: GridSystem, walls: WallSegment[], inside: (p: Point) => boolean, margin = 0.5) {
  const shelter = findShelter(grid, walls);
  const { width, height } = grid.worldBounds();
  const wrong: Point[] = [];
  for (let x = 1.3; x < width; x += 3.7) {
    for (let y = 1.7; y < height; y += 3.1) {
      const p = { x, y };
      if (walls.some((w) => distToSegment(p, w.a, w.b) < margin)) continue;
      if ((shelter?.at(p) ?? false) !== inside(p)) wrong.push(p);
    }
  }
  expect(wrong).toEqual([]);
}
const within = (a: Point, b: Point) => (p: Point) =>
  p.x > Math.min(a.x, b.x) && p.x < Math.max(a.x, b.x) && p.y > Math.min(a.y, b.y) && p.y < Math.max(a.y, b.y);

describe('salas fechadas no grid quadrado', () => {
  const grid = new SquareGrid(20, 12, 32);

  it('protege só o lado de dentro; a porta aberta conta como fechada', () => {
    const walls = room(3, 3, 7, 6);
    check(grid, walls, within(P(3, 3), P(7, 6)));
    expect(dry(grid, walls)).toBeCloseTo(12);
    walls[0] = { ...walls[0], kind: 'door', open: true };
    expect(dry(grid, walls)).toBeCloseTo(12);
  });

  it('sala com um vão não protege; sem paredes, nada', () => {
    expect(findShelter(grid, room(3, 3, 7, 6).slice(1))).toBeNull();
    // Vão de uma célula no meio de uma parede.
    expect(findShelter(grid, [...room(3, 3, 7, 6).slice(1), ...toWalls([[P(3, 3), P(4, 3)], [P(5, 3), P(7, 3)]])])).toBeNull();
    expect(findShelter(grid, [])).toBeNull();
  });

  it('sala encostada na borda do mapa protege, se tiver parede também na borda', () => {
    expect(dry(grid, room(0, 0, 4, 4))).toBeCloseTo(16);
    expect(findShelter(grid, room(0, 0, 4, 4).filter((w) => !(w.a.x === 0 && w.b.x === 0)))).toBeNull();
  });

  it('paredes na diagonal, pelo centro das células, também fecham a sala', () => {
    const walls = ring([P(8, 1), P(12, 5), P(8, 9), P(4, 5)]);
    check(grid, walls, (p) => Math.abs(p.x - 256) + Math.abs(p.y - 160) < 128);
    expect(findShelter(grid, walls.slice(1))).toBeNull();
  });
});

describe('salas fechadas no grid hexagonal', () => {
  const grid = new HexGrid(16, 14, 32);
  const snap = (x: number, y: number) => snapToVertex(grid, { x, y });

  it('um hexágono cercado', () => {
    const walls = ring(grid.cellPolygon({ col: 5, row: 5 }));
    const s = findShelter(grid, walls)!;
    expect(s.areas).toHaveLength(1);
    expect(s.at(grid.cellToWorld({ col: 5, row: 5 }))).toBe(true);
    expect(s.at(grid.cellToWorld({ col: 6, row: 5 }))).toBe(false);
  });

  it('salas retangulares em qualquer posição: seco dentro até a parede e chuva fora', () => {
    for (let x = 40; x < 200; x += 13) {
      for (let y = 40; y < 150; y += 22) {
        const a = snap(x, y), b = snap(x + 170, y + 140);
        check(grid, toWalls(rectangleSegments(a, b)), within(a, b));
      }
    }
  });

  it('sala com uma parede a menos ou com um vão não protege', () => {
    const a = snap(100, 80), b = snap(270, 220);
    const segs = rectangleSegments(a, b);
    for (let i = 0; i < 4; i++) expect(findShelter(grid, toWalls(segs.filter((_, j) => j !== i)))).toBeNull();
    const [tl, tr] = segs[0];
    const gap: [Point, Point][] = [[tl, { x: tl.x + 48, y: tl.y }], [{ x: tl.x + 80, y: tl.y }, tr]];
    expect(findShelter(grid, toWalls([...gap, ...segs.slice(1)]))).toBeNull();
  });

  it('corredor estreito aberto numa ponta e parede solta continuam na chuva', () => {
    const a = snap(100, 60), b = snap(132, 300);
    expect(findShelter(grid, toWalls(rectangleSegments(a, b).filter((_, i) => i !== 0)))).toBeNull();
    expect(findShelter(grid, toWalls([[snap(100, 60), snap(100, 300)], [snap(200, 60), snap(330, 200)], [snap(40, 100), snap(400, 100)]]))).toBeNull();
  });

  it('sala encostada na borda do mapa', () => {
    const a = snap(0, 0), b = snap(150, 140);
    check(grid, toWalls(rectangleSegments(a, b)), within(a, b));
  });

  it('duas salas vizinhas: abrir uma não abre a outra', () => {
    const a = snap(64, 80), b = snap(192, 220), c = snap(320, 80);
    const left = rectangleSegments(a, b);
    const right: [Point, Point][] = [[{ x: b.x, y: a.y }, { x: c.x, y: a.y }], [{ x: b.x, y: b.y }, { x: c.x, y: b.y }]];
    check(grid, toWalls([...left, ...right]), within(a, b));
  });
});
