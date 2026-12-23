import { describe, expect, it } from 'vitest';
import { ELEV_ZERO } from '../core/doc/elevation';
import { EMPTY } from '../core/doc/terrain';
import { Editor } from './Editor';

function setup() {
  const e = new Editor({ name: 't', gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
  const at = (col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
  e.setObjectAsset('barril');
  e.pointerDown(at(3, 3)); e.pointerUp();
  e.setTokenTemplate(null);
  e.pointerDown(at(4, 4)); e.pointerUp();
  e.pointerDown(at(12, 12)); e.pointerUp();
  e.setTool('select');
  return { e, at };
}

/** Arrasta uma caixa do canto superior esquerdo da célula a ao inferior direito da célula b. */
function box(e: Editor, a: [number, number], b: [number, number], shift = false) {
  const s = e.doc.grid.cellSize;
  e.pointerDown({ x: a[0] * s + 2, y: a[1] * s + 2 }, { shift });
  e.pointerMove({ x: (b[0] + 1) * s - 2, y: (b[1] + 1) * s - 2 });
  e.pointerUp();
}

describe('seleção em área', () => {
  it('a caixa pega células, objetos e tokens dentro dela', () => {
    const { e } = setup();
    box(e, [2, 2], [6, 5]);
    const area = e.getState().area!;
    expect(area.cells).toHaveLength(5 * 4);
    expect(area.objects).toHaveLength(1);
    expect(area.tokens).toHaveLength(1);
  });

  it('enquanto arrasta, a prévia mostra o que seria pego', () => {
    const { e } = setup();
    const s = e.doc.grid.cellSize;
    e.pointerDown({ x: 2 * s + 2, y: 2 * s + 2 });
    e.pointerMove({ x: 5 * s - 2, y: 5 * s - 2 });
    expect(e.overlay.marquee?.tokens).toHaveLength(1);
    e.pointerUp();
    expect(e.overlay.marquee).toBeNull();
  });

  it('Shift soma outra caixa e um clique no vazio limpa', () => {
    const { e, at } = setup();
    box(e, [2, 2], [5, 5]);
    box(e, [11, 11], [13, 13], true);
    expect(e.getState().area!.tokens).toHaveLength(2);
    e.pointerDown(at(18, 1)); e.pointerUp();
    expect(e.getState().area).toBeNull();
  });

  it('apagar respeita o filtro e é um passo só de desfazer', () => {
    const { e } = setup();
    box(e, [2, 2], [6, 5]);
    e.setAreaFilter('terrain', false);
    e.deleteSelection();
    expect(e.doc.objects.all()).toHaveLength(0);
    expect(e.doc.tokens.all()).toHaveLength(1);
    expect(e.doc.terrain.get(3, 3)).toBe(1);
    e.undo();
    expect(e.doc.objects.all()).toHaveLength(1);
    expect(e.doc.tokens.all()).toHaveLength(2);
  });

  it('arrastar dentro da caixa move itens e terreno juntos', () => {
    const { e, at } = setup();
    e.setTool('brush'); e.setTerrain(4); e.setBrushSize(1);
    e.pointerDown(at(3, 3)); e.pointerUp();
    e.setTool('select');
    box(e, [2, 2], [5, 5]);
    e.pointerDown(at(2, 2));
    e.pointerMove(at(7, 2));
    e.pointerUp();
    expect(e.doc.terrain.get(8, 3)).toBe(4);
    // O lugar de onde saiu recebe o terreno de fundo ao redor (grama).
    expect(e.doc.terrain.get(3, 3)).toBe(1);
    const tok = e.doc.tokens.all().find((t) => Math.abs(t.y - at(4, 4).y) < 1)!;
    expect(tok.x).toBeCloseTo(at(9, 4).x);
    e.undo();
    expect(e.doc.terrain.get(3, 3)).toBe(4);
  });

  it('sem terreno em volta, o lugar de onde saiu fica vazio', () => {
    const e = new Editor({ name: 't', gridKind: 'square', cols: 20, rows: 20, fill: EMPTY, cellMeters: 1.5 });
    const at = (col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
    e.setTerrain(4); e.setBrushSize(1);
    e.pointerDown(at(3, 3)); e.pointerUp();
    e.setTool('select');
    box(e, [3, 3], [3, 3]);
    e.pointerDown(at(3, 3)); e.pointerMove(at(6, 3)); e.pointerUp();
    expect(e.doc.terrain.get(3, 3)).toBe(EMPTY);
    expect(e.doc.terrain.get(6, 3)).toBe(4);
  });

  it('avisa o que ficou por baixo e permite incluir na seleção', () => {
    const { e, at } = setup();
    box(e, [2, 2], [5, 5]);
    // Leva a caixa até o token que está em (12, 12).
    e.pointerDown(at(2, 2)); e.pointerMove(at(10, 10)); e.pointerUp();
    const area = e.getState().area!;
    expect(area.covered).toEqual([{ layer: 'tokens', id: expect.any(String) }]);
    e.includeCovered();
    expect(e.getState().area!.tokens).toHaveLength(2);
    expect(e.getState().area!.covered).toEqual([]);
  });

  it('desfazer e refazer levam a caixa junto com o que ela moveu', () => {
    const { e, at } = setup();
    box(e, [2, 2], [5, 5]);
    const antes = e.getState().area!;
    e.pointerDown(at(2, 2)); e.pointerMove(at(7, 2)); e.pointerUp();
    const depois = e.getState().area!;
    e.undo();
    expect(e.getState().area!.rect).toEqual(antes.rect);
    expect(e.getState().area!.cells).toEqual(antes.cells);
    e.redo();
    expect(e.getState().area!.rect).toEqual(depois.rect);
    expect(e.getState().area!.cells).toEqual(depois.cells);
  });

  it('camada travada ou oculta sai da seleção e não é apagada', () => {
    const { e } = setup();
    e.selectAll();
    e.setLayer('tokens', { locked: true });
    e.setLayer('objects', { visible: false });
    e.setLayer('terrain', { locked: true });
    e.deleteSelection();
    expect(e.doc.tokens.all()).toHaveLength(2);
    expect(e.doc.objects.all()).toHaveLength(1);
    expect(e.doc.terrain.get(3, 3)).toBe(1);
  });

  it('névoa travada não muda', () => {
    const { e } = setup();
    box(e, [2, 2], [5, 5]);
    e.setLayer('fog', { locked: true });
    const antes = e.doc.fog.get(3, 3);
    e.fogArea(true); e.fogArea(false);
    expect(e.doc.fog.get(3, 3)).toBe(antes);
    expect(e.history.undoLabel).not.toMatch(/névoa|Revelar/);
  });

  it('trocar de mapa limpa a seleção', () => {
    const { e } = setup();
    box(e, [2, 2], [5, 5]);
    e.newMap({ name: 'outro', gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
    expect(e.getState().area).toBeNull();
  });

  it('apagar no meio do arraste não perde o desfazer', () => {
    const { e, at } = setup();
    box(e, [2, 2], [5, 5]);
    const antes = JSON.stringify(e.doc.tokens.all());
    e.pointerDown(at(2, 2)); e.pointerMove(at(7, 2));
    e.deleteSelection();
    e.pointerUp();
    expect(e.doc.tokens.all()).toHaveLength(1);
    e.undo(); e.undo();
    expect(JSON.parse(JSON.stringify(e.doc.tokens.all()))).toEqual(expect.arrayContaining(JSON.parse(antes)));
  });

  it('no hexágono, os tokens param no centro da célula', () => {
    const e = new Editor({ name: 'h', gridKind: 'hex', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
    const at = (col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
    e.setTool('token'); e.pointerDown(at(5, 5)); e.pointerUp();
    e.setTool('select');
    box(e, [3, 3], [7, 7]);
    e.pointerDown(at(3, 3)); e.pointerMove(at(6, 6)); e.pointerUp();
    const t = e.doc.tokens.all()[0];
    const c = e.doc.grid.cellToWorld(e.doc.grid.worldToCell(t)!);
    expect(t.x).toBeCloseTo(c.x); expect(t.y).toBeCloseTo(c.y);
    expect(t.x).not.toBeCloseTo(at(5, 5).x);
  });

  /** Sala de parede entre dois vértices do grid quadrado. */
  function room(e: Editor, a: [number, number], b: [number, number]) {
    const s = e.doc.grid.cellSize;
    e.setTool('wall');
    e.pointerDown({ x: a[0] * s, y: a[1] * s }, { shift: true });
    e.pointerMove({ x: b[0] * s, y: b[1] * s }, { shift: true });
    e.pointerUp();
    e.setTool('select');
  }
  const wallsOf = (e: Editor) => e.doc.walls.all().map((w) => [w.kind, w.a.x, w.a.y, w.b.x, w.b.y].join()).sort();

  it('a casa inteira anda: paredes, porta, relevo e chão; desfazer volta tudo', () => {
    const { e, at } = setup();
    const s = e.doc.grid.cellSize;
    room(e, [2, 2], [6, 6]);
    e.setTool('door'); e.pointerDown({ x: 3.5 * s, y: 6 * s - 1 }); e.pointerUp();
    e.setTool('select');
    e.doc.elevation.set(3, 5, ELEV_ZERO + 4);
    const antes = wallsOf(e);
    expect(antes.some((w) => w.startsWith('door'))).toBe(true);
    box(e, [2, 2], [5, 5]);
    const area = e.getState().area!;
    expect(area.walls).toHaveLength(antes.length);
    expect(area.elevation).toEqual([{ col: 3, row: 5 }]);
    e.pointerDown(at(2, 2)); e.pointerMove(at(5, 3)); e.pointerUp();
    const movidas = e.doc.walls.all().map((w) => [w.kind, w.a.x - 3 * s, w.a.y - s, w.b.x - 3 * s, w.b.y - s].join()).sort();
    expect(movidas).toEqual(antes);
    expect(e.doc.elevation.get(6, 6)).toBe(ELEV_ZERO + 4);
    expect(e.doc.elevation.get(3, 5)).toBe(ELEV_ZERO);
    e.undo();
    expect(wallsOf(e)).toEqual(antes);
    expect(e.doc.elevation.get(3, 5)).toBe(ELEV_ZERO + 4);
    expect(e.doc.elevation.get(6, 6)).toBe(ELEV_ZERO);
    expect(e.getState().area!.elevation).toEqual([{ col: 3, row: 5 }]);
  });

  it('parede que passa da caixa fica no lugar, e o filtro de paredes vale para mover e apagar', () => {
    const { e, at } = setup();
    const s = e.doc.grid.cellSize;
    room(e, [2, 2], [6, 6]);
    e.setTool('wall'); e.pointerDown({ x: 3 * s, y: 4 * s }); e.pointerMove({ x: 12 * s, y: 4 * s }); e.pointerUp(); e.setTool('select');
    box(e, [2, 2], [5, 5]);
    expect(e.getState().area!.walls).toHaveLength(4);
    e.setAreaFilter('walls', false);
    const antes = wallsOf(e);
    e.pointerDown(at(2, 2)); e.pointerMove(at(5, 2)); e.pointerUp();
    expect(wallsOf(e)).toEqual(antes);
    e.deleteSelection();
    expect(wallsOf(e)).toEqual(antes);
  });

  it('apagar leva paredes e relevo num passo só; camada travada fica de fora', () => {
    const { e } = setup();
    room(e, [2, 2], [6, 6]);
    e.doc.elevation.set(3, 5, ELEV_ZERO - 2);
    box(e, [2, 2], [5, 5]);
    e.deleteSelection();
    expect(e.doc.walls.all()).toHaveLength(0);
    expect(e.doc.elevation.get(3, 5)).toBe(ELEV_ZERO);
    e.undo();
    expect(e.doc.walls.all()).toHaveLength(4);
    expect(e.doc.elevation.get(3, 5)).toBe(ELEV_ZERO - 2);
    box(e, [8, 8], [9, 9]);
    e.selectAll();
    e.setLayer('walls', { locked: true });
    e.setLayer('elevation', { visible: false });
    e.deleteSelection();
    expect(e.doc.walls.all()).toHaveLength(4);
    expect(e.doc.elevation.get(3, 5)).toBe(ELEV_ZERO - 2);
  });

  it('no hexágono, chão, paredes e relevo andam alinhados, mesmo entre linhas pares e ímpares', () => {
    const e = new Editor({ name: 'h', gridKind: 'hex', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
    const g = e.doc.grid;
    const at = (col: number, row: number) => g.cellToWorld({ col, row });
    e.doc.terrain.set(5, 5, 4);
    e.doc.elevation.set(5, 5, ELEV_ZERO + 3);
    const poly = g.cellPolygon({ col: 5, row: 5 });
    e.setTool('wall'); e.pointerDown(poly[0]); e.pointerMove(poly[1]); e.pointerUp(); e.setTool('select');
    e.pointerDown(at(3, 3)); e.pointerMove(at(8, 8)); e.pointerUp();
    expect(e.getState().area!.walls).toHaveLength(1);
    const ids = e.getState().area!.cells.length;
    e.pointerDown(at(4, 4)); e.pointerMove(at(6, 7)); e.pointerUp();
    const to = g.worldToCell({ x: at(5, 5).x + at(6, 7).x - at(4, 4).x, y: at(5, 5).y + at(6, 7).y - at(4, 4).y })!;
    expect(to.row).toBe(8);
    expect(e.doc.terrain.getCell(to)).toBe(4);
    expect(e.doc.terrain.get(5, 5)).toBe(1);
    expect(e.doc.elevation.getCell(to)).toBe(ELEV_ZERO + 3);
    expect(e.getState().area!.cells).toHaveLength(ids);
    const w = e.doc.walls.all()[0];
    const alvo = g.cellPolygon(to);
    for (const p of [w.a, w.b]) expect(Math.min(...alvo.map((v) => Math.hypot(v.x - p.x, v.y - p.y)))).toBeLessThan(0.01);
  });
});
