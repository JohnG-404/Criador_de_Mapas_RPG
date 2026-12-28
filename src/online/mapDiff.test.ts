import { describe, expect, it } from 'vitest';
import { FOG_CLEAR, FOG_HIDDEN, MapDocument } from '../core/doc/MapDocument';
import { newSheetId, type Sheet } from '../core/doc/layers';
import { decodeLayer, parseMap, type MapFile } from '../core/doc/serialize';
import { createRng } from '../core/procgen/rng';
import { applyPatch, canDiff, diffCells, diffMap } from './mapDiff';
import { forPlayers } from './protocol';

const blank = () => new MapDocument({ name: 't', gridKind: 'square', cols: 40, rows: 30, fill: 1, cellMeters: 1.5 });
const wire = <T>(v: T): T => JSON.parse(JSON.stringify(v));
const sent = (doc: MapDocument) => wire(forPlayers(doc));
const floor = (name: string): Sheet => ({ id: newSheetId(), kind: 'terrain', name, opacity: 1 });
const token = (id: string, x = 16) => ({ id, name: `Token ${id}`, x, y: 16, size: 1, color: '#b8322c' });
/** Vai pela rede e volta o mapa novo. */
const round = (a: MapFile, b: MapFile) => {
  const patch = wire(diffMap(a, b));
  const before = JSON.stringify(a);
  const out = applyPatch(a, patch);
  expect(out).toEqual(b);
  // `toEqual` não olha a ordem dos campos, mas a dos itens (a de desenho) sim.
  expect(JSON.stringify(a)).toBe(before);
  return patch;
};

describe('diferença entre dois mapas', () => {
  it('mover um token manda só esse token', () => {
    const doc = blank();
    for (let i = 0; i < 50; i++) doc.tokens.put(`t${i}`, token(`t${i}`, i * 20));
    const a = sent(doc);
    doc.tokens.put('t7', token('t7', 999));
    expect(round(a, sent(doc))).toEqual({ items: { tokens: { put: [token('t7', 999)] } } });
  });

  it('pintar manda só as células pintadas, inclusive numa camada do mestre', () => {
    const doc = blank();
    const sheet = floor('Segundo andar');
    doc.sheets.set([...doc.sheets.all(), sheet]);
    const a = sent(doc);
    doc.terrain.set(3, 3, 5);
    doc.sheets.terrain(sheet.id).set(10, 10, 4);
    const patch = round(a, sent(doc));
    expect(Object.keys(patch)).toEqual(['cells']);
    expect(Object.keys(patch.cells!)).toEqual(['terrain', `sheet:${sheet.id}`]);
    expect(patch.cells!.terrain).toHaveLength(4);
  });

  it('camadas e campos que aparecem e somem', () => {
    const doc = blank();
    const flat = sent(doc);
    doc.elevation.set(2, 2, doc.elevation.get(2, 2) + 2);
    doc.ambient.set('escuro');
    doc.labels.put('l', { id: 'l', x: 200, y: 200, text: 'Salão', size: 1, rot: 0 });
    const full = sent(doc);
    round(flat, full);
    expect(round(full, flat).unset).toEqual(expect.arrayContaining(['elevation', 'ambient']));
  });

  it('trocar a ordem de desenho manda a lista inteira', () => {
    const doc = blank();
    for (const id of ['a', 'b', 'c']) doc.objects.put(id, { id, asset: 'tree', x: 16, y: 16, rot: 0, scale: 1 });
    const a = sent(doc);
    const first = doc.objects.get('a')!;
    doc.objects.put('a', null);
    doc.objects.put('a', first);
    expect(Object.keys(round(a, sent(doc)))).toEqual(['set']);
  });

  it('inimigo que entra na névoa sai do mapa dos jogadores, e a mudança não conta mais nada dele', () => {
    const doc = blank();
    doc.tokens.put('orc', { ...token('orc'), name: 'Orc chefe' });
    const a = sent(doc);
    doc.fog.set(0, 0, FOG_HIDDEN);
    doc.tokens.put('orc', { ...token('orc', 20), name: 'Orc chefe furioso' });
    const b = sent(doc);
    const patch = round(a, b);
    expect(patch.items).toEqual({ tokens: { del: ['orc'] } });
    expect(JSON.stringify(patch)).not.toContain('chefe');
    // Escondido, ele anda sem que nada seja enviado.
    doc.tokens.put('orc', { ...token('orc', 10), name: 'Orc chefe' });
    expect(diffMap(b, sent(doc))).toEqual({});
  });

  it('mapas com outro id ou outro grid vão inteiros', () => {
    const a = sent(blank());
    expect(canDiff(a, wire(a))).toBe(true);
    expect(canDiff(a, sent(blank()))).toBe(false);
    expect(canDiff(a, { ...a, options: { ...a.options, cols: 41 } })).toBe(false);
  });

  it('mudança que não serve para este mapa dá erro em vez de estragar o mapa', () => {
    const a = sent(blank());
    const beyond = diffCells(new Uint8Array(5000), new Uint8Array(5000).fill(1, 4999));
    for (const cells of [{ terrain: beyond }, { terrain: 'gA==' }, { elevation: 'AAEB' }] as Record<string, string>[]) expect(() => applyPatch(a, { cells })).toThrow();
    expect(() => applyPatch(a, { items: { nada: { del: ['x'] } } })).toThrow();
  });

  it('600 edições ao acaso, uma em cima da outra, chegam iguais', () => {
    const rng = createRng(20261228);
    const int = (n: number) => Math.floor(rng.next() * n);
    const doc = blank();
    const extra = floor('Extra');
    doc.sheets.set([...doc.sheets.all(), extra]);
    let player = sent(doc);
    for (let i = 0; i < 600; i++) {
      for (let k = int(3); k >= 0; k--) {
        const id = `i${int(25)}`, x = int(1280), y = int(960);
        const layer = [doc.terrain, doc.fog, doc.elevation, doc.sheets.terrain(extra.id)][int(4)];
        const what = int(6);
        if (what === 0) for (let n = int(30), c = int(40), r = int(30), v = layer === doc.fog ? int(2) : 1 + int(6); n >= 0; n--) layer.set((c + n) % 40, r, v);
        else if (what === 1) doc.tokens.put(id, int(4) ? { ...token(id, x), y } : null);
        else if (what === 2) doc.objects.put(id, int(4) ? { id, asset: 'tree', x, y, rot: int(360), scale: 1 } : null);
        else if (what === 3) doc.walls.put(id, int(4) ? { id, a: { x, y }, b: { x: y, y: x }, kind: int(2) ? 'wall' : 'door' } : null);
        else if (what === 4) doc.labels.put(id, int(4) ? { id, x, y, text: `Sala ${x}`, size: 1, rot: 0 } : null);
        else doc.ambient.set(int(2) ? 'claro' : 'escuro');
      }
      const next = sent(doc);
      player = applyPatch(player, wire(diffMap(player, next)));
      expect(player).toEqual(next);
    }
    expect(decodeLayer(player.terrain, 1200)).toEqual(doc.terrain.toArray());
    expect(parseMap(player).fog.toArray().some((v) => v !== FOG_CLEAR)).toBe(true);
  });
});
