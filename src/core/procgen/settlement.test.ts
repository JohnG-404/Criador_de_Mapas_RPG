import { describe, expect, it } from 'vitest';
import { objectAsset } from '../doc/objects';
import { cleanPaths, hitPath } from '../doc/paths';
import { crossesSegment } from '../doc/walls';
import { chapelPlan, doorway, housePlan, itemSize, overlaps, shedPlan, stamp, tavernPlan, type Plan } from './building';
import { generate, type GeneratorKind, type GenParams, type GenResult } from './index';
import { createRng } from './rng';

const S = 32;
const params = (seed: number, cols: number, rows: number): GenParams => ({
  cols, rows, cellSize: S, seed, hex: false, center: (c, r) => ({ x: (c + 0.5) * S, y: (r + 0.5) * S }),
});
const KINDS: GeneratorKind[] = ['village', 'tavern', 'house'];
const FLOORS = new Set([4, 12]); // pisos de dentro das construções

/** Células alcançadas a pé a partir do canto do mapa, com as portas abertas ou fechadas. */
function walk(r: GenResult, cols: number, rows: number, open: boolean) {
  const walls = r.walls.filter((w) => w.kind === 'wall' || !open);
  // Arestas bloqueadas entre células vizinhas: rápido para mapas grandes.
  const shut = new Set<string>();
  for (const w of walls) {
    const [x0, y0, x1, y1] = [w.a.x, w.a.y, w.b.x, w.b.y].map((v) => v / S);
    if (y0 === y1) for (let x = Math.min(x0, x1); x < Math.max(x0, x1); x++) shut.add(`h${x},${y0}`);
    else for (let y = Math.min(y0, y1); y < Math.max(y0, y1); y++) shut.add(`v${x0},${y}`);
  }
  const seen = new Uint8Array(cols * rows);
  const stack = [0];
  seen[0] = 1;
  while (stack.length) {
    const i = stack.pop()!, x = i % cols, y = (i / cols) | 0;
    for (const [nx, ny, edge] of [[x + 1, y, `v${x + 1},${y}`], [x - 1, y, `v${x},${y}`], [x, y + 1, `h${x},${y + 1}`], [x, y - 1, `h${x},${y}`]] as [number, number, string][]) {
      const j = ny * cols + nx;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows || shut.has(edge) || seen[j]) continue;
      seen[j] = 1;
      stack.push(j);
    }
  }
  return seen;
}

describe.each(KINDS)('gerador %s', (kind) => {
  it('mesma semente gera o mesmo mapa; semente diferente, outro', () => {
    const a = generate(kind, params(7, 60, 40));
    expect(generate(kind, params(7, 60, 40))).toEqual(a);
    expect(generate(kind, params(8, 60, 40))).not.toEqual(a);
  });

  it('todo cômodo é alcançável pelas portas e fechado por paredes', () => {
    for (const [cols, rows] of [[60, 40], [36, 30], [24, 20], [40, 64], [14, 12]]) for (let seed = 1; seed <= 12; seed++) {
      const r = generate(kind, params(seed, cols, rows));
      const open = walk(r, cols, rows, true), closed = walk(r, cols, rows, false);
      expect([...open].every(Boolean), `${cols}x${rows} semente ${seed}`).toBe(true);
      r.terrain.forEach((t, i) => { if (FLOORS.has(t)) expect(closed[i], `célula ${i}, semente ${seed}`).toBe(0); });
      expect(r.terrain.some((t) => FLOORS.has(t))).toBe(true);
    }
  });

  it('objetos existem no catálogo e ficam dentro do mapa; ruas não entram nas casas', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = generate(kind, params(seed, 60, 40));
      for (const o of r.objects) {
        expect(objectAsset(o.asset), o.asset).toBeDefined();
        expect(o.x > 0 && o.y > 0 && o.x < 60 * S && o.y < 40 * S, `${o.asset} ${o.x},${o.y}`).toBe(true);
      }
      const paths = r.paths!.map((p, i) => ({ ...p, id: `c${i}` }));
      // O arquivo salvo aceita as ruas como estão.
      expect(cleanPaths(paths)).toEqual(paths);
      r.terrain.forEach((t, i) => {
        if (FLOORS.has(t)) expect(paths.some((p) => hitPath(p, S, { x: ((i % 60) + 0.5) * S, y: (Math.floor(i / 60) + 0.5) * S }))).toBe(false);
      });
    }
  });

  it('funciona em qualquer tamanho de mapa', () => {
    for (const [cols, rows] of [[1, 1], [2, 9], [3, 3], [5, 4], [6, 30], [8, 8], [100, 5], [15, 15], [150, 20]]) {
      for (let seed = 1; seed <= 4; seed++) expect(generate(kind, params(seed, cols, rows)).terrain.length).toBe(cols * rows);
    }
  });
});

