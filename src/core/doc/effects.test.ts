import { describe, expect, it } from 'vitest';
import { Editor } from '../../editor/Editor';
import { forPlayers } from '../../online/protocol';
import { CLEAR_WEATHER, cleanGlow, cleanWeather, mapGlows, MAGIC_CIRCLE } from './effects';
import { FOG_HIDDEN, MapDocument } from './MapDocument';
import { docToJson, parseMap, serializeDoc } from './serialize';

const opts = { name: 't', gridKind: 'square' as const, cols: 20, rows: 12, fill: 1, cellMeters: 1.5 };
const at = (c: number, r: number) => ({ x: (c + 0.5) * 32, y: (r + 0.5) * 32 });
const token = (id: string, c: number, r: number, extra = {}) => ({ id, name: id, ...at(c, r), size: 1, color: '#b8322c', glow: { radius: 3, color: '#b06bff' }, ...extra });

describe('brilho para os jogadores', () => {
  it('não denuncia quem está na névoa de guerra', () => {
    const doc = new MapDocument(opts);
    doc.tokens.put('visto', token('visto', 2, 2));
    doc.tokens.put('oculto', token('oculto', 5, 2));
    doc.objects.put('c', { id: 'c', asset: MAGIC_CIRCLE, ...at(6, 2), rot: 0, scale: 1 });
    doc.fog.set(5, 2, FOG_HIDDEN);
    doc.fog.set(6, 2, FOG_HIDDEN);
    expect(mapGlows(doc).map((g) => g.id)).toEqual(['c', 'visto', 'oculto']);
    expect(mapGlows(doc, true).map((g) => g.id)).toEqual(['visto']);
  });

  it('não denuncia quem está no escuro; o personagem de jogador continua brilhando', () => {
    const doc = new MapDocument(opts);
    doc.ambient.set('escuro');
    doc.tokens.put('inimigo', token('inimigo', 15, 8));
    doc.tokens.put('pc', token('pc', 2, 2, { pc: true, vision: 12 }));
    expect(mapGlows(doc, true).map((g) => g.id)).toEqual(['pc']);
    expect(mapGlows(doc)).toHaveLength(2);
  });
});

describe('arquivo e sala online', () => {
  it('mapa sem efeitos não ganha campos novos', () => {
    const doc = new MapDocument(opts);
    expect(serializeDoc(doc)).not.toHaveProperty('weather');
    expect(parseMap(docToJson(doc)).weather.get()).toEqual(CLEAR_WEATHER);
  });

  it('clima e brilho vão no arquivo e chegam aos jogadores', () => {
    const doc = new MapDocument(opts);
    doc.weather.set({ rain: 2, mist: 1, indoors: true, stillWater: true });
    doc.tokens.put('a', token('a', 2, 2));
    doc.objects.put('v', { id: 'v', asset: 'vaso', ...at(3, 3), rot: 0, scale: 1, glow: { radius: 2, color: '#4dff9a', off: true } });
    for (const back of [parseMap(docToJson(doc)), parseMap(forPlayers(doc))]) {
      expect(back.weather.get()).toEqual({ rain: 2, mist: 1, indoors: true, stillWater: true });
      expect(back.tokens.get('a')?.glow).toEqual({ radius: 3, color: '#b06bff' });
      expect(back.objects.get('v')?.glow?.off).toBe(true);
    }
  });

  it('valores inválidos são descartados', () => {
    expect(cleanWeather({ rain: 9, mist: '1', indoors: 1 })).toEqual(CLEAR_WEATHER);
    expect(cleanWeather(null)).toEqual(CLEAR_WEATHER);
    expect(cleanGlow({ radius: 'x', color: '#ffffff' })).toBeUndefined();
    expect(cleanGlow({ radius: 2, color: 'red' })).toBeUndefined();
    expect(cleanGlow({ radius: 500, color: '#ffffff' })?.radius).toBe(10);
  });
});

describe('ferramenta Efeitos', () => {
  const click = (e: Editor, c: number, r: number) => { e.pointerDown(at(c, r)); e.pointerUp(); };

  it('no vazio põe um círculo; clicar nele apaga e acende; desfazer volta', () => {
    const e = new Editor(opts);
    e.setTool('effects');
    click(e, 5, 5);
    expect(e.doc.objects.all()).toMatchObject([{ asset: MAGIC_CIRCLE }]);
    expect(mapGlows(e.doc)).toHaveLength(1);
    click(e, 5, 5);
    expect(mapGlows(e.doc)).toHaveLength(0);
    e.undo();
    expect(mapGlows(e.doc)).toHaveLength(1);
    e.updateGlow({ color: '#4dff9a', radius: 4 });
    expect(e.selectedGlow()).toEqual({ radius: 4, color: '#4dff9a' });
  });

  it('o clima entra no desfazer e avisa quem transmite aos jogadores', () => {
    const e = new Editor(opts);
    let sent = 0;
    e.onDocChange(() => { sent++; });
    e.setWeather({ rain: 2 });
    e.setWeather({ rain: 2 });
    expect(sent).toBe(1);
    expect(e.doc.weather.get().rain).toBe(2);
    e.undo();
    expect(e.doc.weather.get()).toEqual(CLEAR_WEATHER);
  });
});
