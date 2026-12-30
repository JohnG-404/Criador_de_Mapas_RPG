import type { MapDocument } from '../core/doc/MapDocument';
import { inBounds, sameCell, type Cell, type Point } from '../core/grid/GridSystem';
import { cellSides, cornerOf, stepCell, stepCorner, stepSide, towardsSide } from '../core/grid/steps';
import { nearestCell } from '../core/tools/shapes';
import { hitSegment } from '../core/doc/walls';
import { describeCell } from './describeCell';
import { TOOLS, type Editor } from './Editor';

export interface KeyMods { shift?: boolean; alt?: boolean }

/** Onde o cursor para: no meio da célula, num canto (Parede) ou num lado (Porta). */
export type CursorKind = 'cell' | 'corner' | 'side';

/**
 * Cursor do mapa movido pelo teclado. Faz com o Editor o mesmo que o mouse:
 * - pincel livre, névoa e relevo pintam enquanto Enter estiver apertado;
 * - formas, paredes, estradas e régua começam num Enter e terminam no seguinte;
 * - Selecionar pega o item no Enter, e outro Enter o levanta para mover;
 * - o resto é um clique.
 */
export class KeyCursor {
  visible = false;
  private cell: Cell | null = null;
  private corner: Point = { x: 0, y: 0 };
  /** Coluna em que a pessoa está ao andar pelos cantos (ver stepCorner). */
  private anchorX = 0;
  private side = 0;
  private doc: MapDocument;
  /** Gesto começado por Enter: termina ao soltar a tecla ou no próximo Enter. */
  private gesture: 'hold' | 'toggle' | null = null;
  /** De onde Shift + setas estica a seleção. */
  private anchor: Cell | null = null;

  constructor(private editor: Editor, private onChange: () => void, private say: (text: string) => void) {
    this.doc = editor.doc;
  }

  get kind(): CursorKind {
    const { tool } = this.editor.getState();
    return tool === 'wall' ? 'corner' : tool === 'door' ? 'side' : 'cell';
  }

  get at(): Cell | null { return this.doc === this.editor.doc ? this.cell : null; }

  /** Um gesto do teclado está em andamento (o mouse parado não pode mexer nele). */
  get busy() { return this.gesture !== null && this.editor.gestureActive; }

  /** Ponto do mundo onde a ferramenta age. */
  get point(): Point | null {
    const cell = this.at;
    if (!cell) return null;
    const { grid } = this.doc;
    if (this.kind === 'corner') return this.corner;
    return this.kind === 'side' ? towardsSide(grid, cell, cellSides(grid)[this.side], 0.8) : grid.cellToWorld(cell);
  }

  /** O mouse clicou ali: o teclado continua dali. */
  follow(p: Point) {
    const cell = this.editor.doc.grid.worldToCell(p);
    if (this.busy) this.editor.cancelGesture();
    this.gesture = null;
    this.anchor = null;
    this.hide();
    if (cell) this.put(cell);
  }

  show() {
    if (!this.at) {
      const { grid } = this.editor.doc;
      const center = this.editor.viewCenter?.() ?? { x: 0, y: 0 };
      this.put(nearestCell(grid, center) ?? { col: 0, row: 0 });
    }
    this.visible = true;
    this.editor.hover(this.point);
    this.onChange();
  }

  hide() {
    if (!this.visible) return;
    this.visible = false;
    this.editor.hover(null);
    this.onChange();
  }

  /** O foco saiu do mapa: um traço já pintado fica, o resto do gesto é desfeito. */
  leave() {
    if (this.busy) {
      if (this.gesture === 'hold') this.editor.pointerUp();
      else this.editor.cancelGesture();
    }
    this.gesture = null;
    this.anchor = null;
    this.hide();
  }

  /** A ferramenta ou o mapa mudou. */
  sync() {
    if (this.gesture && !this.editor.gestureActive) this.gesture = null;
    if (!this.visible) return;
    if (!this.at) this.show();
    else this.editor.hover(this.point);
  }

  /** Alt apertado ou solto: mostra o que Alt + Enter apagaria. */
  setAlt(alt: boolean) { if (this.visible && !this.busy) this.editor.hover(this.point, { alt }); }

  /** Uma seta. A primeira só mostra onde o cursor está. */
  move(dir: Point, mods: KeyMods = {}) {
    if (!this.visible || !this.at) { this.show(); this.announce(); if (!mods.shift) return; }
    if (mods.shift && !this.busy) return this.stretch(dir);
    this.anchor = null;
    const { grid } = this.doc;
    const cell = this.cell!;
    if (this.kind === 'corner') {
      const next = stepCorner(grid, this.corner, cell, dir, this.anchorX);
      if (dir.x) this.anchorX = next.x;
      this.corner = next;
      // A célula abaixo e à direita do canto, para a descrição e para a troca de ferramenta.
      this.cell = nearestCell(grid, { x: next.x + grid.cellSize * 0.1, y: next.y + grid.cellSize * 0.2 }) ?? cell;
    } else if (this.kind === 'side') {
      const next = stepSide(grid, cell, this.side, dir);
      this.put(next.cell, next.side);
    } else {
      this.put(stepCell(grid, cell, dir), this.sideTowards(dir));
    }
    if (this.busy) this.editor.pointerMove(this.point!, mods);
    this.editor.hover(this.point);
    this.onChange();
    this.announce();
  }