describe('vila', () => {
  it('tem praça, ruas e várias construções com porta para fora', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = generate('village', params(seed, 60, 40));
      const outside = walk(r, 60, 40, false);
      const cell = (x: number, y: number) => outside[Math.floor(y / S) * 60 + Math.floor(x / S)];
      const street = r.walls.filter((w) => {
        if (w.kind !== 'door') return false;
        const x = (w.a.x + w.b.x) / 2, y = (w.a.y + w.b.y) / 2, dx = w.a.x === w.b.x ? 1 : 0;
        return cell(x + dx, y + 1 - dx) !== cell(x - dx, y - 1 + dx);
      });
      expect(street.length, `semente ${seed}`).toBeGreaterThanOrEqual(6);
      expect(r.paths!.length).toBeGreaterThan(street.length);
      expect(r.objects.some((o) => o.asset === 'barraca')).toBe(true);
      expect(r.objects.some((o) => o.asset === 'balcao')).toBe(true);
    }
  });
});

describe('móveis', () => {
  const box = (i: Plan['items'][number]) => { const { w, h } = itemSize(i); return { x: i.x - w / 2, y: i.y - h / 2, w, h }; };
  const plans: [string, (seed: number) => Plan][] = [
    ['casa', (s) => housePlan(createRng(s), 5 + (s % 12), 5 + (s % 8))],
    ['taverna', (s) => tavernPlan(createRng(s), 10 + (s % 14), 7 + (s % 11))],
    ['capela', (s) => chapelPlan(createRng(s), 6, 9)],
    ['depósito', (s) => shedPlan(createRng(s), 4 + (s % 3), 4 + (s % 2))],
  ];

  it.each(plans)('%s: nada tapa as portas nem atravessa as paredes', (_, make) => {
    for (let seed = 1; seed <= 60; seed++) {
      const plan = make(seed);
      for (const i of plan.items) {
        const b = box(i);
        for (const d of plan.doors) if (i.asset !== 'tapete') expect(overlaps(b, doorway(d), -0.01), `${i.asset} na porta, semente ${seed}`).toBe(false);
        expect(plan.rooms.some((r) => b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h), `${i.asset} fora do cômodo, semente ${seed}`).toBe(true);
      }
    }
  });

  it('casa tem onde dormir e taverna tem balcão e mesas', () => {
    for (let seed = 1; seed <= 40; seed++) {
      expect(housePlan(createRng(seed), 6, 6).items.some((i) => i.asset.startsWith('cama')), `casa ${seed}`).toBe(true);
      const tavern = tavernPlan(createRng(seed), 16, 13).items.map((i) => i.asset);
      expect(tavern).toContain('balcao');
      expect(tavern.filter((a) => a.startsWith('mesa')).length).toBeGreaterThan(3);
      expect(tavern.filter((a) => a.startsWith('cama')).length).toBeGreaterThanOrEqual(4);
    }
  });

  it('a frente gira com a construção e os móveis continuam do lado de dentro', () => {
    const plan = housePlan(createRng(4), 8, 6);
    const outs = [0, 1, 2, 3].map((turn) => {
      const out: GenResult = { terrain: new Uint8Array(400), walls: [], objects: [] };
      const b = stamp(out, 20, S, plan, 5, 5, turn, true);
      for (const o of out.objects) expect(out.terrain[Math.floor(o.y / S) * 20 + Math.floor(o.x / S)]).not.toBe(0);
      // Do meio da porta para fora não há parede; para dentro há piso.
      const inside = out.terrain[Math.floor(b.door.y - b.out.y * 0.5) * 20 + Math.floor(b.door.x - b.out.x * 0.5)];
      expect(FLOORS.has(inside)).toBe(true);
      const p = { x: (b.door.x - b.out.x * 0.5) * S, y: (b.door.y - b.out.y * 0.5) * S }, q = { x: (b.door.x + b.out.x * 0.5) * S, y: (b.door.y + b.out.y * 0.5) * S };
      expect(out.walls.filter((w) => w.kind === 'wall' && crossesSegment(p, q, w.a, w.b))).toEqual([]);
      return b.out;
    });
    expect(outs).toEqual([{ x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: 0 }]);
  });
});

it('vila no maior mapa sai em tempo razoável', () => {
  const t = performance.now();
  generate('village', params(3, 300, 300));
  const ms = performance.now() - t;
  if (process.env.TEMPO) console.log(`300x300: ${ms.toFixed(0)} ms`);
  expect(ms).toBeLessThan(5000);
});
