import { describe, expect, it } from 'vitest';
import { FOG_HIDDEN, MapDocument } from '../doc/MapDocument';
import type { WallSegment } from '../doc/walls';
import type { GridKind } from '../grid/GridSystem';
import { areaOnMap } from './areaOnMap';
import { AREA_SHAPES, effectArea, tokensInArea, type AreaShape, type EffectArea } from './effectArea';

const S = 32;
const newDoc = (gridKind: GridKind = 'square') => new MapDocument({ name: 'm', gridKind, cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
/** Parede entre dois cantos do grid, em células. */
function wall(doc: MapDocument, x0: number, y0: number, x1: number, y1: number, more: Partial<WallSegment> = {}) {
  const id = more.id ?? `w${doc.walls.size}`;
  doc.walls.put(id, { id, a: { x: x0 * S, y: y0 * S }, b: { x: x1 * S, y: y1 * S }, kind: 'wall', ...more });
  doc.walls.emit();
}
const at = (doc: MapDocument, col: number, row: number) => doc.grid.cellToWorld({ col, row });
const area = (doc: MapDocument, s: AreaShape, a: [number, number], b: [number, number], view: 'gm' | 'player' = 'gm') => areaOnMap(doc, s, at(doc, ...a), at(doc, ...b), view)!;
const has = (r: EffectArea, col: number, row: number) => r.hit.has(row * 20 + col);
const painted = (r: EffectArea, col: number, row: number) => r.cells.some((c) => c.col === col && c.row === row);
function hide(doc: MapDocument, fromCol: number, toCol = 19) {
  for (let row = 0; row < 20; row++) for (let col = fromCol; col <= toCol; col++) doc.fog.set(col, row, FOG_HIDDEN);
  doc.fog.flush();
}

describe('paredes cortam a área de efeito', () => {
  it('todos os formatos param numa parede', () => {
    for (const { id } of AREA_SHAPES) {
      const doc = newDoc();
      wall(doc, 10, 0, 10, 20);
      const r = area(doc, id, [7, 9], [12, 9]);
      expect(r.cells.length, id).toBeGreaterThan(0);
      expect(r.cells.every((c) => c.col < 10), id).toBe(true);
      expect([has(r, 9, 9), has(r, 10, 9)], id).toEqual([true, false]);
      expect(r.cut, id).toBe(true);
    }
  });

  it('sem parede no caminho, a área é a de sempre, nos dois grids', () => {
    for (const kind of ['square', 'hex'] as const) for (const { id } of AREA_SHAPES) {
      const doc = newDoc(kind);
      wall(doc, 0, 1, 20, 1);
      const r = area(doc, id, [9, 9], [12, 9]);
      expect(r.cells).toEqual(effectArea(doc.grid, id, at(doc, 9, 9), at(doc, 12, 9))!.cells);
      expect(r.cut).toBe(false);
    }
  });

  it('no grid hexagonal também corta', () => {
    const doc = newDoc('hex');
    const x = (at(doc, 9, 9).x + at(doc, 10, 9).x) / 2 / S;
    wall(doc, x, 0, x, 20);
    const r = area(doc, 'line', [7, 9], [12, 9]);
    expect([has(r, 9, 9), has(r, 10, 9), has(r, 12, 9)]).toEqual([true, false, false]);
  });

  it('porta fechada segura a área; aberta deixa passar', () => {
    const doc = newDoc();
    wall(doc, 10, 0, 10, 9);
    wall(doc, 10, 10, 10, 20);
    wall(doc, 10, 9, 10, 10, { id: 'p', kind: 'door' });
    expect(has(area(doc, 'line', [7, 9], [12, 9]), 11, 9)).toBe(false);
    wall(doc, 10, 9, 10, 10, { id: 'p', kind: 'door', open: true });
    expect(has(area(doc, 'line', [7, 9], [12, 9]), 11, 9)).toBe(true);
  });

  it('atrás de um pilar fica protegido, dos lados não', () => {
    const doc = newDoc();
    wall(doc, 10, 9, 10, 10);
    const r = area(doc, 'circle', [8, 9], [12, 9]);
    expect([has(r, 10, 9), has(r, 9, 9), has(r, 10, 7), has(r, 10, 11)]).toEqual([false, true, true, true]);
  });

  it('círculo que começa em cima da parede fica do lado para onde foi arrastado', () => {
    const doc = newDoc();
    wall(doc, 10, 0, 10, 20);
    const corner = { x: 10 * S, y: 10 * S };
    const right = areaOnMap(doc, 'circle', corner, at(doc, 13, 9))!;
    const left = areaOnMap(doc, 'circle', corner, at(doc, 6, 9))!;
    expect([has(right, 10, 9), has(right, 12, 11), has(right, 9, 9)]).toEqual([true, true, false]);
    expect([has(left, 9, 9), has(left, 7, 11), has(left, 10, 9)]).toEqual([true, true, false]);
  });

  it('token atrás da parede não é atingido, nem o grande que encosta nela', () => {
    const doc = newDoc();
    wall(doc, 10, 0, 10, 20);
    const token = (name: string, x: number, y: number, size: number) => ({ name, x: x * S, y: y * S, size });
    const list = [token('perto', 9.5, 9.5, 1), token('atrás', 10.5, 9.5, 1), token('ogro atrás', 10.5, 9.5, 3), token('ogro perto', 9, 9, 2)];
    expect(tokensInArea(doc.grid, area(doc, 'circle', [7, 9], [12, 9]), list).map((t) => t.name)).toEqual(['perto', 'ogro perto']);
  });

  it('mexer nas paredes refaz a área', () => {
    const doc = newDoc();
    expect(has(area(doc, 'line', [7, 9], [12, 9]), 11, 9)).toBe(true);
    wall(doc, 10, 0, 10, 20);
    expect(has(area(doc, 'line', [7, 9], [12, 9]), 11, 9)).toBe(false);
  });
});

describe('o corte não entrega paredes escondidas aos jogadores', () => {
  it('uma parede sob a névoa não muda nada na tela dos jogadores', () => {
    const shot = (withWall: boolean) => {
      const doc = newDoc();
      // Névoa numa faixa; do outro lado dela, tudo à vista.
      hide(doc, 9, 12);
      if (withWall) wall(doc, 11, 0, 11, 20);
      return { gm: area(doc, 'circle', [7, 9], [15, 9]), player: area(doc, 'circle', [7, 9], [15, 9], 'player') };
    };
    const a = shot(false), b = shot(true);
    expect(b.player.cells).toEqual(a.player.cells);
    expect([...b.player.hit]).toEqual([...a.player.hit]);
    expect(b.player.cut).toBe(a.player.cut);
    expect(has(b.gm, 14, 9)).toBe(false);
  });

  it('células na névoa não são pintadas para os jogadores, com ou sem parede na borda dela', () => {
    const doc = newDoc();
    hide(doc, 10);
    expect(painted(area(doc, 'circle', [7, 9], [12, 9]), 10, 9)).toBe(true);
    const free = area(doc, 'circle', [7, 9], [12, 9], 'player');
    expect([painted(free, 9, 9), painted(free, 10, 9)]).toEqual([true, false]);
    wall(doc, 10, 0, 10, 20);
    const walled = area(doc, 'circle', [7, 9], [12, 9], 'player');
    expect(walled.cells).toEqual(free.cells);
    expect(walled.cut).toBe(free.cut);
  });

  it('parede à vista corta também para os jogadores', () => {
    const doc = newDoc();
    wall(doc, 10, 0, 10, 20);
    expect(has(area(doc, 'line', [7, 9], [12, 9], 'player'), 11, 9)).toBe(false);
  });

  it('de uma parede comprida, só corta o trecho à vista', () => {
    const doc = newDoc();
    wall(doc, 10, 0, 10, 20);
    for (let row = 0; row < 9; row++) for (let col = 8; col <= 11; col++) doc.fog.set(col, row, FOG_HIDDEN);
    doc.fog.flush();
    expect(has(area(doc, 'line', [6, 4], [14, 4], 'player'), 13, 4)).toBe(true);
    expect(has(area(doc, 'line', [6, 12], [14, 12], 'player'), 13, 12)).toBe(false);
  });

  it('no mapa escuro, uma parede sem luz também não corta', () => {
    const doc = newDoc();
    doc.ambient.set('escuro');
    wall(doc, 10, 0, 10, 20);
    expect(has(area(doc, 'line', [7, 9], [12, 9], 'player'), 11, 9)).toBe(true);
    expect(area(doc, 'line', [7, 9], [12, 9], 'player').cells).toEqual([]);
    doc.tokens.put('t', { id: 't', name: 'Ana', ...at(doc, 7, 9), size: 1, color: '#fff', pc: true, light: { radius: 6, color: '#ffffff' } });
    doc.tokens.emit();
    const lit = area(doc, 'line', [7, 9], [12, 9], 'player');
    expect([painted(lit, 9, 9), has(lit, 11, 9)]).toEqual([true, false]);
  });
});
