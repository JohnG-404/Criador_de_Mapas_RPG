import { describe, expect, it } from 'vitest';
import { describeCell } from '../../editor/describeCell';
import { Editor } from '../../editor/Editor';
import { forPlayers } from '../../online/protocol';
import { buildSceneData } from '../../render3d/sceneData';
import { BASE_SHEETS, cleanSheets, MAX_FREE_SHEETS, moveSheet, type Sheet } from './layers';
import { isBlankMap } from './MapDocument';
import { parseMap, serializeDoc } from './serialize';
import { EMPTY } from './terrain';

const at = (col: number, row: number) => ({ x: (col + 0.5) * 32, y: (row + 0.5) * 32 });
const click = (e: Editor, col: number, row: number) => { e.pointerDown(at(col, row)); e.pointerUp(); };
const names = (e: Editor, kind: 'objects' | 'terrain') => e.doc.sheets.ofKind(kind).map((s) => s.name);
function withObject(e: Editor, col: number, row: number) {
  e.setTool('object');
  click(e, col, row);
  return e.doc.objects.all().at(-1)!;
}

describe('lista de camadas', () => {
  const free = (id: string, kind: Sheet['kind']): Sheet => ({ id, kind, name: id, opacity: 1 });

  it('muda a ordem só entre as do mesmo tipo e deixa o Terreno no fundo', () => {
    const list = [...BASE_SHEETS, free('k-a', 'terrain'), free('k-b', 'objects')];
    const ids = (l: readonly Sheet[]) => l.map((s) => s.id);
    expect(ids(moveSheet(list, 'k-b', -1))).toEqual(['terrain', 'k-b', 'k-a', 'objects']);
    expect(moveSheet(list, 'k-a', -1)).toBe(list);
    expect(moveSheet(list, 'k-b', 1)).toBe(list);
    expect(moveSheet(list, 'terrain', 1)).toBe(list);
  });

  it('limpa o que vem de um arquivo e nunca perde as básicas', () => {
    expect(cleanSheets('lixo')).toEqual(BASE_SHEETS);
    const list = cleanSheets([
      { id: 'k-a', kind: 'objects', name: '  Mobília   do 2º andar ', opacity: 7 },
      { id: 'k-a', kind: 'objects', name: 'repetida' }, { id: 'fog', kind: 'objects' }, { id: 'k-x', kind: 'outro' }, null,
      { id: 'terrain', kind: 'objects', name: 'Falso', opacity: 0.5 },
    ]);
    expect(list).toEqual([
      { id: 'terrain', kind: 'terrain', name: 'Terreno', opacity: 0.5 },
      { id: 'objects', kind: 'objects', name: 'Objetos', opacity: 1 },
      { id: 'k-a', kind: 'objects', name: 'Mobília do 2º andar', opacity: 1 },
    ]);
    expect(cleanSheets(Array.from({ length: 50 }, (_, i) => free(`k-${i}`, 'terrain')))).toHaveLength(MAX_FREE_SHEETS + 2);
  });
});

