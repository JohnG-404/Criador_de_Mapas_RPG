import { describe, expect, it } from 'vitest';
import type { PointerMods } from './Editor';
import { Editor } from './Editor';

function draw(e: Editor, pts: [number, number][], mods: PointerMods = {}) {
  e.pointerDown({ x: pts[0][0], y: pts[0][1] }, mods);
  for (const [x, y] of pts.slice(1)) e.pointerMove({ x, y }, mods);
  e.pointerUp();
}
const start = () => {
  const e = new Editor();
  e.setTool('path');
  return e;
};
const at = (x: number, y: number) => ({ x, y });

describe('ferramenta Estrada e rio', () => {
  it('desenha num passo só do histórico, com desfazer e refazer', () => {
    const e = start();
    draw(e, [[100, 100], [300, 120], [500, 300]]);
    expect(e.doc.paths.size).toBe(1);
    expect(e.doc.paths.all()[0]).toMatchObject({ terrain: 21, w0: 1.5, w1: 1.5 });
    expect(e.history.undoLabel).toBe('Estrada');
    e.undo();
    expect(e.doc.paths.size).toBe(0);
    e.redo();
    expect(e.doc.paths.size).toBe(1);
  });

  it('rio usa água e a largura escolhida; Shift faz uma reta', () => {
    const e = start();
    e.setPathStyle('river');
    e.setPathWidth(0.5, 6);
    draw(e, [[100, 100], [300, 500], [700, 100]], { shift: true });
    const p = e.doc.paths.all()[0];
    expect(p).toMatchObject({ terrain: 3, w0: 0.5, w1: 6 });
    expect(p.pts.filter((_, i) => i % 3 === 1).every((dy) => dy === 0)).toBe(true);
  });

  it('clique seleciona para ajustar; Alt + clique apaga', () => {
    const e = start();
    draw(e, [[100, 100], [600, 100]]);
    draw(e, [[300, 100]]);
    expect(e.selectedPath()).not.toBeNull();
    e.setPathWidth(3, 4);
    e.setPathStyle('road', 10);
    expect(e.selectedPath()).toMatchObject({ w0: 3, w1: 4, terrain: 10 });
    // O próximo traço continua com a largura de antes.
    expect(e.getState().pathWidths.road).toEqual([1.5, 1.5]);
    draw(e, [[300, 800]]);
    expect(e.selectedPath()).toBeNull();
    e.pointerDown(at(300, 100), { alt: true });
    e.pointerUp();
    expect(e.doc.paths.size).toBe(0);
    expect(e.history.undoLabel).toBe('Apagar estrada');
  });

  it('Selecionar: clique pega, arrastar move, e a caixa pode começar em cima', () => {
    const e = start();
    draw(e, [[100, 100], [600, 100]]);
    e.setTool('select');
    draw(e, [[300, 100], [700, 300]]);
    expect(e.getState().selection).toBeNull();
    expect(e.getState().area).not.toBeNull();
    e.clearSelection();
    draw(e, [[300, 100]]);
    expect(e.selectedPath()).not.toBeNull();
    draw(e, [[300, 100], [340, 160]]);
    expect(e.doc.paths.all()[0]).toMatchObject({ x: 140, y: 160 });
    expect(e.history.undoLabel).toBe('Mover estrada');
    e.undo();
    expect(e.doc.paths.all()[0]).toMatchObject({ x: 100, y: 100 });
    e.deleteSelection();
    expect(e.doc.paths.size).toBe(0);
  });

  it('seleção em área leva a estrada junto e apaga', () => {
    const e = start();
    draw(e, [[100, 100], [300, 100]]);
    e.setTool('select');
    draw(e, [[40, 40], [400, 200]]);
    expect(e.getState().area!.paths).toHaveLength(1);
    draw(e, [[60, 180], [60 + 64, 180]]);
    expect(e.doc.paths.all()[0]).toMatchObject({ x: 164, y: 100 });
    e.deleteSelection();
    expect(e.doc.paths.size).toBe(0);
    e.undo();
    expect(e.doc.paths.size).toBe(1);
  });

  it('camada travada não aceita desenho, e trocar de ferramenta no meio do traço termina ele', () => {
    const e = start();
    e.setLayer('paths', { locked: true });
    draw(e, [[100, 100], [600, 100]]);
    expect(e.doc.paths.size).toBe(0);
    e.setLayer('paths', { locked: false });
    e.pointerDown(at(100, 100));
    e.pointerMove(at(600, 100));
    e.setTool('brush');
    expect(e.doc.paths.size).toBe(1);
    expect(e.isStroking).toBe(false);
  });

  it('gerar um mapa tira os caminhos, e desfazer traz de volta', () => {
    const e = start();
    draw(e, [[100, 100], [600, 100]]);
    e.generate('region', 1);
    expect(e.doc.paths.size).toBe(0);
    e.undo();
    expect(e.doc.paths.size).toBe(1);
  });
});
