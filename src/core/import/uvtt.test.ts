import { describe, expect, it } from 'vitest';
import { FOG_HIDDEN, MapDocument } from '../doc/MapDocument';
import { objectLight } from '../doc/lighting';
import { parseMap, serializeDoc } from '../doc/serialize';
import { buildUvtt } from '../export/uvtt';
import { attachBackground, parseUvtt } from './uvtt';

/** Começo de um PNG com o tamanho dado (só o cabeçalho, que é o que o leitor confere). */
function png(width: number, height: number) {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const v = new DataView(b.buffer);
  v.setUint32(16, width);
  v.setUint32(20, height);
  return btoa(String.fromCharCode(...b));
}

const p = (x: number, y: number) => ({ x, y });

function file(over: Record<string, unknown> = {}) {
  return {
    format: 0.3,
    resolution: { map_origin: p(0, 0), map_size: p(20, 10), pixels_per_grid: 100 },
    line_of_sight: [[p(1, 1), p(5, 1), p(5, 4)]],
    objects_line_of_sight: [],
    portals: [],
    environment: { baked_lighting: false, ambient_light: 'ffffffff' },
    lights: [],
    image: png(2000, 1000),
    ...over,
  };
}
const read = (over?: Record<string, unknown>, name = 'Taverna do Porco.dd2vtt') => parseUvtt(JSON.stringify(file(over)), name);
const segs = (doc: MapDocument, kind = 'wall') => doc.walls.all().filter((w) => w.kind === kind).map((w) => [w.a.x / 32, w.a.y / 32, w.b.x / 32, w.b.y / 32]);

