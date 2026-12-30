import { describe, expect, it } from 'vitest';
import { MapDocument, FOG_HIDDEN } from '../core/doc/MapDocument';
import { parseMap } from '../core/doc/serialize';
import { ChunkAssembler, forPlayers, newRoomCode, toChunks, validRoomCode } from './protocol';

describe('sala online', () => {
  it('divide e junta o mapa em pedaços, fora de ordem e ignorando versões velhas', () => {
    const text = 'x'.repeat(1000) + 'fim';
    const v1 = toChunks(text, 1, 300);
    const v2 = toChunks('novo', 2, 300);
    expect(v1).toHaveLength(4);
    const asm = new ChunkAssembler();
    expect(asm.push(v1[3] as never)).toBeNull();
    expect(asm.push(v1[0] as never)).toBeNull();
    expect(asm.push(v1[0] as never)).toBeNull();
    expect(asm.push(v1[2] as never)).toBeNull();
    expect(asm.push(v1[1] as never)).toBe(text);
    expect(asm.push(v2[0] as never)).toBe('novo');
    expect(asm.push(v1[0] as never)).toBeNull();
  });

  it('códigos de sala são longos e aleatórios', () => {
    const a = newRoomCode(), b = newRoomCode();
    expect(a).not.toBe(b);
    expect(validRoomCode(a)).toBe(true);
    expect(validRoomCode('abc')).toBe(false);
    expect(validRoomCode('../x')).toBe(false);
  });

  it('jogadores não recebem notas nem inimigos escondidos pela névoa', () => {
    const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    doc.notes.put('n', { id: 'n', x: 16, y: 16, text: 'segredo' });
    doc.tokens.put('a', { id: 'a', name: 'Orc', x: 16, y: 16, size: 1, color: '#b8322c' });
    doc.tokens.put('b', { id: 'b', name: 'Goblin', x: 200, y: 200, size: 1, color: '#b8322c' });
    doc.tokens.put('c', { id: 'c', name: 'Ana', x: 16, y: 48, size: 1, color: '#2e6fb5', pc: true, vision: 6 });
    doc.fog.set(0, 0, FOG_HIDDEN);
    doc.fog.set(0, 1, FOG_HIDDEN);
    doc.fog.flush();
    const m = forPlayers(doc);
    expect(m.notes).toEqual([]);
    expect(m.tokens.map((t) => t.name).sort()).toEqual(['Ana', 'Goblin']);
  });

  it('jogadores só recebem os rótulos à vista, e nunca os vazios', () => {
    const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    const put = (id: string, x: number, text: string) => doc.labels.put(id, { id, x, y: 16, text, size: 1, rot: 0 });
    put('a', 16, 'Cripta secreta');
    put('b', 112, 'Salão');
    put('c', 112, '');
    // Em cima da divisa com a célula escondida.
    put('d', 32, 'Porta falsa');
    doc.fog.set(0, 0, FOG_HIDDEN);
    doc.fog.flush();
    const m = forPlayers(doc);
    expect(m.labels?.map((l) => l.text)).toEqual(['Salão']);
    expect(JSON.stringify(m)).not.toContain('secreta');
    // No mapa escuro, sem luz nenhuma, some também o que não está na névoa.
    doc.ambient.set('escuro');
    expect(forPlayers(doc).labels).toEqual([]);
  });

  it('jogadores não recebem a ficha dos inimigos, só as condições e se estão caídos', () => {
    const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    const sheet = { hp: 7, hpMax: 59, def: 15, move: 12, cr: '2', sys: 'dnd' as const, attrs: [19, 8, 16, 5, 7, 7], attacks: [{ name: 'Clava', roll: '1d20+6', dmg: '2d8+4' }], conds: ['Cego'], notes: 'traidor' };
    const at = (x: number) => ({ x, y: 16, size: 1, color: '#b8322c' });
    doc.tokens.put('ogro', { id: 'ogro', name: 'Ogro', ...at(16), sheet });
    doc.tokens.put('morto', { id: 'morto', name: 'Orc', ...at(48), sheet: { hp: -2, hpMax: 15, def: 13, move: 9 } });
    doc.tokens.put('ana', { id: 'ana', name: 'Ana', ...at(80), pc: true, vision: 6, sheet });
    const sent = Object.fromEntries(parseMap(structuredClone(forPlayers(doc))).tokens.all().map((t) => [t.id, t.sheet]));
    expect(sent.ogro).toEqual({ hp: 1, hpMax: 1, def: 0, move: 0, sys: 'dnd', conds: ['Cego'] });
    expect(sent.morto).toEqual({ hp: 0, hpMax: 1, def: 0, move: 0 });
    // O personagem vai com a ficha dele, menos as notas, que podem ter segredos do mestre.
    const { notes, ...open } = sheet;
    expect(sent.ana).toEqual(open);
    expect(JSON.stringify(forPlayers(doc))).not.toContain(notes);
    // O documento do mestre não muda.
    expect(doc.tokens.get('ogro')?.sheet).toEqual(sheet);
  });

  it('o efeito que o mestre criou só vai para o jogador depois de aplicado', () => {
    const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    const customConds = [{ name: 'Bênção', text: 'Protegida.' }, { name: 'Licantropia', text: 'Vira lobo.' }];
    doc.tokens.put('ana', { id: 'ana', name: 'Ana', x: 80, y: 16, size: 1, color: '#fff', pc: true, vision: 6, sheet: { hp: 7, hpMax: 9, def: 15, move: 9, conds: ['Bênção'], customConds } });
    expect(forPlayers(doc).tokens[0].sheet?.customConds).toEqual([customConds[0]]);
    expect(doc.tokens.get('ana')?.sheet?.customConds).toEqual(customConds);
  });

  it('jogadores não recebem a imagem própria de um inimigo escondido', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    doc.assets.put('img-orc', { id: 'img-orc', key: 'img-orc', name: 'Orc', w: 1, h: 1, data: png, token: true });
    doc.assets.put('img-ana', { id: 'img-ana', key: 'img-ana', name: 'Ana', w: 1, h: 1, data: png, token: true });
    doc.tokens.put('a', { id: 'a', name: 'Orc', x: 16, y: 16, size: 1, color: '#b8322c', art: 'img-orc' });
    doc.tokens.put('c', { id: 'c', name: 'Ana', x: 200, y: 200, size: 1, color: '#2e6fb5', pc: true, art: 'img-ana' });
    doc.fog.set(0, 0, FOG_HIDDEN);
    doc.fog.flush();
    const m = forPlayers(doc);
    expect(m.assets?.map((a) => a.key)).toEqual(['img-ana']);
  });
});