describe('camadas no editor', () => {
  it('cria, renomeia, reordena e desfaz', () => {
    const e = new Editor();
    const a = e.addSheet('objects')!;
    e.renameSheet(a, 'Mobília do 2º andar');
    e.addSheet('objects');
    expect(names(e, 'objects')).toEqual(['Objetos', 'Mobília do 2º andar', 'Nova camada']);
    e.moveSheet(a, 1);
    expect(names(e, 'objects')).toEqual(['Objetos', 'Nova camada', 'Mobília do 2º andar']);
    expect(isBlankMap(e.doc)).toBe(false);
    for (let i = 0; i < 4; i++) e.undo();
    expect(names(e, 'objects')).toEqual(['Objetos']);
    expect(e.getState().activeSheets.objects).toBe('objects');
    expect(isBlankMap(e.doc)).toBe(true);
  });

  it('põe objetos na camada em uso e respeita olho e cadeado dela', () => {
    const e = new Editor();
    const low = withObject(e, 5, 5);
    const id = e.addSheet('objects')!;
    const high = withObject(e, 5, 5);
    expect([low.sheet, high.sheet]).toEqual([undefined, id]);
    e.setTool('select');
    click(e, 5, 5);
    expect(e.selectedObject()?.id).toBe(high.id);
    // A de baixo sobe: agora é ela que o clique pega.
    e.moveSheet('objects', 1);
    click(e, 5, 5);
    expect(e.selectedObject()?.id).toBe(low.id);
    e.setLayer('objects', { locked: true });
    expect(e.selectedObject()).toBeNull();
    click(e, 5, 5);
    expect(e.selectedObject()?.id).toBe(high.id);
    e.setLayer(id, { visible: false });
    expect(e.selectedObject()).toBeNull();
    e.setTool('object');
    expect(e.toolLayerEditable).toBe(false);
    click(e, 8, 8);
    expect(e.doc.objects.size).toBe(2);
  });

  it('pinta, apaga e move o terreno da camada em uso sem mexer no de baixo', () => {
    const e = new Editor();
    const id = e.addSheet('terrain')!;
    e.setTerrain(4);
    e.setBrushSize(1);
    click(e, 3, 3);
    const own = e.doc.sheets.terrain(id);
    expect([own.get(3, 3), e.doc.terrain.get(3, 3), e.doc.sheets.coverAt(3, 3)]).toEqual([4, 1, 4]);
    e.setTool('select');
    e.pointerDown({ x: 2 * 32 + 1, y: 3 * 32 + 1 }); e.pointerMove({ x: 5 * 32 - 1, y: 4 * 32 - 1 }); e.pointerUp();
    e.pointerDown(at(3, 3)); e.pointerMove(at(3, 6)); e.pointerUp();
    expect([own.get(3, 3), own.get(3, 6), own.get(2, 6), e.doc.terrain.get(3, 6)]).toEqual([EMPTY, 4, EMPTY, 1]);
    e.undo();
    expect(own.get(3, 3)).toBe(4);
  });

  it('mover na camada transparente não apaga o destino com células vazias', () => {
    const e = new Editor();
    const own = e.doc.sheets.terrain(e.addSheet('terrain')!);
    e.setTerrain(4);
    e.setBrushSize(1);
    click(e, 3, 3);
    click(e, 4, 6);
    e.setTool('select');
    e.pointerDown({ x: 3 * 32 + 1, y: 3 * 32 + 1 }); e.pointerMove({ x: 5 * 32 - 1, y: 4 * 32 - 1 }); e.pointerUp();
    e.pointerDown(at(3, 3)); e.pointerMove(at(3, 6)); e.pointerUp();
    expect([own.get(3, 6), own.get(4, 6)]).toEqual([4, 4]);
  });

  it('apagar leva o conteúdo junto e o desfazer traz tudo de volta', () => {
    const e = new Editor();
    const o = e.addSheet('objects')!;
    const obj = withObject(e, 2, 2);
    const t = e.addSheet('terrain')!;
    e.setTerrain(4);
    click(e, 3, 3);
    e.setLayer(o, { locked: true });
    e.removeSheet(o);
    expect(e.doc.sheets.get(o)).toBeTruthy();
    e.setLayer(o, { locked: false });
    e.removeSheet(o);
    e.removeSheet(t);
    e.removeSheet('objects');
    expect([e.doc.objects.size, e.doc.sheets.plain, e.doc.sheets.coverAt(3, 3)]).toEqual([0, true, EMPTY]);
    expect(e.getState().activeSheets).toEqual({ objects: 'objects', terrain: 'terrain' });
    e.undo(); e.undo();
    expect([e.doc.objects.get(obj.id)?.sheet, e.doc.sheets.coverAt(3, 3)]).toEqual([o, 4]);
  });

  it('muda de camada o objeto selecionado e os da seleção em área', () => {
    const e = new Editor();
    const a = withObject(e, 2, 2), b = withObject(e, 8, 8);
    const id = e.addSheet('objects')!;
    e.setTool('select');
    click(e, 2, 2);
    e.moveSelectionToSheet(id);
    expect(e.doc.objects.get(a.id)?.sheet).toBe(id);
    e.selectAll();
    e.moveSelectionToSheet('objects');
    expect([a, b].map((o) => 'sheet' in e.doc.objects.get(o.id)!)).toEqual([false, false]);
    e.undo();
    expect(e.doc.objects.get(a.id)?.sheet).toBe(id);
  });

  it('a opacidade muda na hora e vira um passo só do histórico', () => {
    const e = new Editor();
    const before = e.doc.sheets.all();
    for (const v of [0.9, 0.6, 0.35]) e.previewOpacity('objects', v);
    e.commitSheets(before);
    expect(e.doc.sheets.get('objects')?.opacity).toBe(0.35);
    e.undo();
    expect(e.doc.sheets.get('objects')?.opacity).toBe(1);
    expect(e.getState().canUndo).toBe(false);
  });

  it('a cópia fica na camada do original; em outro mapa vai para a camada em uso', () => {
    const e = new Editor();
    const id = e.addSheet('objects')!;
    withObject(e, 2, 2);
    e.setActiveSheet('objects');
    e.setTool('select');
    click(e, 2, 2);
    e.copySelection();
    e.startPaste();
    e.dropPaste();
    expect(e.doc.objects.all().map((o) => o.sheet)).toEqual([id, id]);
    e.setLayer(id, { locked: true });
    e.startPaste();
    expect(e.pasteBlocked(e.getState().placing!).layers).toEqual([id]);
    expect(e.dropPaste()).toBe(false);
    e.addMap(e.doc.options);
    const other = e.addSheet('objects')!;
    e.startPaste();
    e.dropPaste();
    expect(e.doc.objects.all().map((o) => o.sheet)).toEqual([other]);
  });

  it('a descrição da célula segue as camadas visíveis', () => {
    const e = new Editor();
    const o = e.addSheet('objects')!, t = e.addSheet('terrain')!;
    withObject(e, 3, 3);
    e.setTerrain(3);
    click(e, 3, 3);
    const say = () => describeCell(e, { col: 3, row: 3 });
    expect(say()).toBe('Célula 4, 4: Água, objeto Árvore');
    e.setLayer(t, { visible: false });
    e.setLayer(o, { visible: false });
    expect(say()).toBe('Célula 4, 4: Grama');
  });

  it('gerar um mapa esvazia as camadas criadas, num passo só', () => {
    const e = new Editor();
    e.addSheet('terrain');
    e.setTerrain(4);
    click(e, 3, 3);
    e.generate('cave', 1);
    expect(e.doc.sheets.coverAt(3, 3)).toBe(EMPTY);
    e.undo();
    expect(e.doc.sheets.coverAt(3, 3)).toBe(4);
  });
});

