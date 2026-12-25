import { describe, expect, it } from 'vitest';
import { Editor } from './Editor';
import { KeyCursor } from './KeyCursor';

const L = { x: -1, y: 0 }, R = { x: 1, y: 0 }, U = { x: 0, y: -1 }, D = { x: 0, y: 1 };

function setup(gridKind: 'square' | 'hex' = 'square') {
  const e = new Editor({ name: 't', gridKind, cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
  e.setBrushSize(1);
  const said: string[] = [];
  const k = new KeyCursor(e, () => {}, (t) => said.push(t));
  const at = (col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
  /** Põe o cursor visível numa célula. */
  const go = (col: number, row: number) => { k.follow(at(col, row)); k.show(); };
  const terrain = (col: number, row: number) => e.doc.terrain.getCell({ col, row });
  return { e, k, said, at, go, terrain };
}

describe('cursor do teclado', () => {
  it('a primeira seta mostra o cursor, as outras andam e param na borda', () => {
    const { k, at, said } = setup();
    k.follow(at(1, 3));
    k.move(L);
    expect([k.visible, k.at]).toEqual([true, { col: 1, row: 3 }]);
    k.move(L); k.move(L);
    expect(k.at).toEqual({ col: 0, row: 3 });
    expect(said.at(-1)).toMatch(/^Célula 1, 4: /);
  });

  it('segurar Enter pinta por onde passa, num passo só do histórico', () => {
    const { e, k, go, terrain } = setup();
    e.setTerrain(3);
    go(2, 2);
    k.press(); k.move(R); k.move(R); k.release();
    expect([terrain(2, 2), terrain(3, 2), terrain(4, 2), terrain(5, 2)]).toEqual([3, 3, 3, 1]);
    k.move(R);
    expect(terrain(5, 2)).toBe(1);
    e.undo();
    expect([terrain(2, 2), terrain(4, 2)]).toEqual([1, 1]);
  });

  it('retângulo: Enter começa, Enter termina; Esc desiste', () => {
    const { e, k, go, terrain } = setup();
    e.setTerrain(3);
    e.setPaintShape('rect');
    go(2, 2);
    k.press(); k.release(); k.move(R); k.move(D);
    expect(k.cancel()).toBe(true);
    expect(e.history.canUndo).toBe(false);
    go(2, 2);
    k.press(); k.release(); k.move(R); k.move(D); k.press();
    expect([terrain(2, 2), terrain(3, 3), terrain(4, 3)]).toEqual([3, 3, 1]);
    expect(k.cancel()).toBe(false);
  });

  it('parede anda pelos cantos e porta pelos lados da célula', () => {
    const { e, k, go } = setup();
    e.setTool('wall');
    go(4, 4);
    k.press(); k.move(R); k.move(R); k.press();
    const s = e.doc.grid.cellSize;
    expect(e.doc.walls.all()).toMatchObject([{ a: { x: 4 * s, y: 4 * s }, b: { x: 6 * s, y: 4 * s }, kind: 'wall' }]);
    e.setTool('door');
    go(4, 4);
    k.move(L); k.move(U);
    k.press();
    expect(e.doc.walls.all().find((w) => w.kind === 'door')).toMatchObject({ a: { y: 4 * s }, b: { y: 4 * s } });
    // Selecionar abre a porta do lado para onde a pessoa andou.
    e.setTool('select');
    go(4, 3);
    k.press();
    expect(e.doc.walls.all().find((w) => w.kind === 'door')!.open).toBe(true);
    e.setTool('door');
    go(4, 4);
    k.move(L); k.move(U);
    k.press({ alt: true });
    expect(e.doc.walls.all().some((w) => w.kind === 'door')).toBe(false);
  });

  it('token: Enter seleciona, outro Enter levanta, setas movem, Esc devolve', () => {
    const { e, k, go, at } = setup();
    e.setTool('token');
    go(5, 5);
    k.press(); k.release();
    e.setTool('select');
    e.clearSelection();
    const pos = () => { const { x, y } = e.doc.tokens.all()[0]; return { x, y }; };
    k.press();
    expect(e.selectedToken()).not.toBeNull();
    k.move(R);
    expect(pos()).toEqual(at(5, 5));
    k.move(L);
    k.press(); k.move(R); k.move(R);
    expect(pos()).toEqual(at(7, 5));
    k.cancel();
    expect(pos()).toEqual(at(5, 5));
    go(5, 5);
    k.press(); k.move(D); k.press();
    expect(pos()).toEqual(at(5, 6));
    e.undo();
    expect(pos()).toEqual(at(5, 5));
  });

  it.each(['square', 'hex'] as const)('Shift + setas selecionam as células, e Enter levanta a área (%s)', (kind) => {
    const { e, k, go, terrain } = setup(kind);
    e.setTerrain(3);
    go(3, 3);
    k.press(); k.release();
    k.move(R, { shift: true }); k.move(D, { shift: true }); k.move(D, { shift: true });
    expect(e.getState().tool).toBe('select');
    const cells = e.getState().area!.cells.map((c) => `${c.col},${c.row}`).sort();
    expect(cells).toEqual(['3,3', '3,4', '3,5', '4,3', '4,4', '4,5']);
    k.press(); k.move(R); k.move(R); k.cancel();
    expect([terrain(3, 3), terrain(5, 3)]).toEqual([3, 1]);
    expect(e.getState().area!.cells).toHaveLength(6);
    go(3, 3);
    k.press(); k.move(R); k.move(R); k.press();
    expect([terrain(3, 3), terrain(5, 3)]).toEqual([1, 3]);
  });

  it('camada travada avisa e não desenha; perder o foco desfaz a parede começada', () => {
    const { e, k, go, said } = setup();
    e.setTool('wall');
    go(4, 4);
    k.press(); k.move(R); k.leave();
    expect([e.doc.walls.size, e.gestureActive, k.visible]).toEqual([0, false, false]);
    e.setLayer('walls', { locked: true });
    k.show(); k.press();
    expect(said.at(-1)).toContain('travada');
    expect(e.gestureActive).toBe(false);
  });

  it('descreve paredes, portas, tokens e relevo da célula', () => {
    const { e, k, go, said } = setup();
    e.setTool('wall');
    go(4, 4);
    k.press(); k.move(R); k.press();
    e.setTool('token');
    go(4, 4);
    k.press(); k.release();
    k.move(R); k.move(L);
    expect(said.at(-1)).toMatch(/^Célula 5, 5: .+, token .+, parede acima$/);
  });
});
