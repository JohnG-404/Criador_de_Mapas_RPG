import { describe, expect, it } from 'vitest';
import { EMPTY } from '../core/doc/terrain';
import { Editor } from './Editor';

const MAP = { name: 'M', gridKind: 'square', cols: 30, rows: 20, fill: 1, cellMeters: 1.5 } as const;
const at = (e: Editor, col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
const click = (e: Editor, col: number, row: number, mods = {}) => { e.pointerDown(at(e, col, row), mods); e.pointerUp(mods); };
const ALT = { alt: true };

/** Mapa com o terreno 4 pintado em (5, 5) e o Pincel de volta no terreno 2. */
function painted() {
  const e = new Editor(MAP);
  e.setBrushSize(1);
  e.setTerrain(4);
  click(e, 5, 5);
  e.setTerrain(2);
  return e;
}

describe('conta-gotas do Pincel', () => {
  it('Alt + clique pega o terreno da célula sem pintar nem entrar no histórico', () => {
    const e = painted();
    const before = e.history.undoLabel;
    let pushes = 0;
    e.history.onChange(() => pushes++);
    click(e, 5, 5, ALT);
    expect(e.getState().terrain).toBe(4);
    expect(e.getState().tool).toBe('brush');
    click(e, 10, 10, ALT);
    expect(e.getState().terrain).toBe(1);
    expect(e.doc.terrain.get(10, 10)).toBe(1);
    expect(pushes).toBe(0);
    expect(e.history.undoLabel).toBe(before);
  });

  it('arrastar com Alt não pinta', () => {
    const e = painted();
    e.pointerDown(at(e, 5, 5), ALT);
    e.pointerMove(at(e, 9, 5), ALT);
    e.pointerUp(ALT);
    expect(e.doc.terrain.get(9, 5)).toBe(1);
    expect(e.isStroking).toBe(false);
  });

  it('pega o terreno que aparece: o da camada de cima, ou o de baixo onde a de cima está vazia', () => {
    const e = painted();
    const sheet = e.addSheet('terrain')!;
    e.setTerrain(3);
    click(e, 6, 6);
    e.setActiveSheet('terrain');
    click(e, 6, 6, ALT);
    expect(e.getState().terrain).toBe(3);
    e.setActiveSheet(sheet);
    click(e, 5, 5, ALT);
    expect(e.getState().terrain).toBe(4);
  });

  it('ignora camada oculta e pega de camada travada', () => {
    const e = painted();
    e.addSheet('terrain');
    e.setTerrain(3);
    click(e, 5, 5);
    const top = e.getState().activeSheets.terrain;
    e.setLayer(top, { visible: false });
    click(e, 5, 5, ALT);
    expect(e.getState().terrain).toBe(4);
    e.setActiveSheet('terrain');
    e.setLayer('terrain', { locked: true });
    e.setTerrain(2);
    click(e, 5, 5, ALT);
    expect(e.getState().terrain).toBe(4);
  });

  it('ignora camada com opacidade zero', () => {
    const e = painted();
    const sheet = e.addSheet('terrain')!;
    e.setTerrain(3);
    click(e, 5, 5);
    e.previewOpacity(sheet, 0);
    click(e, 5, 5, ALT);
    expect(e.getState().terrain).toBe(4);
  });

  it('célula vazia deixa o terreno escolhido como está', () => {
    const e = new Editor({ ...MAP, fill: EMPTY });
    e.setTerrain(2);
    click(e, 3, 3, ALT);
    expect(e.getState().terrain).toBe(2);
    expect(e.doc.terrain.get(3, 3)).toBe(EMPTY);
  });
});

describe('conta-gotas do Objeto', () => {
  const place = (e: Editor, asset: string, col: number, row: number) => { e.setObjectAsset(asset); click(e, col, row, { shift: true }); };

  it('Alt + clique pega o objeto de cima sem pôr outro', () => {
    const e = new Editor(MAP);
    place(e, 'mesa', 5, 5);
    place(e, 'tocha', 5, 5);
    e.setObjectAsset('pedra');
    click(e, 5, 5, ALT);
    expect(e.getState().objectAsset).toBe('tocha');
    expect(e.doc.objects.size).toBe(2);
  });

  it('sem objeto ali, nada muda', () => {
    const e = new Editor(MAP);
    e.setObjectAsset('pedra');
    click(e, 5, 5, ALT);
    expect(e.getState().objectAsset).toBe('pedra');
    expect(e.doc.objects.size).toBe(0);
  });

  it('espalhando, Alt continua tirando objetos', () => {
    const e = new Editor(MAP);
    place(e, 'pedra', 5, 5);
    e.setObjectAsset('mesa');
    e.setScatter({ on: true, assets: ['pedra'] });
    click(e, 5, 5, ALT);
    expect(e.doc.objects.size).toBe(0);
    expect(e.getState().objectAsset).toBe('mesa');
  });
});
