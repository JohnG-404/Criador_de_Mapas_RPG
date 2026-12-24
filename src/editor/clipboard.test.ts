import { describe, expect, it } from 'vitest';
import { copyName, Editor } from './Editor';

const MAP = { name: 'Origem', gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 } as const;
const at = (e: Editor, col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
const click = (e: Editor, col: number, row: number, mods = {}) => { e.hover(at(e, col, row)); e.pointerDown(at(e, col, row), mods); e.pointerUp(mods); };
const drag = (e: Editor, a: [number, number], b: [number, number], mods = {}) => { e.pointerDown(at(e, ...a), mods); e.pointerMove(at(e, ...b), mods); e.pointerUp(mods); };
const S = 32;

/** Sala de 4 × 4 em (2,2), de piso de pedra, com barril em (3,3) e goblin em (4,4), selecionada. */
function room(e = new Editor(MAP)) {
  e.setTerrain(4); e.setPaintShape('rect');
  drag(e, [2, 2], [5, 5]);
  e.setTool('wall'); e.setWallShape('rect');
  e.pointerDown({ x: 2 * S, y: 2 * S }); e.pointerMove({ x: 6 * S, y: 6 * S }); e.pointerUp();
  e.setObjectAsset('barril'); click(e, 3, 3);
  e.setTokenTemplate('goblin'); click(e, 4, 4);
  e.setTool('select');
  e.pointerDown({ x: 2 * S + 1, y: 2 * S + 1 }); e.pointerMove({ x: 6 * S - 1, y: 6 * S - 1 }); e.pointerUp();
  return e;
}

describe('copiar e colar', () => {
  it('cola a área inteira num passo só, com itens novos e a cópia selecionada', () => {
    const e = room();
    const names = e.doc.tokens.all().map((t) => t.name);
    expect(e.copySelection()).toBe(true);
    e.hover(at(e, 12, 12));
    e.startPaste();
    expect(e.overlay.ghost).not.toBeNull();
    expect(e.doc.objects.size).toBe(1);
    click(e, 12, 12);
    expect(e.getState().placing).toBeNull();
    expect(e.doc.objects.size).toBe(2);
    expect(e.doc.walls.size).toBe(8);
    expect(new Set(e.doc.walls.all().map((w) => w.id)).size).toBe(8);
    expect(e.doc.tokens.all().map((t) => t.name)).toEqual([...names, `${names[0]} 2`]);
    const area = e.getState().area!;
    expect(area.cells).toHaveLength(16);
    for (const c of area.cells) expect(e.doc.terrain.getCell(c)).toBe(4);
    expect(area.walls).toHaveLength(4);
    e.undo();
    expect([e.doc.objects.size, e.doc.tokens.size, e.doc.walls.size]).toEqual([1, 1, 4]);
    expect(e.getState().area).toBeNull();
    e.redo();
    expect(e.doc.walls.size).toBe(8);
  });

  it('cola em outro mapa da campanha, com a imagem própria e a passagem', () => {
    const e = new Editor(MAP);
    const origin = e.doc;
    const key = e.importAsset({ name: 'x', data: 'data:image/png;base64,AA==', w: 1, h: 1 });
    click(e, 3, 3);
    const target = e.addMap({ ...MAP, name: 'Destino' });
    e.switchMap(origin.id);
    e.setTool('link'); click(e, 4, 4);
    e.setLinkTarget(target.id);
    e.selectAll();
    e.copySelection();
    e.switchMap(target.id);
    expect(e.startPaste()).toBe(true);
    expect(e.dropPaste()).toBe(true);
    expect(target.objects.all()[0].asset).toBe(key);
    expect(target.assets.get(key)).toBeTruthy();
    // A passagem levava ao próprio destino: chega sem destino.
    expect(target.links.all()[0].target).toBe('');
    expect(origin.objects.size).toBe(1);
  });

  it('entre grids diferentes passam só os itens', () => {
    const e = room();
    e.copySelection();
    e.addMap({ ...MAP, gridKind: 'hex' });
    e.startPaste();
    expect(e.pasteBlocked(e.getState().placing!).grid).toBe(true);
    e.dropPaste();
    expect(e.doc.walls.size).toBe(0);
    expect(e.doc.terrain.toArray().every((v) => v === 1)).toBe(true);
    const t = e.doc.tokens.all()[0];
    const center = e.doc.grid.cellToWorld(e.doc.grid.worldToCell(t)!);
    expect([t.x, t.y]).toEqual([center.x, center.y]);
  });

  it('no hexagonal o terreno mantém a forma ao colar', () => {
    const e = new Editor({ ...MAP, gridKind: 'hex' });
    e.setTerrain(4); e.setPaintShape('ellipse'); drag(e, [2, 2], [6, 6]);
    const painted = () => [...e.doc.terrain.toArray()].filter((v) => v === 4).length;
    const n = painted();
    e.setTool('select');
    const a = at(e, 2, 2), b = at(e, 6, 6);
    e.pointerDown({ x: a.x - 20, y: a.y - 14 }); e.pointerMove({ x: b.x + 20, y: b.y + 14 }); e.pointerUp();
    e.copySelection();
    e.startPaste();
    click(e, 13, 13);
    expect(painted()).toBe(n * 2);
  });

  it('Esc cancela e devolve a seleção; Shift solta várias', () => {
    const e = room();
    const area = e.getState().area;
    e.duplicateSelection();
    expect(e.getState().clipboard).toBeNull();
    expect(e.getState().area).toBeNull();
    e.cancelPaste();
    expect(e.getState().area).toEqual(area);
    expect(e.doc.objects.size).toBe(1);
    e.duplicateSelection();
    click(e, 12, 4, { shift: true });
    click(e, 12, 12, { shift: true });
    expect(e.getState().placing).not.toBeNull();
    e.cancelPaste();
    expect(e.doc.objects.size).toBe(3);
  });

  it('duplica um token só, com ficha própria', () => {
    const e = new Editor(MAP);
    e.setTokenTemplate('goblin'); click(e, 4, 4);
    e.duplicateSelection();
    click(e, 8, 8);
    const [a, b] = e.doc.tokens.all();
    expect(at(e, 8, 8)).toEqual({ x: b.x, y: b.y });
    expect(e.getState().selection).toEqual({ layer: 'tokens', id: b.id });
    e.changeHp(-1);
    expect(e.doc.tokens.get(b.id)!.sheet!.hp).toBe(a.sheet!.hp - 1);
  });

  it('rótulos de texto vão junto, sozinhos ou na área, com tamanho e rotação', () => {
    const e = new Editor(MAP);
    const id = 'r-teste';
    e.doc.labels.put(id, { id, ...at(e, 4, 4), text: 'Taverna', size: 1.2, rot: 30 });
    e.selectAll();
    e.copySelection();
    e.addMap({ ...MAP, name: 'Outro' });
    e.startPaste();
    e.dropPaste();
    const pasted = e.doc.labels.all()[0];
    expect(pasted).toMatchObject({ text: 'Taverna', size: 1.2, rot: 30 });
    expect(e.getState().area!.labels).toEqual([pasted.id]);
    e.setTool('select');
    e.clearSelection();
    click(e, 4, 4);
    expect(e.duplicateSelection()).toBe(true);
    click(e, 12, 9);
    expect(e.doc.labels.size).toBe(2);
    expect(e.getState().selection).toEqual({ layer: 'labels', id: e.doc.labels.all()[1].id });
  });

  it('camada travada e fora do mapa ficam de fora', () => {
    const e = room();
    e.copySelection();
    e.setLayer('objects', { locked: true });
    e.startPaste();
    expect(e.pasteBlocked(e.getState().placing!).layers).toEqual(['objects']);
    // Metade da sala cai fora do mapa.
    click(e, 19, 19);
    expect(e.doc.objects.size).toBe(1);
    expect(e.doc.walls.size).toBeLessThan(8);
    expect(e.getState().area!.cells.length).toBeLessThan(16);
  });

  it('setas andam com o fantasma, uma célula por vez', () => {
    const e = room();
    e.duplicateSelection();
    e.hover(at(e, 10, 10));
    const x = e.overlay.ghost!.delta.x;
    expect(e.nudgePaste({ x: 1, y: 0 })).toBe(true);
    expect(e.overlay.ghost!.delta.x).toBe(x + S);
  });

  it('trocar de ferramenta ou de mapa larga a colagem', () => {
    const e = room();
    e.duplicateSelection();
    e.setTool('brush');
    expect([e.getState().placing, e.getState().tool]).toEqual([null, 'brush']);
  });

  it('nomes das cópias', () => {
    expect(copyName('Goblin 2', ['Goblin', 'Goblin 2'])).toBe('Goblin 3');
    expect(copyName('B', ['A', 'B'])).toBe('C');
    expect(copyName('Aldric', [])).toBe('Aldric');
  });
});

describe('formas no editor', () => {
  it('a forma só pinta ao soltar, e é um passo de desfazer', () => {
    const e = new Editor(MAP);
    e.setTerrain(4); e.setPaintShape('rect'); e.setShapeFill(false); e.setBrushSize(1);
    e.pointerDown(at(e, 2, 2)); e.pointerMove(at(e, 5, 4));
    expect(e.overlay.shape!.cells).toHaveLength(10);
    expect(e.overlay.size!.text).toBe('4 × 3 células');
    expect(e.doc.terrain.get(2, 2)).toBe(1);
    e.pointerUp();
    expect(e.overlay.shape).toBeNull();
    expect(e.doc.terrain.get(2, 2)).toBe(4);
    expect(e.doc.terrain.get(3, 3)).toBe(1);
    e.undo();
    expect(e.doc.terrain.get(2, 2)).toBe(1);
  });

  it('a borracha apaga com a forma', () => {
    const e = new Editor(MAP);
    e.setTool('eraser'); e.setPaintShape('line'); e.setBrushSize(1);
    drag(e, [0, 0], [3, 0]);
    expect([0, 1, 2, 3, 4].map((c) => e.doc.terrain.get(c, 0))).toEqual([0, 0, 0, 0, 1]);
  });

  it('sala redonda aceita porta no trecho reto', () => {
    const e = new Editor(MAP);
    e.setTool('wall'); e.setWallShape('ellipse');
    e.pointerDown({ x: 2 * S, y: 2 * S }); e.pointerMove({ x: 8 * S, y: 8 * S }); e.pointerUp();
    expect(e.doc.walls.size).toBe(8);
    e.setTool('door');
    e.pointerDown({ x: 4.5 * S, y: 2 * S + 2 }); e.pointerUp();
    expect(e.doc.walls.all().filter((w) => w.kind === 'door')).toHaveLength(1);
    // O trecho de cima (2 células) foi cortado: sobra uma parede de 1 célula ao lado da porta.
    expect(e.doc.walls.size).toBe(9);
  });

  it('Shift com a parede reta continua fazendo uma sala', () => {
    const e = new Editor(MAP);
    e.setTool('wall');
    e.pointerDown({ x: 64, y: 64 }, { shift: true }); e.pointerMove({ x: 160, y: 128 }, { shift: true }); e.pointerUp({ shift: true });
    expect(e.doc.walls.size).toBe(4);
  });
});
