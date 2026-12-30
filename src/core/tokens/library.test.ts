import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { Editor } from '../../editor/Editor';
import { campaignToJson, parseCampaign } from '../doc/serialize';
import {
  blankSheet, cleanCustomToken, fromMapToken, librarySheet, parseTokenFile, tokenToFile, type CustomToken,
} from './library';
import { TokenLibrary } from './store';

/** PNG 1×1. */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpq9wAAAABJRU5ErkJggg==';

const token = (patch: Partial<CustomToken> = {}): CustomToken => ({
  id: 'tk-abc', name: 'Lyra', kind: 'pc', system: 'dnd', size: 1, color: '#2e6fb5', art: PNG,
  sheet: { ...blankSheet('dnd'), hp: 22, hpMax: 22, def: 15, attacks: [{ name: 'Arco', roll: '1d20+5', dmg: '1d8+3' }] },
  updatedAt: 1, ...patch,
});

describe('validação', () => {
  it('mantém um token bom e põe a visão padrão no personagem', () => {
    expect(cleanCustomToken(token())).toEqual({ ...token(), vision: 12, sheet: { ...token().sheet, sys: 'dnd' } });
  });

  it('recusa sem nome ou sem ficha', () => {
    expect(cleanCustomToken(token({ name: '  ' }))).toBeNull();
    expect(cleanCustomToken({ ...token(), sheet: { hp: 'x' } })).toBeNull();
  });

  it('tira imagem que não é imagem, endereço externo e campos fora do limite', () => {
    for (const art of ['https://exemplo.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,aaaa']) {
      expect(cleanCustomToken(token({ art }))!.art).toBeUndefined();
    }
    const t = cleanCustomToken({ ...token(), size: 99, color: 'url(x)', template: 'nao-existe', name: 'a'.repeat(60), id: '../x' })!;
    expect(t).toMatchObject({ size: 1, color: '#b8322c' });
    expect(t.template).toBeUndefined();
    expect(t.name).toHaveLength(24);
    expect(t.id).toMatch(/^tk-/);
  });
});

describe('arquivo .rpgtoken', () => {
  it('ida e volta, entrando como token novo', () => {
    const read = parseTokenFile(tokenToFile(token()), 5);
    expect(read.id).not.toBe('tk-abc');
    expect(read).toMatchObject({ name: 'Lyra', art: PNG, updatedAt: 5, sheet: { hpMax: 22, attacks: token().sheet.attacks } });
  });

  it('explica quando o arquivo não serve', () => {
    expect(() => parseTokenFile('oi')).toThrow('não é um token');
    expect(() => parseTokenFile('{"format":"atlas-board-map"}')).toThrow('não é um token');
    expect(() => parseTokenFile('{"format":"atlas-board-token","version":2,"token":{}}')).toThrow('versão mais nova');
  });
});

describe('no mapa', () => {
  const opts = { name: 'M', gridKind: 'square', cols: 10, rows: 8, fill: 1, cellMeters: 1.5 } as const;

  it('põe o token com imagem e ficha, guarda a imagem uma vez só e sobrevive a salvar e abrir', () => {
    const ed = new Editor({ ...opts });
    ed.setCustomToken(token({ darkvision: 6 }));
    for (const x of [50, 250]) { ed.pointerDown({ x, y: 50 }); ed.pointerUp(); }
    const [a, b] = ed.doc.tokens.all();
    expect([a.name, b.name]).toEqual(['Lyra', 'Lyra 2']);
    expect(a).toMatchObject({ pc: true, vision: 12, darkvision: 6, sheet: { hp: 22, def: 15 } });
    expect(a.art).toBe(b.art);
    expect(ed.doc.assets.all()).toHaveLength(1);
    const back = parseCampaign(campaignToJson(ed.campaign())).maps[0];
    expect(back.tokens.get(a.id)).toEqual(a);
    expect(back.assets.get(a.art!)!.data).toBe(PNG);
  });

  it('escolher um modelo pronto larga o token próprio', () => {
    const ed = new Editor({ ...opts });
    ed.setCustomToken(token());
    ed.setTokenTemplate('goblin');
    expect(ed.getState().customToken).toBeNull();
  });

  it('guarda um token ferido como descansado, sem número no nome e sem condições', () => {
    const saved = fromMapToken(
      { id: 't', x: 0, y: 0, name: 'Goblin 3', size: 1, color: '#b8322c', template: 'goblin', sheet: { hp: 1, hpMax: 7, def: 15, move: 9, conds: ['Caído'] } },
      undefined, 'tk-g', 9,
    );
    expect(saved).toMatchObject({ name: 'Goblin', kind: 'enemy', system: 'dnd', template: 'goblin', sheet: { hp: 7, hpMax: 7 } });
    expect(saved.sheet.conds).toBeUndefined();
  });

  it('tira os efeitos ativos, mas guarda as regras criadas pelo mestre', () => {
    const rule = { name: 'Maldição', text: '', def: -2 };
    const saved = librarySheet({ hp: 7, hpMax: 7, def: 15, move: 9, conds: ['Maldição'], condInfo: { 'Maldição': { rounds: 3 } }, customConds: [rule] });
    expect(saved.conds).toBeUndefined();
    expect(saved.condInfo).toBeUndefined();
    expect(saved.customConds).toEqual([rule]);
  });
});

describe('banco do navegador', () => {
  it('guarda, atualiza, apaga e lê de novo em ordem de nome', async () => {
    const idb = new IDBFactory();
    const lib = new TokenLibrary(idb);
    await lib.put(token({ id: 'tk-z', name: 'Zed' }));
    await lib.put(token());
    await lib.put(token({ name: 'Ana' }));
    const again = new TokenLibrary(idb);
    await again.load();
    expect(again.tokens.map((t) => t.name)).toEqual(['Ana', 'Zed']);
    await again.remove('tk-abc');
    expect(again.tokens.map((t) => t.id)).toEqual(['tk-z']);
  });

  it('sem IndexedDB, avisa em vez de quebrar', async () => {
    const lib = new TokenLibrary(undefined);
    await lib.load();
    expect(lib.error).toContain('não deixou');
    await expect(lib.put(token())).rejects.toThrow();
  });
});