describe('importar Universal VTT', () => {
  it('usa o tamanho em células e o nome do arquivo', () => {
    const { doc, image } = read();
    expect(doc.options).toMatchObject({ name: 'Taverna do Porco', gridKind: 'square', cols: 20, rows: 10, fill: 0 });
    expect(image).toMatchObject({ mime: 'image/png', width: 2000, height: 1000 });
  });

  it('transforma cada linha de visão em paredes que não aparecem por cima da imagem', () => {
    const { doc } = read();
    expect(segs(doc)).toEqual([[1, 1, 5, 1], [5, 1, 5, 4]]);
    expect(doc.walls.all().every((w) => w.style === 'imagem')).toBe(true);
  });

  it('objetos que bloqueiam a visão também viram paredes', () => {
    expect(segs(read({ line_of_sight: [], objects_line_of_sight: [[p(2, 2), p(3, 2), p(3, 3)]] }).doc)).toHaveLength(2);
  });

  it('desconta a origem quando só um pedaço do mapa foi exportado', () => {
    const { doc } = read({
      resolution: { map_origin: p(10, 5), map_size: p(20, 10), pixels_per_grid: 100 },
      line_of_sight: [[p(12, 6), p(14, 6)]],
      lights: [{ position: p(12, 7), range: 5, intensity: 1, color: 'ffffffff' }],
    });
    expect(segs(doc)).toEqual([[2, 1, 4, 1]]);
    expect(doc.objects.all()[0]).toMatchObject({ x: 64, y: 64 });
  });

  it('corta na borda as paredes que saem do mapa e ignora as de fora', () => {
    expect(segs(read({ line_of_sight: [[p(-5, 2), p(4, 2)], [p(30, 1), p(40, 1)]] }).doc)).toEqual([[0, 2, 4, 2]]);
  });

  it('simplifica curvas cheias de pontos sem sair do lugar', () => {
    const line = Array.from({ length: 200 }, (_, i) => p(1 + i * 0.05, 3));
    expect(segs(read({ line_of_sight: [line] }).doc)).toEqual([[1, 3, 10.95, 3]]);
    const circle = Array.from({ length: 361 }, (_, i) => p(10 + 4 * Math.cos(i * Math.PI / 180), 5 + 4 * Math.sin(i * Math.PI / 180)));
    const round = segs(read({ line_of_sight: [circle] }).doc);
    expect(round.length).toBeGreaterThan(8);
    expect(round.length).toBeLessThan(60);
    for (const [x, y] of round) expect(Math.hypot(x - 10, y - 5)).toBeCloseTo(4, 1);
  });

  it('portas abertas e fechadas, abrindo a parede que passar por baixo', () => {
    const { doc, counts } = read({
      line_of_sight: [[p(0, 2), p(10, 2)]],
      portals: [
        { position: p(3.5, 2), bounds: [p(3, 2), p(4, 2)], rotation: 0, closed: true, freestanding: false },
        { position: p(7.5, 2), bounds: [p(7, 2), p(8, 2)], rotation: 0, closed: false, freestanding: false },
      ],
    });
    const doors = doc.walls.all().filter((w) => w.kind === 'door');
    expect(doors.map((d) => !!d.open)).toEqual([false, true]);
    expect(segs(doc, 'door')).toEqual([[3, 2, 4, 2], [7, 2, 8, 2]]);
    expect(segs(doc)).toEqual([[0, 2, 3, 2], [4, 2, 7, 2], [8, 2, 10, 2]]);
    expect(counts).toEqual({ walls: 3, doors: 2, lights: 0 });
  });

  it('luzes viram pontos de luz com a cor (aarrggbb ou rrggbb) e o alcance', () => {
    const { doc } = read({ lights: [
      { position: p(2, 2), range: 4.4, intensity: 1, color: 'ffeccd8b', shadows: true },
      { position: p(3, 3), range: 500, intensity: 1, color: '#00FF00' },
      { position: p(4, 4), range: 3, intensity: 1, color: 'xyz' },
      { position: p(5, 5), range: 3, intensity: 0, color: 'ffffffff' },
      { position: p(90, 5), range: 3, intensity: 1, color: 'ffffffff' },
    ] });
    expect(doc.objects.all().map((o) => [o.asset, objectLight(o)])).toEqual([
      ['luz', { radius: 4, color: '#eccd8b' }],
      ['luz', { radius: 30, color: '#00ff00' }],
      ['luz', { radius: 3, color: '#ffffff' }],
    ]);
  });

  it('a luz do mapa vem da cor ambiente, menos quando a imagem já tem a iluminação pintada', () => {
    const env = (ambient_light: unknown, baked_lighting = false) => read({ environment: { ambient_light, baked_lighting } }).doc.ambient.get();
    expect(env('ffffffff')).toBe('claro');
    expect(env('ff8085a0')).toBe('penumbra');
    expect(env('ff10121c')).toBe('escuro');
    expect(env('ff10121c', true)).toBe('claro');
    expect(env('')).toBe('claro');
    expect(env(null)).toBe('claro');
  });

  it('ignora valores estragados sem perder o resto', () => {
    const { doc } = read({
      line_of_sight: [null, 'x', [p(1, 1)], [p(1, 1), { x: 'a', y: 2 }, p(3, 1)], [p(1, 5), p(2, 5)], [{ x: 1e400, y: 1 }, p(1, 1)]],
      objects_line_of_sight: 7,
      portals: [null, { bounds: [p(1, 1)] }, { bounds: 'x' }, { bounds: [p(1, 1), p(1, 1)] }],
      lights: [null, { position: null, range: 3 }, { position: p(1, 1), range: 'x' }],
      environment: null,
    });
    expect(segs(doc)).toEqual([[1, 1, 3, 1], [1, 5, 2, 5]]);
    expect(segs(doc, 'door')).toEqual([]);
    expect(doc.objects.size).toBe(0);
  });

  it('recusa com uma mensagem clara o que não dá para importar', () => {
    expect(() => parseUvtt('{', 'x')).toThrow('Universal VTT');
    expect(() => parseUvtt('null', 'x')).toThrow('Universal VTT');
    expect(() => parseUvtt('{"format":"atlas-board-map"}', 'x')).toThrow('Universal VTT');
    expect(() => read({ resolution: { map_size: p(5000, 10) } })).toThrow('tamanho');
    expect(() => read({ resolution: { map_size: p(0, 10) } })).toThrow('tamanho');
    expect(() => read({ image: '' })).toThrow('imagem');
    expect(() => read({ image: btoa('<svg onload=alert(1)>') })).toThrow('imagem');
    expect(() => read({ image: '***' })).toThrow('imagem');
    expect(() => read({ image: png(60000, 60000) })).toThrow('grande demais');
  });

  it('aceita a imagem com o prefixo data:', () => {
    expect(read({ image: `data:image/png;base64,${png(10, 10)}` }).image.width).toBe(10);
  });

  it('lê o arquivo que o próprio app exporta', () => {
    const doc = new MapDocument({ name: 'x', gridKind: 'square', cols: 20, rows: 10, fill: 1, cellMeters: 1.5 });
    doc.walls.put('w', { id: 'w', a: p(0, 64), b: p(128, 64), kind: 'wall' });
    doc.walls.put('d', { id: 'd', a: p(128, 64), b: p(160, 64), kind: 'door', open: true });
    doc.objects.put('t', { id: 't', asset: 'tocha', x: 48, y: 48, rot: 0, scale: 1 });
    doc.ambient.set('escuro');
    const back = parseUvtt(JSON.stringify(buildUvtt(doc, png(2000, 1000), 100)), 'x.uvtt').doc;
    expect(segs(back)).toEqual([[0, 2, 4, 2]]);
    expect(back.walls.all().find((w) => w.kind === 'door')).toMatchObject({ a: p(128, 64), b: p(160, 64), open: true });
    expect(objectLight(back.objects.all()[0])).toEqual({ radius: 6, color: '#ffb46b' });
    expect(back.ambient.get()).toBe('escuro');
  });
});

describe('imagem de fundo do mapa', () => {
  const data = `data:image/webp;base64,${'A'.repeat(3_000_000)}`;
  it('vai no arquivo salvo e volta com o tamanho do mapa', () => {
    const { doc } = read({ resolution: { map_size: p(60, 45.5), pixels_per_grid: 100 } });
    attachBackground(doc, data, 60, 45.5);
    expect(doc.options.rows).toBe(46);
    const back = parseMap(JSON.stringify(serializeDoc(doc)));
    expect(back.background).toBe(doc.background);
    expect(back.assets.get(back.background!)).toMatchObject({ data, w: 60, h: 45.5 });
    expect(back.walls.all()[0].style).toBe('imagem');
    expect(back.objects.size).toBe(doc.objects.size);
  });

  it('um fundo que não existe no arquivo é ignorado', () => {
    const f = serializeDoc(new MapDocument({ name: 'x', gridKind: 'square', cols: 5, rows: 5, fill: 1, cellMeters: 1.5 }));
    expect(f).not.toHaveProperty('background');
    expect(parseMap({ ...f, background: 'img-nada' }).background).toBeNull();
  });

  it('começa com a névoa toda aberta', () => {
    expect(read().doc.fog.toArray()).not.toContain(FOG_HIDDEN);
  });
});
