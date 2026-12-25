import { describe, expect, it } from 'vitest';
import { parseMap, serializeDoc } from '../core/doc/serialize';
import type { TransformOp } from '../core/tools/transform';
import { Editor } from './Editor';

const MAP = { name: 'M', gridKind: 'square', cols: 20, rows: 16, fill: 1, cellMeters: 1.5 } as const;
const HEX = { ...MAP, gridKind: 'hex' } as const;
const S = 32;
const at = (e: Editor, col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
const cell = (e: Editor, col: number, row: number) => e.doc.terrain.get(col, row);

function select(e: Editor, a: [number, number], b: [number, number]) {
  e.selectCells({ col: a[0], row: a[1] }, { col: b[0], row: b[1] });
  return e.getState().area!;
}
/** Tudo o que o mapa tem, para comparar antes e depois. */
const snapshot = (e: Editor) => {
  const r = (n: number) => Math.round(n * 10) / 10;
  return {
    terrain: [...e.doc.terrain.toArray()], elevation: [...e.doc.elevation.toArray()],
    walls: e.doc.walls.all().map((w) => [w.id, ...[w.a, w.b].map((p) => `${r(p.x)},${r(p.y)}`).sort()]),
    objects: e.doc.objects.all().map((o) => [o.id, r(o.x), r(o.y), o.rot, !!o.flip]),
    tokens: e.doc.tokens.all().map((t) => [t.id, r(t.x), r(t.y)]),
    labels: e.doc.labels.all().map((l) => [l.id, r(l.x), r(l.y), l.rot]),
    paths: e.doc.paths.all().map((p) => [p.id, r(p.x), r(p.y), ...p.pts.map(Math.round)]),
  };
};

/** Área com um pouco de tudo, sem simetria nenhuma. */
function scene(map: typeof MAP | typeof HEX) {
  const e = new Editor(map);
  const paint = (c: number, r: number, v: number) => e.doc.terrain.set(c, r, v);
  paint(5, 5, 4); paint(6, 5, 7); paint(5, 7, 9);
  e.doc.elevation.set(6, 6, e.doc.elevation.get(6, 6) + 4);
  const poly = e.doc.grid.cellPolygon({ col: 6, row: 6 });
  e.doc.walls.put('w1', { id: 'w1', a: poly[0], b: poly[1], kind: 'wall' });
  e.doc.objects.put('o1', { id: 'o1', asset: 'cama', ...at(e, 5, 6), rot: 30, scale: 1 });
  e.doc.tokens.put('t1', { id: 't1', name: 'A', ...at(e, 7, 6), size: 1, color: '#fff' });
  e.doc.labels.put('r1', { id: 'r1', ...at(e, 6, 7), text: 'Sala', size: 1, rot: 0 });
  e.doc.paths.put('c1', { id: 'c1', ...at(e, 6, 6), terrain: 2, w0: 0.5, w1: 0.5, pts: [0, 0, 1, 10, 5, 1, 20, -5, 1] });
  return e;
}

describe('espelhar e girar a seleção em área', () => {
  it('espelha terreno, paredes e itens no próprio lugar, num passo do histórico', () => {
    const e = scene(MAP);
    const before = snapshot(e);
    const { rect } = select(e, [5, 5], [8, 7]);
    expect(e.transform('flip-x')).toBe(true);
    expect([cell(e, 8, 5), cell(e, 7, 5), cell(e, 8, 7), cell(e, 5, 5)]).toEqual([4, 7, 9, 1]);
    expect(e.doc.objects.get('o1')).toMatchObject({ ...at(e, 8, 6), rot: 330, flip: true });
    expect(e.doc.tokens.get('t1')).toMatchObject(at(e, 6, 6));
    expect(e.doc.labels.get('r1')).toMatchObject({ ...at(e, 7, 7), rot: 0 });
    expect(e.getState().area!.rect).toEqual(rect);
    expect(e.getState().area!.cells).toHaveLength(12);
    e.undo();
    expect(snapshot(e)).toEqual(before);
    e.redo();
    expect(cell(e, 8, 5)).toBe(4);
  });

  it('gira 90° levando a primeira linha para a última coluna', () => {
    const e = scene(MAP);
    select(e, [5, 5], [7, 7]);
    e.transform('cw');
    expect([cell(e, 7, 5), cell(e, 7, 6), cell(e, 5, 5), cell(e, 6, 5)]).toEqual([4, 7, 9, 1]);
    expect(e.doc.objects.get('o1')).toMatchObject({ ...at(e, 6, 5), rot: 120 });
    expect(e.doc.labels.get('r1')!.rot).toBe(90);
  });

  it('uma caixa de lados diferentes troca largura por altura, e o que sobra recebe o terreno em volta', () => {
    const e = new Editor(MAP);
    for (let c = 4; c < 10; c++) for (let r = 5; r < 8; r++) e.doc.terrain.set(c, r, 4);
    select(e, [4, 5], [9, 7]);
    e.transform('cw');
    const { cells } = e.getState().area!;
    expect([new Set(cells.map((c) => c.col)).size, new Set(cells.map((c) => c.row)).size]).toEqual([3, 6]);
    expect(e.doc.terrain.toArray().filter((v) => v === 4)).toHaveLength(18);
    expect(cell(e, 4, 6)).toBe(1);
  });

  for (const [name, map] of [['quadrado', MAP], ['hexagonal', HEX]] as const) {
    for (const [a, b] of [[[5, 5], [8, 7]], [[5, 5], [7, 8]], [[4, 5], [8, 8]], [[4, 4], [7, 7]]] as [[number, number], [number, number]][]) {
      const size = `${b[0] - a[0] + 1}×${b[1] - a[1] + 1}`;
      it(`grid ${name}, ${size}: espelhar duas vezes ou dar a volta inteira traz tudo de volta`, () => {
        const turns = map === HEX ? 6 : 4;
        const rounds: TransformOp[][] = [['flip-x', 'flip-x'], ['flip-y', 'flip-y'], ['cw', 'ccw'], ['ccw', 'cw'], Array(turns).fill('cw')];
        for (const ops of rounds) {
          const e = scene(map);
          select(e, a, b);
          // O relevo e o terreno que saem da caixa caem em chão igual ao de volta.
          const before = snapshot(e);
          for (const op of ops) {
            expect(e.transform(op)).toBe(true);
            expect(e.getState().area!.cells).toHaveLength((b[0] - a[0] + 1) * (b[1] - a[1] + 1));
          }
          expect(snapshot(e), ops.join(' ')).toEqual(before);
        }
      });
    }
  }

  it('no hexágono, paredes continuam nos cantos das células', () => {
    const e = scene(HEX);
    select(e, [5, 5], [7, 7]);
    e.transform('cw');
    const w = e.doc.walls.get('w1')!;
    const corners = Array.from({ length: 16 * 20 }, (_, i) => e.doc.grid.cellPolygon({ col: i % 20, row: Math.floor(i / 20) })).flat();
    for (const p of [w.a, w.b]) expect(corners.some((c) => Math.hypot(c.x - p.x, c.y - p.y) < 0.01)).toBe(true);
  });

  it('perto da borda a caixa é empurrada para dentro; se não cabe, avisa e não muda nada', () => {
    const e = new Editor(MAP);
    e.doc.terrain.set(0, 0, 4);
    select(e, [0, 0], [7, 1]);
    expect(e.transform('ccw')).toBe(true);
    expect(e.getState().area!.cells).toHaveLength(16);
    expect(e.doc.terrain.toArray().filter((v) => v === 4)).toHaveLength(1);

    const warnings: string[] = [];
    e.onWarn((t) => warnings.push(t));
    select(e, [0, 0], [19, 3]);
    const before = snapshot(e);
    expect(e.transform('cw')).toBe(false);
    expect(warnings).toHaveLength(1);
    expect(snapshot(e)).toEqual(before);
  });

  it('respeita o filtro da seleção', () => {
    const e = scene(MAP);
    select(e, [5, 5], [8, 7]);
    e.setAreaFilter('terrain', false);
    e.transform('flip-x');
    expect(cell(e, 5, 5)).toBe(4);
    expect(e.doc.tokens.get('t1')).toMatchObject(at(e, 6, 6));
  });

  it('um morro espelhado sai de onde estava', () => {
    const e = new Editor(MAP);
    const flat = e.doc.elevation.get(0, 0);
    // O morro continua para fora da caixa, à esquerda.
    for (const c of [2, 3, 4, 5]) for (const r of [4, 5, 6]) e.doc.elevation.set(c, r, flat + 6);
    select(e, [4, 4], [7, 6]);
    e.transform('flip-x');
    expect([4, 5, 6, 7].map((c) => e.doc.elevation.get(c, 5) - flat)).toEqual([0, 0, 6, 6]);
  });

  it('a porta aberta continua abrindo para dentro da sala', () => {
    const e = new Editor(MAP);
    // Porta na parede esquerda; a folha abre para o lado +n de a→b.
    e.doc.walls.put('d', { id: 'd', kind: 'door', open: true, a: { x: 4 * S, y: 6 * S }, b: { x: 4 * S, y: 5 * S } });
    const side = () => { const { a, b } = e.doc.walls.get('d')!; return Math.sign(-(b.y - a.y)); };
    expect(side()).toBe(1);
    select(e, [4, 4], [7, 7]);
    e.transform('flip-x');
    expect(e.doc.walls.get('d')!.a.x).toBe(8 * S);
    expect(side()).toBe(-1);
  });
});

describe('espelhar e girar ao colar', () => {
  it('a cópia cai espelhada, e o que Ctrl+C guardou não muda', () => {
    const e = scene(MAP);
    select(e, [5, 5], [7, 7]);
    e.copySelection();
    const { clipboard } = e.getState();
    e.startPaste();
    e.pointerDown(at(e, 13, 10)); // o fantasma está sob o mouse
    e.transform('flip-x');
    e.pointerUp();
    expect([cell(e, 14, 9), cell(e, 13, 9), cell(e, 14, 11)]).toEqual([4, 7, 9]);
    expect(e.doc.objects.all()[1]).toMatchObject({ ...at(e, 14, 10), flip: true });
    expect(e.getState().clipboard).toBe(clipboard);
    expect([cell(e, 5, 5), cell(e, 6, 5)]).toEqual([4, 7]);
  });

  it('girar até dar a volta deixa o fantasma como estava', () => {
    for (const map of [MAP, HEX]) {
      const e = scene(map);
      select(e, [5, 5], [7, 7]);
      e.copySelection();
      e.startPaste();
      const start = e.getState().placing!;
      for (let i = 0; i < 360 / e.turnStep; i++) e.transform('cw');
      const end = e.getState().placing!;
      end.cells.forEach((c, i) => { expect(c.x).toBeCloseTo(start.cells[i].x, 1); expect(c.y).toBeCloseTo(start.cells[i].y, 1); });
    }
  });
});

describe('espelhar um objeto', () => {
  it('liga e desliga, e fica no arquivo', () => {
    const e = new Editor(MAP);
    e.setObjectAsset('cama');
    e.pointerDown(at(e, 5, 5)); e.pointerUp();
    const { id } = e.doc.objects.all()[0];
    e.setTool('select');
    e.pointerDown(at(e, 5, 5)); e.pointerUp();
    e.transform('flip-x');
    expect(e.doc.objects.get(id)!.flip).toBe(true);
    const back = parseMap(serializeDoc(e.doc));
    expect(back.objects.all()[0].flip).toBe(true);
    e.transform('flip-x');
    expect(e.doc.objects.get(id)!.flip).toBeUndefined();
  });
});
