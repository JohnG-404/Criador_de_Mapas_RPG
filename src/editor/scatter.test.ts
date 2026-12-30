import { describe, expect, it } from 'vitest';
import { WATER_ID } from '../core/doc/terrain';
import { createRng } from '../core/procgen/rng';
import { objectRadius } from '../core/tools/scatter';
import { Editor } from './Editor';

const MAP = { name: 'M', gridKind: 'square', cols: 30, rows: 20, fill: 1, cellMeters: 1.5 } as const;
const S = 32;

function forest(map: typeof MAP | (Omit<typeof MAP, 'gridKind'> & { gridKind: 'hex' }) = MAP) {
  const e = new Editor(map);
  e.scatterRng = createRng(7);
  e.setTool('object');
  e.setScatter({ on: true });
  e.setBrushSize(4);
  return e;
}
const at = (e: Editor, col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
const stroke = (e: Editor, a: [number, number], b: [number, number], mods = {}) => { e.pointerDown(at(e, ...a), mods); e.pointerMove(at(e, ...b), mods); e.pointerUp(mods); };

describe('espalhar objetos', () => {
  it('espalha a mistura pelo traço, sem amontoar, num passo do histórico', () => {
    const e = forest();
    stroke(e, [5, 10], [24, 10]);
    const list = e.doc.objects.all();
    expect(list.length).toBeGreaterThan(15);
    expect(new Set(list.map((o) => o.asset))).toEqual(new Set(['arvore', 'arbusto', 'samambaia']));
    expect(new Set(list.map((o) => o.rot)).size).toBeGreaterThan(5);
    for (const o of list) {
      expect(o.scale).toBeGreaterThanOrEqual(0.75);
      expect(o.scale).toBeLessThanOrEqual(1.25);
      expect(Math.abs(o.y - at(e, 0, 10).y)).toBeLessThanOrEqual(3.5 * S);
      for (const p of list) if (p !== o) expect(Math.hypot(o.x - p.x, o.y - p.y)).toBeGreaterThan(objectRadius(o.asset, o.scale, S) + objectRadius(p.asset, p.scale, S));
    }
    e.undo();
    expect(e.doc.objects.size).toBe(0);
    e.redo();
    expect(e.doc.objects.size).toBe(list.length);
  });

  it('o objeto fica na célula sorteada mesmo no limite dela, e o mesmo traço com Alt o tira', () => {
    const e = forest();
    e.setBrushSize(1); e.setScatter({ assets: ['pedra'] });
    // Sorteio quase 1: arredondar para cima jogaria o objeto na célula de baixo.
    e.scatterRng = { ...createRng(7), next: () => 0.9995 };
    e.pointerDown(at(e, 5, 5)); e.pointerUp();
    const [o] = e.doc.objects.all();
    expect(e.doc.grid.worldToCell(o)).toEqual({ col: 5, row: 5 });
    e.pointerDown(at(e, 5, 5), { alt: true }); e.pointerUp({ alt: true });
    expect(e.doc.objects.size).toBe(0);
  });

  it('mais quantidade põe mais objetos', () => {
    const count = (density: number) => { const e = forest(); e.setScatter({ density, assets: ['pedra'] }); stroke(e, [5, 10], [24, 10]); return e.doc.objects.size; };
    const n = [1, 2, 3, 4, 5].map(count);
    expect(n).toEqual([...n].sort((a, b) => a - b));
    expect(n[4]).toBeGreaterThan(n[0] * 4);
  });

  it('um clique sempre põe alguma coisa, mesmo com pouca quantidade', () => {
    const e = forest();
    e.setBrushSize(1); e.setScatter({ density: 1 });
    e.pointerDown(at(e, 5, 5)); e.pointerUp();
    expect(e.doc.objects.size).toBe(1);
  });

  it('desvia de água, estrada e parede, e com a opção desligada não', () => {
    const run = (avoid: boolean) => {
      const e = forest();
      for (let c = 0; c < 30; c++) for (let r = 0; r < 10; r++) e.doc.terrain.set(c, r, WATER_ID);
      e.doc.paths.put('c', { id: 'c', x: 0, y: 12.5 * S, terrain: 2, w0: 2, w1: 2, pts: [0, 0, 1, 500, 0, 1, 960, 0, 1] });
      e.setScatter({ avoid, density: 5, assets: ['pedra'] });
      stroke(e, [2, 10], [27, 10]);
      return e.doc.objects.all().filter((o) => o.y < 10 * S || Math.abs(o.y - 12.5 * S) < S).length;
    };
    expect(run(true)).toBe(0);
    expect(run(false)).toBeGreaterThan(5);
  });

  it('Alt tira só os objetos da mistura', () => {
    const e = forest();
    e.doc.objects.put('mesa', { id: 'mesa', asset: 'mesa', ...at(e, 10, 10), rot: 0, scale: 1 });
    stroke(e, [5, 10], [24, 10]);
    expect(e.doc.objects.size).toBeGreaterThan(5);
    stroke(e, [3, 10], [26, 10], { alt: true });
    expect(e.doc.objects.all().map((o) => o.id)).toEqual(['mesa']);
    // Com Tirar escolhido, Alt põe.
    e.setScatter({ erase: true });
    stroke(e, [5, 10], [24, 10], { alt: true });
    expect(e.doc.objects.size).toBeGreaterThan(5);
    stroke(e, [3, 10], [26, 10]);
    expect(e.doc.objects.size).toBe(1);
  });

  it('cancelar o gesto não deixa nada, e uma mistura vazia avisa', () => {
    const e = forest();
    e.pointerDown(at(e, 5, 5)); e.pointerMove(at(e, 15, 5));
    e.cancelGesture();
    expect([e.doc.objects.size, e.getState().canUndo]).toEqual([0, false]);
    const warnings: string[] = [];
    e.onWarn((t) => warnings.push(t));
    e.setScatter({ assets: [] });
    e.pointerDown(at(e, 5, 5)); e.pointerUp();
    expect([warnings.length, e.doc.objects.size]).toEqual([1, 0]);
  });

  it('funciona no grid hexagonal', () => {
    const e = forest({ ...MAP, gridKind: 'hex' });
    stroke(e, [5, 10], [20, 10]);
    expect(e.doc.objects.size).toBeGreaterThan(8);
    for (const o of e.doc.objects.all()) expect(e.doc.grid.worldToCell(o)).not.toBeNull();
  });
});
