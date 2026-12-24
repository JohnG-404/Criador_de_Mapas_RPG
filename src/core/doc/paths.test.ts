import { describe, expect, it } from 'vitest';
import { buildChunkMask } from '../../render/terrainMask';
import { buildSceneData, effectsSurface, groundHeights, WATER_DEPTH } from '../../render3d/sceneData';
import { forPlayers } from '../../online/protocol';
import { MapDocument } from './MapDocument';
import { cleanPaths, hitPath, pathFromStroke, pathInRect, pathLookup, pathShape, topPathAt, type MapPath } from './paths';
import { docToJson, parseMap } from './serialize';

const CELL = 32;
const opts = { name: 'M', gridKind: 'square' as const, cols: 40, rows: 30, fill: 1, cellMeters: 1.5 };
const line = (id: string, terrain: number, w0: number, w1: number, y = 320, x0 = 64, x1 = 960) =>
  pathFromStroke([{ x: x0, y, p: 1 }, { x: x1, y, p: 1 }], CELL, { id, terrain, w0, w1 })!;

describe('traço de estrada e rio', () => {
  it('tira o tremor da mão, mantém as pontas e a curva', () => {
    const raw = Array.from({ length: 200 }, (_, i) => ({ x: 100 + i * 4, y: 300 + Math.sin(i / 32) * 100 + (i % 2 ? 6 : -6), p: 1 }));
    const p = pathFromStroke(raw, CELL, { id: 'a', terrain: 2, w0: 2, w1: 2 })!;
    const { samples, count } = pathShape(p, CELL);
    expect(samples[0]).toBeCloseTo(raw[0].x, 0);
    expect(samples[count * 3 - 3]).toBeCloseTo(raw[199].x, 0);
    for (let i = 8; i < count - 8; i++) {
      const x = samples[i * 3], y = samples[i * 3 + 1];
      expect(Math.abs(y - (300 + Math.sin((x - 100) / 128) * 100))).toBeLessThan(5);
    }
    expect(p.pts.length / 3).toBeLessThan(60);
  });

  it('a largura vai do começo ao fim, e a caneta alarga', () => {
    const { samples, count } = pathShape(line('a', 2, 1, 4), CELL);
    expect(samples[2]).toBeCloseTo(16);
    expect(samples[count * 3 - 1]).toBeCloseTo(64);
    const pen = pathFromStroke([{ x: 0, y: 0, p: 0.5 }, { x: 640, y: 0, p: 1.5 }], CELL, { id: 'b', terrain: 2, w0: 2, w1: 2 })!;
    const s = pathShape(pen, CELL);
    expect(s.samples[s.count * 3 - 1]).toBeGreaterThan(s.samples[2] * 2);
  });

  it('um clique não vira caminho', () => {
    expect(pathFromStroke([{ x: 5, y: 5, p: 1 }], CELL, { id: 'a', terrain: 2, w0: 1, w1: 1 })).toBeNull();
    expect(pathFromStroke([{ x: 5, y: 5, p: 1 }, { x: 9, y: 5, p: 1 }], CELL, { id: 'a', terrain: 2, w0: 1, w1: 1 })).toBeNull();
  });

  it('acha o caminho de cima no ponto', () => {
    const river = line('r', 3, 3, 3), road = pathFromStroke([{ x: 500, y: 100, p: 1 }, { x: 500, y: 600, p: 1 }], CELL, { id: 'e', terrain: 2, w0: 1, w1: 1 })!;
    expect(hitPath(river, CELL, { x: 300, y: 340 })).toBe(true);
    expect(hitPath(river, CELL, { x: 300, y: 420 })).toBe(false);
    expect(topPathAt([river, road], CELL, { x: 500, y: 320 })).toBe(road);
    const at = pathLookup([river, road], CELL);
    expect([at(500, 320), at(300, 320), at(300, 500)]).toEqual([2, 3, 0]);
  });

  it('a seleção em área pega só o que está inteiro, sem contar o que sai do mapa', () => {
    const map = { x: 0, y: 0, width: 1280, height: 960 };
    const p = line('a', 2, 1, 1, 320, -60, 600);
    expect(pathInRect(p, CELL, { x: 0, y: 200, width: 640, height: 200 }, map)).toBe(true);
    expect(pathInRect(p, CELL, { x: 0, y: 200, width: 400, height: 200 }, map)).toBe(false);
  });
});

describe('caminhos no mapa', () => {
  const withPath = (...paths: MapPath[]) => {
    const doc = new MapDocument(opts);
    for (const p of paths) doc.paths.put(p.id, p);
    return doc;
  };

  it('salva, abre e vai para os jogadores; arquivo sem caminhos continua igual', () => {
    const p = line('a', 21, 1, 3);
    const doc = withPath(p);
    expect(parseMap(docToJson(doc)).paths.all()).toEqual([p]);
    expect(forPlayers(doc).paths).toEqual([p]);
    expect(docToJson(new MapDocument(opts))).not.toContain('paths');
  });

  it('descarta caminhos estragados e limita a largura', () => {
    const p = line('a', 21, 1, 3);
    expect(cleanPaths([null, { ...p, terrain: 99 }, { ...p, pts: [0, 0, 1] }, { ...p, pts: [0, 'x', 1, 2, 2, 1] }, { ...p, x: NaN }])).toEqual([]);
    expect(cleanPaths([{ ...p, w0: 500, w1: -2 }])[0]).toMatchObject({ w0: 10, w1: 0.5 });
    expect(cleanPaths('nada')).toEqual([]);
  });

  it('a máscara do terreno segue a curva, e o caminho mais fino não some', () => {
    const doc = withPath(line('a', 3, 0.5, 0.5));
    const m = buildChunkMask(doc.grid, doc.terrain, 0, 0, undefined, doc.paths.all());
    expect(m.slots).toEqual([1, 3]);
    const at = (x: number, y: number) => {
      const i = Math.floor((x - m.maskRect.x) / 8), j = Math.floor((y - m.maskRect.y) / 8);
      return [m.data[(j * m.width + i) * 4], m.data[(j * m.width + i) * 4 + 1]];
    };
    // O centro do pixel fica a 1/8 de célula da linha.
    expect(at(480, 320)[1]).toBeGreaterThan(170);
    expect(at(480, 360)).toEqual([255, 0]);
  });

  it('no 3D o rio afunda e tem superfície; a estrada por cima passa no seco', () => {
    const road = pathFromStroke([{ x: 512, y: 100, p: 1 }, { x: 512, y: 600, p: 1 }], CELL, { id: 'e', terrain: 2, w0: 2, w1: 2 })!;
    const river = line('r', 3, 4, 4);
    const doc = withPath(river);
    expect(buildSceneData(doc).hasWater).toBe(true);
    const h = (d: MapDocument, col: number, row: number) => groundHeights(d, 40, 30)[row * 41 + col];
    expect(h(doc, 16, 10)).toBeCloseTo(-WATER_DEPTH);
    expect(h(doc, 16, 20)).toBe(0);
    // A chuva bate na superfície do rio, não no fundo.
    expect(effectsSurface(doc, groundHeights(doc, 40, 30), 40, 30)[10 * 41 + 16]).toBeCloseTo(-WATER_DEPTH * 0.3);
    const both = withPath(river, road);
    expect(h(both, 16, 10)).toBe(0);
    expect(h(both, 10, 10)).toBeCloseTo(-WATER_DEPTH);
  });
});
