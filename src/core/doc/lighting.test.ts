import { describe, expect, it } from 'vitest';
import { Editor } from '../../editor/Editor';
import { forPlayers } from '../../online/protocol';
import { SquareGrid } from '../grid/SquareGrid';
import { cellsSeenByPlayers, litCells } from './lighting';
import { FOG_HIDDEN, MapDocument } from './MapDocument';
import { docToJson, parseMap } from './serialize';
import { visibilityPolygon } from './vision';
import { rectangleSegments, type WallSegment } from './walls';

const opts = { name: 't', gridKind: 'square' as const, cols: 40, rows: 20, fill: 1, cellMeters: 1.5 };
const at = (c: number, r: number) => ({ x: (c + 0.5) * 32, y: (r + 0.5) * 32 });
const key = (c: number, r: number) => r * 40 + c;
const wall = (id: string, x0: number, y0: number, x1: number, y1: number, kind: 'wall' | 'door' = 'wall'): WallSegment =>
  ({ id, kind, a: { x: x0 * 32, y: y0 * 32 }, b: { x: x1 * 32, y: y1 * 32 } });

/** Mapa escuro com um personagem na célula (5, 5), sem luz por perto. */
function dark() {
  const doc = new MapDocument(opts);
  doc.ambient.set('escuro');
  doc.tokens.put('pc', { id: 'pc', name: 'Ana', ...at(5, 5), size: 1, color: '#2e6fb5', pc: true, vision: 12 });
  return doc;
}

const area = (p: { x: number; y: number }[]) => Math.abs(p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a.x * b.y - b.x * a.y; }, 0)) / 2;

describe('contorno da luz', () => {
  it('sem paredes é um círculo; dentro de uma sala é a sala', () => {
    expect(area(visibilityPolygon(at(10, 10), 100, []))).toBeCloseTo(Math.PI * 100 * 100, -3);
    const grid = new SquareGrid(40, 20, 32);
    const room = rectangleSegments({ x: 9 * 32, y: 9 * 32 }, { x: 12 * 32, y: 12 * 32 }).map(([a, b], i) => ({ id: `w${i}`, a, b, kind: 'wall' as const }));
    expect(area(visibilityPolygon(grid.cellToWorld({ col: 10, row: 10 }), 400, room))).toBeCloseTo((3 * 32) ** 2, -1);
  });

  it('a parede faz sombra e a porta aberta deixa passar', () => {
    const o = at(10, 10);
    const right = (walls: WallSegment[]) => Math.max(...visibilityPolygon(o, 200, walls).map((p) => p.x));
    expect(right([wall('w', 12, 0, 12, 20)])).toBeCloseTo(12 * 32, 1);
    const door = wall('d', 12, 0, 12, 20, 'door');
    expect(right([door])).toBeCloseTo(12 * 32, 1);
    expect(right([{ ...door, open: true }])).toBeCloseTo(o.x + 200, 1);
  });
});

describe('visão no escuro do mapa', () => {
  it('sem luz só a própria célula; a tocha distante aparece; a parede corta', () => {
    const doc = dark();
    expect([...cellsSeenByPlayers(doc)]).toEqual([key(5, 5)]);
    doc.objects.put('t', { id: 't', asset: 'tocha', ...at(14, 5), rot: 0, scale: 1 });
    expect(cellsSeenByPlayers(doc).has(key(13, 5))).toBe(true);
    expect(cellsSeenByPlayers(doc).has(key(7, 5))).toBe(false);
    doc.walls.put('w', wall('w', 10, 0, 10, 20));
    expect([...cellsSeenByPlayers(doc)]).toEqual([key(5, 5)]);
    expect(litCells(doc).has(key(9, 5))).toBe(false);
  });

  it('visão no escuro enxerga sem luz até o alcance dela', () => {
    const doc = dark();
    doc.tokens.put('pc', { ...doc.tokens.get('pc')!, darkvision: 4 });
    const seen = cellsSeenByPlayers(doc);
    expect(seen.has(key(9, 5))).toBe(true);
    expect(seen.has(key(11, 5))).toBe(false);
  });

  it('claro e penumbra não mudam a visão', () => {
    const doc = dark();
    for (const a of ['claro', 'penumbra'] as const) {
      doc.ambient.set(a);
      expect(cellsSeenByPlayers(doc).has(key(16, 5))).toBe(true);
    }
  });

  it('jogadores online não recebem o inimigo que está no escuro', () => {
    const doc = dark();
    doc.tokens.put('orc', { id: 'orc', name: 'Orc', ...at(14, 5), size: 1, color: '#b8322c' });
    const names = () => forPlayers(doc).tokens.map((t) => t.name);
    expect(names()).toEqual(['Ana']);
    doc.objects.put('t', { id: 't', asset: 'tocha', ...at(15, 5), rot: 0, scale: 1 });
    expect(names()).toEqual(['Ana', 'Orc']);
    doc.objects.put('t', { ...doc.objects.get('t')!, light: { radius: 6, color: '#ffb46b', off: true } });
    expect(names()).toEqual(['Ana']);
    doc.ambient.set('claro');
    expect(names()).toEqual(['Ana', 'Orc']);
  });
});

