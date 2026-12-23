import { describe, expect, it } from 'vitest';
import { FOG_CLEAR, FOG_HIDDEN, MapDocument } from './MapDocument';
import { checkWalk, stepTowards } from './movement';

const make = (gridKind: 'square' | 'hex' = 'square', side = 10) => new MapDocument({ name: 't', gridKind, cols: side, rows: side, fill: 1, cellMeters: 1.5 });
const at = (d: MapDocument, col: number, row: number) => d.grid.cellToWorld({ col, row });
/** Parede vertical na borda esquerda da coluna `col`, da linha 0 até `to`. */
const wall = (d: MapDocument, col: number, to: number, door?: { open: boolean }) => {
  const s = d.grid.cellSize;
  d.walls.put('w', { id: 'w', a: { x: col * s, y: 0 }, b: { x: col * s, y: to * s }, kind: door ? 'door' : 'wall', ...(door?.open ? { open: true } : {}) });
};

describe('caminho do personagem', () => {
  it('encaixa no centro da célula e recusa fora do mapa', () => {
    const d = make();
    const p = at(d, 4, 4);
    expect(checkWalk(d, at(d, 0, 0), { x: p.x + 5, y: p.y - 5 })).toEqual({ ok: true, ...p });
    expect(checkWalk(d, at(d, 0, 0), { x: -50, y: 0 })).toEqual({ ok: false, reason: 'fora' });
  });

  it('não atravessa parede, mas dá a volta quando há passagem', () => {
    const d = make();
    wall(d, 5, 10);
    expect(checkWalk(d, at(d, 2, 2), at(d, 7, 2))).toEqual({ ok: false, reason: 'parede' });
    wall(d, 5, 9);
    expect(checkWalk(d, at(d, 2, 2), at(d, 7, 2)).ok).toBe(true);
  });

  it('porta fechada barra; aberta deixa passar', () => {
    const d = make();
    wall(d, 5, 10, { open: false });
    expect(checkWalk(d, at(d, 2, 2), at(d, 7, 2)).ok).toBe(false);
    wall(d, 5, 10, { open: true });
    expect(checkWalk(d, at(d, 2, 2), at(d, 7, 2)).ok).toBe(true);
  });

  it('parede na diagonal, que passa pelo centro das células, também barra', () => {
    const d = make();
    const s = d.grid.cellSize;
    d.walls.put('w', { id: 'w', a: { x: 0, y: 0 }, b: { x: 10 * s, y: 10 * s }, kind: 'wall' });
    expect(checkWalk(d, at(d, 7, 2), at(d, 2, 7))).toEqual({ ok: false, reason: 'parede' });
  });

  it('não entra na névoa; no escuro só tateia a célula vizinha', () => {
    const d = make();
    for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) d.fog.set(c, r, c < 3 ? FOG_CLEAR : FOG_HIDDEN);
    expect(checkWalk(d, at(d, 2, 2), at(d, 3, 2))).toEqual({ ok: false, reason: 'nevoa' });
    d.ambient.set('escuro');
    expect(checkWalk(d, at(d, 2, 2), at(d, 3, 2)).ok).toBe(true);
    expect(checkWalk(d, at(d, 2, 2), at(d, 4, 2)).ok).toBe(false);
    wall(d, 3, 10);
    expect(checkWalk(d, at(d, 2, 2), at(d, 3, 2))).toEqual({ ok: false, reason: 'parede' });
  });

  it('responde rápido num mapa grande cheio de paredes', () => {
    const d = make('square', 300);
    const s = d.grid.cellSize;
    for (let i = 0; i < 3000; i++) { const x = (i % 299) * s, y = Math.floor(i / 299) * 20 * s; d.walls.put(`w${i}`, { id: `w${i}`, a: { x, y }, b: { x, y: y + s }, kind: 'wall' }); }
    const t = performance.now();
    expect(checkWalk(d, at(d, 0, 1), at(d, 200, 100)).ok).toBe(true);
    expect(performance.now() - t).toBeLessThan(1500);
  });

  it('setas andam uma célula, também no hexágono', () => {
    const q = make();
    expect(stepTowards(q, at(q, 4, 4), { x: 1, y: 0 })).toEqual(at(q, 5, 4));
    expect(stepTowards(q, at(q, 0, 4), { x: -1, y: 0 })).toBeNull();
    const h = make('hex');
    expect(stepTowards(h, at(h, 4, 4), { x: -1, y: 0 })).toEqual(at(h, 3, 4));
    expect(stepTowards(h, at(h, 4, 4), { x: 0, y: -1 })!.y).toBeLessThan(at(h, 4, 4).y);
  });
});
