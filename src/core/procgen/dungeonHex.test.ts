import { describe, expect, it } from 'vitest';
import { EMPTY } from '../doc/terrain';
import { crossesSegment } from '../doc/walls';
import { HexGrid } from '../grid/HexGrid';
import type { Cell } from '../grid/GridSystem';
import { generate, GENERATORS, type GenParams } from './index';

/** Parâmetros de um mapa hexagonal; `row0` desloca a caixa, como em "gerar nesta área". */
function setup(seed: number, cols = 40, rows = 30, row0 = 0) {
  const world = new HexGrid(cols, rows + row0, 32);
  const p: GenParams = { cols, rows, cellSize: 32, seed, hex: true, center: (col, row) => world.cellToWorld({ col, row: row + row0 }) };
  const r = generate('dungeon', p);
  const floor = (c: Cell) => c.row >= row0 && r.terrain[(c.row - row0) * cols + c.col] !== EMPTY;
  const cells: Cell[] = [];
  for (let row = row0; row < row0 + rows; row++) for (let col = 0; col < cols; col++) if (floor({ col, row })) cells.push({ col, row });
  return { r, world, floor, cells };
}

/** Quantas células de piso se alcançam andando entre vizinhas sem cruzar as paredes dadas. */
function reach({ world, floor, cells }: ReturnType<typeof setup>, walls: { a: { x: number; y: number }; b: { x: number; y: number } }[]) {
  const key = (c: Cell) => `${c.col},${c.row}`;
  const seen = new Set([key(cells[0])]);
  const queue = [cells[0]];
  for (let i = 0; i < queue.length; i++) {
    const from = world.cellToWorld(queue[i]);
    for (const n of world.neighbors(queue[i])) {
      if (seen.has(key(n)) || !floor(n)) continue;
      const to = world.cellToWorld(n);
      if (walls.some((w) => crossesSegment(from, to, w.a, w.b))) continue;
      seen.add(key(n));
      queue.push(n);
    }
  }
  return seen.size;
}

const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;

describe('masmorra no grid hexagonal', () => {
  it('está liberada na lista de geradores', () => {
    expect(GENERATORS.find((g) => g.kind === 'dungeon')!.squareOnly).toBe(false);
  });

  for (const row0 of [0, 3]) {
    it(`paredes e portas ficam nas arestas dos hexágonos (linha inicial ${row0})`, () => {
      for (const seed of [1, 2, 3, 4, 5]) {
        const m = setup(seed, 40, 30, row0);
        const edges: { a: { x: number; y: number }; b: { x: number; y: number }; open: number }[] = [];
        for (const c of m.cells) {
          const poly = m.world.cellPolygon(c);
          poly.forEach((a, i) => {
            const b = poly[(i + 1) % 6];
            const found = edges.find((e) => (near(e.a, b) && near(e.b, a)));
            if (found) found.open++;
            else edges.push({ a, b, open: 0 });
          });
        }
        const same = (w: { a: { x: number; y: number }; b: { x: number; y: number } }, e: typeof edges[number]) =>
          (near(w.a, e.a) && near(w.b, e.b)) || (near(w.a, e.b) && near(w.b, e.a));
        const walls = m.r.walls.filter((w) => w.kind === 'wall');
        const doors = m.r.walls.filter((w) => w.kind === 'door');
        // Uma parede para cada aresta entre piso e rocha, e só nelas.
        expect(walls.length).toBe(edges.filter((e) => e.open === 0).length);
        for (const w of walls) expect(edges.some((e) => e.open === 0 && same(w, e))).toBe(true);
        for (const d of doors) {
          expect(edges.some((e) => e.open === 1 && same(d, e))).toBe(true);
          // As duas pontas encostam em parede: não dá para contornar a porta.
          for (const end of [d.a, d.b]) expect(walls.some((w) => near(w.a, end) || near(w.b, end))).toBe(true);
        }
        expect(doors.length).toBeGreaterThan(0);
      }
    });
  }

  it('todo o piso é alcançável (portas abertas) e as paredes não o cortam', () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const m = setup(seed);
      expect(m.cells.length).toBeGreaterThan(80);
      expect(reach(m, m.r.walls.filter((w) => w.kind === 'wall'))).toBe(m.cells.length);
    }
  });

  it('objetos caem em cima do piso e a semente repete o mapa', () => {
    const m = setup(9);
    expect(m.r.objects.length).toBeGreaterThan(0);
    for (const o of m.r.objects) expect(m.floor(m.world.worldToCell(o)!)).toBe(true);
    expect(setup(9).r).toEqual(m.r);
  });

  it('funciona em mapas pequenos', () => {
    const m = setup(1, 8, 8);
    expect(reach(m, m.r.walls.filter((w) => w.kind === 'wall'))).toBe(m.cells.length);
  });
});
