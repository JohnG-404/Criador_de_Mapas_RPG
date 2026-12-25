import { describe, expect, it } from 'vitest';
import { Editor } from './Editor';
import { docToJson } from '../core/doc/serialize';

const MAP = { name: 'Toque', gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 } as const;
const at = (e: Editor, col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
const click = (e: Editor, col: number, row: number) => { e.pointerDown(at(e, col, row)); e.pointerUp(); };

function setup() {
  const e = new Editor(MAP);
  e.setObjectAsset('barril'); click(e, 3, 3);
  e.setTokenTemplate('goblin'); click(e, 5, 5);
  e.setTool('wall');
  e.pointerDown({ x: 64, y: 64 }); e.pointerMove({ x: 256, y: 64 }); e.pointerUp();
  e.setTool('select');
  return e;
}

/** Tudo o que vai para o arquivo, para comparar antes e depois. */
const snapshot = (e: Editor) => docToJson(e.doc);

describe('cancelar o gesto (o segundo dedo começou uma pinça)', () => {
  const start: [string, (e: Editor) => void][] = [
    ['pincel', (e) => { e.setTerrain(4); e.setTool('brush'); }],
    ['forma', (e) => { e.setTool('brush'); e.setPaintShape('rect'); }],
    ['relevo', (e) => e.setTool('elevation')],
    ['névoa', (e) => e.setTool('fog')],
    ['parede', (e) => e.setTool('wall')],
    ['estrada', (e) => e.setTool('path')],
    ['régua', (e) => e.setTool('ruler')],
    ['mover item ou caixa', () => {}],
  ];
  it.each(start)('%s: o mapa e o histórico ficam como antes', (_n, prepare) => {
    const e = setup();
    prepare(e);
    const before = snapshot(e);
    const label = e.history.undoLabel;
    for (const from of [[5, 5], [12, 12]] as [number, number][]) {
      e.pointerDown(at(e, ...from));
      e.pointerMove(at(e, 9, 14));
      e.cancelGesture();
      expect(snapshot(e)).toBe(before);
      expect(e.history.undoLabel).toBe(label);
      expect(e.isStroking).toBe(false);
      expect(e.overlay.ruler).toBeNull();
      expect(e.overlay.marquee).toBeNull();
    }
  });

  it('grupo: itens, paredes e a caixa voltam para o lugar', () => {
    const e = setup();
    e.startBox({ x: 40, y: 40 }); e.pointerMove({ x: 300, y: 300 }); e.pointerUp();
    const before = snapshot(e);
    const rect = e.getState().area!.rect;
    e.pointerDown(at(e, 5, 5)); e.pointerMove(at(e, 9, 9));
    expect(snapshot(e)).not.toBe(before);
    e.cancelGesture();
    expect(snapshot(e)).toBe(before);
    expect(e.getState().area!.rect).toEqual(rect);
  });
});

describe('toque longo', () => {
  it('seleciona o item sem mover e sem entrar no histórico', () => {
    const e = setup();
    const label = e.history.undoLabel;
    expect(e.holdAt(at(e, 3, 3))).toBe('item');
    expect(e.getState().selection?.layer).toBe('objects');
    expect(e.isStroking).toBe(false);
    expect(e.history.undoLabel).toBe(label);
    expect(e.holdAt(at(e, 15, 15))).toBeNull();
  });

  it('dentro da área selecionada mantém a área; fora, troca pelo item', () => {
    const e = setup();
    e.startBox(at(e, 4, 4)); e.pointerMove(at(e, 7, 7)); e.pointerUp();
    expect(e.holdAt(at(e, 5, 5))).toBe('area');
    expect(e.getState().area).not.toBeNull();
    expect(e.holdAt(at(e, 3, 3))).toBe('item');
    expect(e.getState().area).toBeNull();
  });

  it('a caixa começa em cima de um item e pega o item', () => {
    const e = setup();
    e.startBox(at(e, 5, 5)); e.pointerMove(at(e, 8, 8)); e.pointerUp();
    expect(e.getState().area?.tokens).toHaveLength(1);
  });

  it('o dedo só move o que existe: no vazio arrasta o mapa', () => {
    const e = setup();
    expect(e.grabs(at(e, 5, 5))).toBe(true);
    expect(e.grabs(at(e, 15, 15))).toBe(false);
    e.setLayer('tokens', { locked: true });
    expect(e.grabs(at(e, 5, 5))).toBe(false);
  });
});