describe('camadas fora do editor', () => {
  function sample() {
    const e = new Editor();
    const o = e.addSheet('objects')!;
    e.renameSheet(o, 'Emboscada');
    withObject(e, 2, 2);
    const t = e.addSheet('terrain')!;
    e.setTerrain(3);
    e.setBrushSize(1);
    click(e, 6, 6);
    return { e, o, t };
  }

  it('salva e abre de novo; mapa sem camadas novas continua igual ao de antes', () => {
    const { e, o, t } = sample();
    e.previewOpacity(t, 0.6);
    const doc = parseMap(JSON.stringify(serializeDoc(e.doc)));
    expect(doc.sheets.all()).toEqual(e.doc.sheets.all());
    expect(doc.sheets.terrain(t).get(6, 6)).toBe(3);
    expect(doc.objects.all()[0].sheet).toBe(o);
    expect(serializeDoc(new Editor().doc)).not.toHaveProperty('sheets');
  });

  it('objeto de uma camada que não existe cai na básica', () => {
    const { e } = sample();
    const file = serializeDoc(e.doc);
    delete file.sheets;
    expect(parseMap(file).objects.all()[0]).not.toHaveProperty('sheet');
  });

  it('os jogadores não recebem o nome das camadas', () => {
    const { e, o } = sample();
    const map = forPlayers(e.doc);
    expect(JSON.stringify(map)).not.toContain('Emboscada');
    expect(parseMap(map).objects.all()[0].sheet).toBe(o);
  });

  it('na vista 3D, a água da camada afunda e a camada invisível some', () => {
    const { e, o, t } = sample();
    expect(buildSceneData(e.doc)).toMatchObject({ hasWater: true, props: [{}] });
    e.previewOpacity(t, 0.2);
    e.previewOpacity(o, 0);
    expect(buildSceneData(e.doc)).toMatchObject({ hasWater: false, props: [] });
  });
});
