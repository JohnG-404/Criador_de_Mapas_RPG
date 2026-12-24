import { describe, expect, it } from 'vitest';
import { MapDocument } from '../core/doc/MapDocument';
import { Editor } from './Editor';

const map = (name: string) => new MapDocument({ name, gridKind: 'square', cols: 20, rows: 10, fill: 0, cellMeters: 1.5 });

describe('mapa importado', () => {
  it('toma o lugar do mapa em branco com que o app abre', () => {
    const ed = new Editor();
    expect(ed.importMap(map('Taverna'))).toBe('replaced');
    expect(ed.maps.map((m) => m.options.name)).toEqual(['Taverna']);
    expect(ed.playerDoc).toBe(ed.doc);
  });

  it('entra na campanha sem apagar o que já existe nem mudar os jogadores de lugar', () => {
    const ed = new Editor();
    const old = ed.doc;
    old.tokens.put('a', { id: 'a', name: 'Ana', x: 16, y: 16, size: 1, color: '#2e6fb5', pc: true });
    expect(ed.importMap(map('Taverna'))).toBe('added');
    expect(ed.maps.map((m) => m.options.name)).toEqual(['Mapa sem título', 'Taverna']);
    expect(ed.doc.options.name).toBe('Taverna');
    expect(ed.playerDoc).toBe(old);
  });

  it('um mapa só com a imagem de fundo não conta como em branco', () => {
    const ed = new Editor();
    const a = map('A');
    a.background = 'img-a';
    ed.importMap(a);
    expect(ed.importMap(map('B'))).toBe('added');
  });
});
