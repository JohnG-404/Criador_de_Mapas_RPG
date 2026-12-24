import { describe, expect, it } from 'vitest';
import { Editor } from '../../editor/Editor';
import { cleanLabels, DEFAULT_LABEL_SIZE, hitLabel, MAX_LABEL_CHARS, MAX_LABEL_SIZE, stepLabelSize, type MapLabel } from './labels';
import { isBlankMap, MapDocument } from './MapDocument';
import { parseMap, serializeDoc } from './serialize';

const options = { name: 't', gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 } as const;
const label = (p: Partial<MapLabel> = {}): MapLabel => ({ id: 'r1', x: 320, y: 320, text: 'Biblioteca', size: 1, rot: 0, ...p });

describe('rótulos no arquivo', () => {
  it('salva e abre igual, e um mapa sem rótulos não ganha campo novo', () => {
    const doc = new MapDocument(options);
    expect(serializeDoc(doc)).not.toHaveProperty('labels');
    expect(isBlankMap(doc)).toBe(true);
    doc.labels.put('r1', label({ rot: 45, size: 2.5 }));
    expect(isBlankMap(doc)).toBe(false);
    expect(parseMap(JSON.stringify(serializeDoc(doc))).labels.all()).toEqual([label({ rot: 45, size: 2.5 })]);
  });

  it('conserta ou descarta dados estranhos', () => {
    expect(cleanLabels('x')).toEqual([]);
    expect(cleanLabels([null, { id: 1, x: 0, y: 0 }, { id: 'a', x: NaN, y: 0 }])).toEqual([]);
    const [l] = cleanLabels([{ id: 'a', x: 1, y: 2, text: `Rua\n do   Sol ${'x'.repeat(100)}`, size: 999, rot: -90 }]);
    expect(l).toMatchObject({ size: MAX_LABEL_SIZE, rot: 270 });
    expect(l.text.startsWith('Rua do Sol x')).toBe(true);
    expect(l.text).toHaveLength(MAX_LABEL_CHARS);
    expect(cleanLabels([{ id: 'a', x: 1, y: 2, text: 5 }])).toEqual([{ id: 'a', x: 1, y: 2, text: '', size: DEFAULT_LABEL_SIZE, rot: 0 }]);
  });
});

describe('rótulos no editor', () => {
  it('o clique acompanha a rotação do texto', () => {
    expect(hitLabel(label(), 32, { x: 400, y: 320 })).toBe(true);
    expect(hitLabel(label(), 32, { x: 320, y: 400 })).toBe(false);
    expect(hitLabel(label({ rot: 90 }), 32, { x: 320, y: 400 })).toBe(true);
    expect(hitLabel(label({ rot: 90 }), 32, { x: 400, y: 320 })).toBe(false);
  });

  it('[ e ] vão e voltam pelos mesmos tamanhos', () => {
    let s = 1.8;
    const up = [s];
    while (s < 3) up.push(s = stepLabelSize(s, 1));
    const down = [s];
    while (s > 1.8) down.push(s = stepLabelSize(s, -1));
    expect(down.reverse()).toEqual(up);
  });

  it('cria, edita, gira, move e desfaz', () => {
    const ed = new Editor({ ...options });
    const click = (x: number, y: number) => { ed.pointerDown({ x, y }); ed.pointerUp(); };
    ed.setTool('label');
    click(-50, 100);
    expect(ed.doc.labels.size).toBe(0);
    click(161, 158);
    ed.updateLabel({ text: '  Rua   Alta ' });
    ed.resizeSelection(1);
    ed.rotateSelection(-15);
    expect(ed.selectedLabel()).toMatchObject({ x: 160, y: 160, text: 'Rua Alta', size: 0.9, rot: 345 });
    // Clicar em cima seleciona em vez de criar outro; o próximo nasce com o mesmo tamanho.
    ed.clearSelection();
    click(165, 160);
    expect(ed.doc.labels.size).toBe(1);
    expect(ed.selectedLabel()?.text).toBe('Rua Alta');
    click(480, 480);
    expect(ed.selectedLabel()).toMatchObject({ text: '', size: 0.9, rot: 0 });

    ed.setTool('select');
    ed.pointerDown({ x: 160, y: 160 });
    ed.pointerMove({ x: 256, y: 160 });
    ed.pointerMove({ x: -80, y: 160 });
    ed.pointerUp();
    expect(ed.selectedLabel()).toMatchObject({ x: 256, y: 160 });
    ed.undo();
    expect(ed.selectedLabel()).toMatchObject({ x: 160, y: 160 });
    ed.deleteSelection();
    expect(ed.doc.labels.size).toBe(1);
  });

  it('entra na seleção em área, com filtro, e se move junto', () => {
    const ed = new Editor({ ...options });
    ed.doc.labels.put('r1', label({ x: 160, y: 160 }));
    ed.setLayer('terrain', { locked: true });
    ed.selectAll();
    const area = ed.getState().area!;
    expect(area.labels).toEqual(['r1']);
    ed.setAreaFilter('labels', false);
    expect(ed.activeIds(area, 'labels')).toEqual([]);
    ed.setAreaFilter('labels', true);
    ed.pointerDown({ x: 160, y: 160 });
    ed.pointerMove({ x: 192, y: 160 });
    ed.pointerUp();
    expect(ed.doc.labels.get('r1')!.x).toBe(192);
    ed.deleteSelection();
    expect(ed.doc.labels.size).toBe(0);
    ed.undo();
    expect(ed.doc.labels.size).toBe(1);
  });
});