  /** Enter apertado. */
  press(mods: KeyMods = {}) {
    if (!this.visible || !this.at) { this.show(); this.announce(); return; }
    const { editor } = this;
    if (this.busy) {
      editor.pointerUp(mods);
      this.gesture = null;
      this.done();
      return;
    }
    this.anchor = null;
    // O conta-gotas só lê o mapa: vale com a camada travada.
    if (!editor.toolLayerEditable && !(mods.alt && editor.eyedropper)) {
      this.say(`A camada da ferramenta ${this.toolName} está oculta ou travada`);
      return;
    }
    const { tool, paintShape, selection, scatter } = editor.getState();
    editor.pointerDown(this.target(), mods);
    const free = ((tool === 'brush' || tool === 'eraser') && paintShape === 'free') || (tool === 'object' && scatter.on);
    if (free || tool === 'fog' || tool === 'elevation') this.gesture = 'hold';
    else if (tool === 'select' || tool === 'label') {
      // O primeiro Enter só seleciona; o segundo, no que já estava selecionado, levanta para mover.
      const now = editor.getState().selection;
      const again = editor.carrying && (!now || (now.layer === selection?.layer && now.id === selection.id));
      this.gesture = again ? 'toggle' : null;
    } else this.gesture = 'toggle';
    if (this.gesture && !editor.gestureActive) this.gesture = null;
    if (!this.gesture && editor.gestureActive) editor.pointerUp(mods);
    if (this.gesture === 'toggle') {
      this.say(`${editor.carrying ? 'Movendo a seleção' : `${this.toolName}: começo marcado`}. Use as setas, Enter para terminar, Esc para cancelar`);
      this.onChange();
    } else if (!this.gesture) this.done();
  }

  /** Enter solto. */
  release() {
    if (this.gesture !== 'hold') return;
    if (this.busy) this.editor.pointerUp();
    this.gesture = null;
    this.done();
  }

  /** Esc: cancela o gesto do teclado. Devolve false se não havia nenhum. */
  cancel(): boolean {
    if (!this.busy) return false;
    this.editor.cancelGesture();
    this.gesture = null;
    this.say('Cancelado');
    this.editor.hover(this.point);
    return true;
  }

  private get toolName() { return TOOLS.find((t) => t.id === this.editor.getState().tool)!.name; }

  private put(cell: Cell, side = this.side) {
    this.doc = this.editor.doc;
    const { grid } = this.doc;
    this.cell = inBounds(grid, cell) ? cell : { col: 0, row: 0 };
    this.side = side < cellSides(grid).length ? side : 0;
    this.corner = cornerOf(grid, this.cell);
    this.anchorX = this.corner.x;
  }

  private sideTowards(dir: Point) {
    return cellSides(this.doc.grid).findIndex((s) => s.dir.x * dir.x + s.dir.y * dir.y > 0.8);
  }

  private done() {
    this.editor.hover(this.point);
    this.onChange();
    this.announce();
  }

  private announce() { if (this.at) this.say(describeCell(this.editor, this.at)); }

  /** Selecionar abre portas, que ficam na borda: sem item no meio da célula, vale a porta do lado para onde se andou. */
  private target(): Point {
    const p = this.point!;
    const { tool, layers, area } = this.editor.getState();
    if (tool !== 'select' || area || !layers.walls.visible || this.editor.itemAt(p)) return p;
    const { grid } = this.doc;
    const doors = this.doc.walls.all().filter((w) => w.kind === 'door');
    if (!doors.length) return p;
    const sides = cellSides(grid);
    for (const s of [sides[this.side], ...sides]) {
      if (hitSegment(doors, towardsSide(grid, this.at!, s, 1), grid.cellSize * 0.05)) return towardsSide(grid, this.at!, s, 0.9);
    }
    return p;
  }

  private stretch(dir: Point) {
    const { grid } = this.doc;
    this.anchor ??= this.cell!;
    const next = stepCell(grid, this.cell!, dir);
    this.put(next, this.sideTowards(dir));
    this.editor.selectCells(this.anchor, next);
    this.editor.hover(this.point);
    this.onChange();
    const w = Math.abs(next.col - this.anchor.col) + 1, h = Math.abs(next.row - this.anchor.row) + 1;
    this.say(sameCell(next, this.anchor) ? `Seleção de 1 célula` : `Seleção de ${w} por ${h} células`);
  }
}
