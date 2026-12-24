import { describe, expect, it } from 'vitest';
import { MapDocument } from '../core/doc/MapDocument';
import { rectangleSegments } from '../core/doc/walls';
import { ELEV_ZERO, LEVEL_HEIGHT } from '../core/doc/elevation';
import { rainArea } from './effects3d';
import { buildSceneData, effectsSurface, groundHeights, WALL_HEIGHTS, WALL_THICKNESS, WATER_DEPTH, weatherCover } from './sceneData';

const opts = { name: 't', gridKind: 'square' as const, cols: 10, rows: 8, fill: 1, cellMeters: 1.5 };

describe('cena 3D', () => {
  it('parede vira caixa com cantos fechados e altura escolhida', () => {
    const doc = new MapDocument(opts);
    doc.walls.put('w', { id: 'w', a: { x: 32, y: 64 }, b: { x: 160, y: 64 }, kind: 'wall' });
    const s = buildSceneData(doc, 'alta');
    expect(s.boxes).toHaveLength(1);
    const b = s.boxes[0];
    expect(b).toMatchObject({ x: 3, z: 2, kind: 'wall', style: 'pedra' });
    expect(b.height).toBeCloseTo(WALL_HEIGHTS.alta + 0.04);
    expect(b.y0).toBeCloseTo(-0.04);
    expect(b.len).toBeCloseTo(4 + WALL_THICKNESS);
    expect(b.rotY).toBeCloseTo(0);
  });

  it('parede já desenhada na imagem do mapa sobe em pedra no 3D, e o ponto de luz não vira objeto', () => {
    const doc = new MapDocument(opts);
    doc.walls.put('w', { id: 'w', a: { x: 32, y: 64 }, b: { x: 160, y: 64 }, kind: 'wall', style: 'imagem' });
    doc.objects.put('l', { id: 'l', asset: 'luz', x: 48, y: 48, rot: 0, scale: 1 });
    const s = buildSceneData(doc);
    expect(s.boxes[0].style).toBe('pedra');
    expect(s.props).toEqual([]);
  });

  it('porta fechada fica no vão e aberta gira na dobradiça', () => {
    const doc = new MapDocument(opts);
    doc.walls.put('d', { id: 'd', a: { x: 64, y: 64 }, b: { x: 64, y: 96 }, kind: 'door' });
    const leaf = () => buildSceneData(doc).boxes.find((b) => b.kind === 'door')!;
    const closed = leaf();
    expect(closed.x).toBeCloseTo(2);
    expect(closed.z).toBeCloseTo(2.5);
    expect(buildSceneData(doc).boxes.filter((b) => b.kind === 'jamb')).toHaveLength(2);
    doc.walls.put('d', { id: 'd', a: { x: 64, y: 64 }, b: { x: 64, y: 96 }, kind: 'door', open: true });
    const open = leaf();
    // A porta vertical (para baixo) abre para o lado -x (perpendicular +n = (-uy, ux)).
    expect(open.x).toBeLessThan(2 - 0.3);
    expect(Math.abs(open.rotY - closed.rotY)).toBeGreaterThan(1.2);
  });

  it('objetos ganham volume; tapete e imagens próprias ficam no chão; árvore tem tronco', () => {
    const doc = new MapDocument(opts);
    doc.objects.put('a', { id: 'a', asset: 'barril', x: 48, y: 48, rot: 90, scale: 2 });
    doc.objects.put('b', { id: 'b', asset: 'tapete', x: 100, y: 100, rot: 0, scale: 1 });
    doc.objects.put('c', { id: 'c', asset: 'arvore', x: 200, y: 100, rot: 0, scale: 1 });
    doc.assets.put('img-x', { id: 'img-x', key: 'img-x', name: 'x', w: 1, h: 1, data: 'data:image/png;base64,AA==' });
    doc.assets.emit();
    doc.objects.put('d', { id: 'd', asset: 'img-x', x: 100, y: 200, rot: 0, scale: 1 });
    const p = Object.fromEntries(buildSceneData(doc).props.map((x) => [x.id, x]));
    expect(p.a).toMatchObject({ x: 1.5, z: 1.5, w: 1.8, d: 1.8, height: 1.3 });
    expect(p.a.rotY).toBeCloseTo(-Math.PI / 2);
    expect(p.b.height).toBe(0);
    expect(p.d.height).toBe(0);
    expect(p.c.trunk).toBeDefined();
    expect(p.c.base).toBeGreaterThan(1);
  });

  it('tokens viram miniaturas', () => {
    const doc = new MapDocument(opts);
    doc.tokens.put('t', { id: 't', name: 'Ana', x: 80, y: 48, size: 2, color: '#b8322c' });
    expect(buildSceneData(doc).minis).toEqual([{ id: 't', name: 'Ana', color: '#b8322c', x: 2.5, z: 1.5, size: 2, ground: 0 }]);
  });

  it('miniatura usa a imagem própria antes da arte do modelo', () => {
    const doc = new MapDocument(opts);
    doc.tokens.put('g', { id: 'g', name: 'Goblin', x: 16, y: 16, size: 1, color: '#b8322c', template: 'goblin' });
    expect(buildSceneData(doc).minis[0]).toMatchObject({ art: 'goblin', body: 'goblin' });
    doc.assets.put('img-r', { id: 'img-r', key: 'img-r', name: 'R', w: 1, h: 1, data: 'data:image/png;base64,iVBORw0KGgo=', token: true });
    doc.assets.emit();
    doc.tokens.put('g', { ...doc.tokens.get('g')!, art: 'img-r' });
    expect(buildSceneData(doc).minis[0].art).toBe('img-r');
    // A imagem escolhida pela pessoa aparece no peão, não some atrás do corpo do modelo.
    expect(buildSceneData(doc).minis[0].body).toBeUndefined();
  });

  it('água afunda o chão e o resto fica plano', () => {
    const doc = new MapDocument(opts);
    for (let r = 2; r < 6; r++) for (let c = 2; c < 6; c++) doc.terrain.set(c, r, 3);
    doc.terrain.flush();
    expect(buildSceneData(doc).hasWater).toBe(true);
    const h = groundHeights(doc, 10, 8);
    expect(h[4 * 11 + 4]).toBeCloseTo(-WATER_DEPTH);
    expect(h[0]).toBe(0);
    expect(h[7 * 11 + 9]).toBe(0);
  });

  it('funciona em grid hexagonal', () => {
    const doc = new MapDocument({ ...opts, gridKind: 'hex' });
    const s = buildSceneData(doc);
    expect(s.width).toBeGreaterThan(9);
    expect(groundHeights(doc, 8, 8).every((v) => v === 0)).toBe(true);
  });

  it('relevo: chão, paredes, objetos e miniaturas acompanham a altura', () => {
    const doc = new MapDocument(opts);
    for (let r = 0; r < 8; r++) for (let c = 5; c < 10; c++) doc.elevation.set(c, r, ELEV_ZERO + 8);
    doc.elevation.flush();
    doc.walls.put('w', { id: 'w', a: { x: 7 * 32, y: 32 }, b: { x: 9 * 32, y: 32 }, kind: 'wall' });
    doc.walls.put('s', { id: 's', a: { x: 4 * 32, y: 128 }, b: { x: 6 * 32, y: 128 }, kind: 'wall' });
    doc.objects.put('o', { id: 'o', asset: 'barril', x: 8 * 32 + 16, y: 4 * 32 + 16, rot: 0, scale: 1 });
    doc.tokens.put('t', { id: 't', name: 'A', x: 16, y: 16, size: 1, color: '#fff' });
    const s = buildSceneData(doc);
    const top = 8 * LEVEL_HEIGHT;
    const w = s.boxes.find((b) => b.y0 > 1)!;
    expect(w.y0).toBeCloseTo(top - 0.04);
    // Parede na encosta começa embaixo e é mais alta para alcançar o topo.
    const slope = s.boxes.find((b) => b !== w)!;
    expect(slope.y0).toBeLessThan(0.1);
    expect(slope.y0 + slope.height).toBeGreaterThan(top);
    expect(s.props[0].ground).toBeCloseTo(top);
    expect(s.minis[0].ground).toBe(0);
    const h = groundHeights(doc, 10, 8);
    expect(h[4 * 11 + 8]).toBeCloseTo(top);
    expect(h[4 * 11 + 1]).toBe(0);
    expect(h[4 * 11 + 5]).toBeGreaterThan(0);
    expect(h[4 * 11 + 5]).toBeLessThan(top);
  });
});

