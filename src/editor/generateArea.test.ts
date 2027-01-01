import { describe, expect, it } from 'vitest';
import { EMPTY } from '../core/doc/terrain';
import { Editor } from './Editor';

function editor(kind: 'square' | 'hex' = 'square') {
  return new Editor({ name: 't', gridKind: kind, cols: 40, rows: 30, fill: 1, cellMeters: 1.5 });
}
const S = 32;
/** Área de 16 × 14 células, de (10, 8) a (25, 21). */
const A = { c0: 10, r0: 8, c1: 25, r1: 21 };
const select = (e: Editor) => e.selectCells({ col: A.c0, row: A.r0 }, { col: A.c1, row: A.r1 });
const insideCell = (c: number, r: number) => c >= A.c0 && c <= A.c1 && r >= A.r0 && r <= A.r1;
const insidePoint = (p: { x: number; y: number }) => p.x >= A.c0 * S && p.x <= (A.c1 + 1) * S && p.y >= A.r0 * S && p.y <= (A.r1 + 1) * S;

function outsideUntouched(e: Editor, fill: number) {
  for (let r = 0; r < 30; r++) for (let c = 0; c < 40; c++) if (!insideCell(c, r)) expect(e.doc.terrain.get(c, r)).toBe(fill);
}

describe('gerar só uma área', () => {
  it('masmorra fica toda dentro da seleção e o resto do mapa não muda', () => {
    const e = editor();
    e.doc.objects.put('fora', { id: 'fora', asset: 'mesa', x: 40, y: 40, rot: 0, scale: 1 });
    e.doc.objects.put('dentro', { id: 'dentro', asset: 'mesa', x: 12.5 * S, y: 10.5 * S, rot: 0, scale: 1 });
    e.doc.walls.put('wfora', { id: 'wfora', a: { x: 0, y: 0 }, b: { x: 64, y: 0 }, kind: 'wall' });
    select(e);
    expect(e.generateArea('dungeon', 7)).toBe(true);
    outsideUntouched(e, 1);
    expect(e.doc.objects.get('fora')).toBeDefined();
    expect(e.doc.objects.get('dentro')).toBeUndefined();
    expect(e.doc.walls.get('wfora')).toBeDefined();
    const made = e.doc.walls.all().filter((w) => w.id !== 'wfora');
    expect(made.length).toBeGreaterThan(3);
    for (const w of made) { expect(insidePoint(w.a)).toBe(true); expect(insidePoint(w.b)).toBe(true); }
    for (const o of e.doc.objects.all()) if (o.id !== 'fora') expect(insidePoint(o)).toBe(true);
    expect(e.doc.terrain.get(A.c0, A.r0)).toBe(EMPTY);
  });

  it('parede na borda da área é da vizinhança e fica', () => {
    const e = editor();
    const x = A.c0 * S;
    e.doc.walls.put('borda', { id: 'borda', a: { x, y: A.r0 * S }, b: { x, y: (A.r0 + 4) * S }, kind: 'wall' });
    select(e);
    e.generateArea('dungeon', 7);
    expect(e.doc.walls.get('borda')).toBeDefined();
  });

  it('um Ctrl+Z desfaz tudo, e gerar de novo troca o que a geração anterior fez', () => {
    const e = editor();
    select(e);
    e.generateArea('dungeon', 7);
    const first = e.doc.walls.all().length;
    select(e);
    e.generateArea('dungeon', 7);
    expect(e.doc.walls.all().length).toBe(first);
    e.undo();
    e.undo();
    expect(e.doc.walls.all()).toHaveLength(0);
    expect(e.doc.objects.all()).toHaveLength(0);
    for (let r = 0; r < 30; r++) for (let c = 0; c < 40; c++) expect(e.doc.terrain.get(c, r)).toBe(1);
  });

  it('não mexe na névoa nem nos tokens', () => {
    const e = editor();
    e.fogAll(true);
    e.doc.tokens.put('t', { id: 't', x: 12.5 * S, y: 10.5 * S, name: 'Heroi', color: 0, size: 1 } as never);
    select(e);
    const before = e.doc.fog.get(12, 10);
    e.generateArea('dungeon', 7);
    expect(e.doc.fog.get(12, 10)).toBe(before);
    expect(e.doc.tokens.get('t')).toBeDefined();
  });

  it('caverna funciona no grid hexagonal e só pinta células selecionadas', () => {
    const e = editor('hex');
    select(e);
    const cells = new Set(e.getState().area!.cells.map((c) => `${c.col},${c.row}`));
    expect(e.generateArea('cave', 3)).toBe(true);
    for (let r = 0; r < 30; r++) for (let c = 0; c < 40; c++) if (!cells.has(`${c},${r}`)) expect(e.doc.terrain.get(c, r)).toBe(1);
    expect([...cells].some((k) => { const [c, r] = k.split(',').map(Number); return e.doc.terrain.get(c, r) !== 1; })).toBe(true);
  });

  it('masmorra no grid hexagonal fica dentro da seleção, mesmo começando em linha ímpar', () => {
    for (const r0 of [8, 9]) {
      const e = editor('hex');
      e.selectCells({ col: A.c0, row: r0 }, { col: A.c1, row: A.r1 });
      const { grid } = e.doc;
      const cells = new Set(e.getState().area!.cells.map((c) => `${c.col},${c.row}`));
      const inside = (p: { x: number; y: number }) => { const c = grid.worldToCell(p); return !!c && cells.has(`${c.col},${c.row}`); };
      expect(e.generateArea('dungeon', 7)).toBe(true);
      for (let r = 0; r < 30; r++) for (let c = 0; c < 40; c++) if (!cells.has(`${c},${r}`)) expect(e.doc.terrain.get(c, r)).toBe(1);
      expect(e.doc.walls.all().length).toBeGreaterThan(10);
      // Cada parede separa piso de rocha, e o lado do piso está na área.
      for (const w of e.doc.walls.all()) {
        const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
        const sides = [-0.05, 0.05].map((k) => ({ x: w.a.x + dx / 2 - dy * k, y: w.a.y + dy / 2 + dx * k }));
        const floors = sides.map((p) => { const c = grid.worldToCell(p)!; return inside(p) && e.doc.terrain.get(c.col, c.row) !== EMPTY; });
        expect(floors.filter(Boolean).length).toBe(w.kind === 'door' ? 2 : 1);
      }
      for (const o of e.doc.objects.all()) expect(inside(o)).toBe(true);
    }
  });

  it('diz o que pode gerar, ou por que não pode', () => {
    const e = editor();
    select(e);
    expect(e.areaGenerators()).toEqual({ kinds: ['dungeon', 'cave'] });
    const hex = editor('hex');
    select(hex);
    expect(hex.areaGenerators().kinds).toEqual(['dungeon', 'cave']);
    e.selectCells({ col: 0, row: 0 }, { col: 5, row: 20 });
    expect(e.areaGenerators()).toMatchObject({ kinds: [], reason: expect.stringContaining('8 × 8') });
    select(e);
    e.setAreaFilter('terrain', false);
    expect(e.areaGenerators()).toMatchObject({ kinds: [], reason: expect.stringContaining('Terreno') });
    expect(e.generateArea('dungeon', 1)).toBe(false);
  });
});