describe('luz no arquivo', () => {
  it('ida e volta, e mapa sem luz continua igual ao formato antigo', () => {
    const old = JSON.parse(docToJson(new MapDocument(opts)));
    expect(old).not.toHaveProperty('ambient');
    expect(parseMap(old).ambient.get()).toBe('claro');

    const doc = dark();
    doc.objects.put('v', { id: 'v', asset: 'vaso', ...at(3, 3), rot: 0, scale: 1, light: { radius: 3, color: '#8dffb0' } });
    doc.tokens.put('pc', { ...doc.tokens.get('pc')!, darkvision: 6, light: { radius: 6, color: '#ffb46b', off: true } });
    const back = parseMap(docToJson(doc));
    expect(back.ambient.get()).toBe('escuro');
    expect(back.objects.all()).toEqual(doc.objects.all());
    expect(back.tokens.all()).toEqual(doc.tokens.all());
  });

  it('descarta valores estranhos', () => {
    const f = JSON.parse(docToJson(dark()));
    f.ambient = 'breu';
    f.objects = [{ id: 'a', asset: 'mesa', x: 1, y: 1, light: { radius: 'x', color: '#ffffff' } }, { id: 'b', asset: 'mesa', x: 1, y: 1, light: { radius: 999, color: '#ffffff' } }];
    f.tokens[0].light = { radius: 2, color: 'red' };
    const doc = parseMap(f);
    expect(doc.ambient.get()).toBe('claro');
    expect(doc.objects.get('a')).not.toHaveProperty('light');
    expect(doc.objects.get('b')?.light?.radius).toBe(30);
    expect(doc.tokens.get('pc')).not.toHaveProperty('light');
  });
});

describe('ferramenta Luz', () => {
  function editor() {
    const e = new Editor(opts);
    e.setTool('light');
    return e;
  }
  const click = (e: Editor, c: number, r: number) => { e.pointerDown(at(c, r)); e.pointerUp(); };

  it('põe uma tocha no vazio, apaga e acende ao clicar de novo', () => {
    const e = editor();
    click(e, 8, 8);
    expect(e.doc.objects.all()).toMatchObject([{ asset: 'tocha', ...at(8, 8) }]);
    click(e, 8, 8);
    expect(e.doc.objects.size).toBe(1);
    expect(e.selectedLight()).toMatchObject({ radius: 6, off: true });
    click(e, 8, 8);
    expect(e.selectedLight()?.off).toBeUndefined();
    e.undo(); e.undo(); e.undo();
    expect(e.doc.objects.size).toBe(0);
  });

  it('dá uma tocha ao token e, no escuro, acender revela a névoa', () => {
    const e = editor();
    e.doc.tokens.put('pc', { id: 'pc', name: 'Ana', ...at(5, 5), size: 1, color: '#2e6fb5', pc: true, vision: 12 });
    e.setAmbient('escuro');
    e.fogAll(true);
    expect(e.doc.fog.get(8, 5)).toBe(FOG_HIDDEN);
    click(e, 5, 5);
    expect(e.doc.tokens.get('pc')?.light).toMatchObject({ radius: 6 });
    expect(e.doc.fog.get(8, 5)).toBe(0);
    expect(e.doc.fog.get(15, 5)).toBe(FOG_HIDDEN);
    e.undo();
    expect(e.doc.fog.get(8, 5)).toBe(FOG_HIDDEN);
    // Clarear o mapa revela até o alcance da visão, num passo só.
    e.setAmbient('claro');
    expect(e.doc.fog.get(15, 5)).toBe(0);
    e.undo();
    expect(e.doc.ambient.get()).toBe('escuro');
    expect(e.doc.fog.get(15, 5)).toBe(FOG_HIDDEN);
  });

  it('camada travada não aceita mudanças', () => {
    const e = editor();
    e.setLayer('light', { locked: true });
    click(e, 8, 8);
    expect(e.doc.objects.size).toBe(0);
  });
});