describe('efeitos no 3D', () => {
  it('a chuva não entra nas salas fechadas, nos dois tipos de grid', () => {
    for (const gridKind of ['square', 'hex'] as const) {
      const doc = new MapDocument({ ...opts, gridKind });
      expect(weatherCover(doc)).toBeNull();
      rectangleSegments({ x: 67, y: 67 }, { x: 195, y: 195 }).forEach(([a, b], i) => doc.walls.put(`w${i}`, { id: `w${i}`, a, b, kind: i ? 'wall' : 'door', open: true }));
      const m = weatherCover(doc)!;
      const world = doc.grid.worldBounds();
      const at = (x: number, y: number) => m.data[Math.floor(((y - world.y) / world.height) * m.height) * m.width + Math.floor(((x - world.x) / world.width) * m.width)];
      expect(at(128, 128)).toBe(0);
      expect(at(240, 128)).toBe(255);
      expect(at(128, 226)).toBe(255);
    }
  });

  it('os efeitos pousam na superfície da água e acompanham o relevo', () => {
    const doc = new MapDocument(opts);
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) doc.terrain.set(c, r, 3);
    for (let c = 6; c < 10; c++) for (let r = 0; r < 8; r++) doc.elevation.set(c, r, ELEV_ZERO + 2);
    const h = groundHeights(doc, 20, 16);
    const top = effectsSurface(doc, h, 20, 16);
    const i = (x: number, z: number) => z * 2 * 21 + x * 2;
    expect(h[i(1, 1)]).toBeCloseTo(-WATER_DEPTH);
    expect(top[i(1, 1)]).toBeCloseTo(-WATER_DEPTH * 0.3);
    expect(top[i(8, 4)]).toBeCloseTo(2 * LEVEL_HEIGHT);
    expect(top[i(4, 6)]).toBe(0);
  });

  it('a chuva cobre o mapa inteiro de longe e só o trecho visível de perto', () => {
    expect(rainArea(60, { x: 20, z: 10 }, 40, 26)).toMatchObject({ w: 40, d: 26, x: 20, z: 13 });
    const near = rainArea(6, { x: 2, z: 13 }, 40, 26);
    expect(near).toMatchObject({ size: 16, w: 16, d: 16, x: 8, z: 13, share: 1 });
  });
});
