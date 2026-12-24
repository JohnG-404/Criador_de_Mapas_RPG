import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parsePrefs } from '../../audio/prefs';
import { Editor } from '../../editor/Editor';
import { forPlayers } from '../../online/protocol';
import { MapDocument } from './MapDocument';
import { docToJson, parseMap, serializeDoc } from './serialize';
import { cleanSound, NO_SOUND, SOUNDS } from './sound';

const newDoc = () => new MapDocument({ name: 'Teste', gridKind: 'square', cols: 6, rows: 6, fill: 0, cellMeters: 1.5 });

describe('som ambiente', () => {
  it('todo som da lista tem arquivo', () => {
    for (const s of SOUNDS) expect(existsSync(`assets/sons/${s.id}.mp3`), s.id).toBe(true);
  });

  it('salva e abre, e chega aos jogadores', () => {
    const doc = newDoc();
    doc.sound.set({ id: 'taverna', volume: 35 });
    expect(parseMap(docToJson(doc)).sound.get()).toEqual({ id: 'taverna', volume: 35 });
    expect(forPlayers(doc).sound).toEqual({ id: 'taverna', volume: 35 });
  });

  it('mapa em silêncio não ocupa o arquivo, e arquivo antigo abre em silêncio', () => {
    const file = serializeDoc(newDoc());
    expect('sound' in file).toBe(false);
    expect(parseMap(file).sound.get()).toEqual(NO_SOUND);
  });

  it('limpa valores inválidos', () => {
    expect(cleanSound({ id: '../segredo', volume: 50 })).toEqual({ id: null, volume: 50 });
    expect(cleanSound({ id: 'chuva', volume: 900 })).toEqual({ id: 'chuva', volume: 100 });
    expect(cleanSound({ id: 'chuva', volume: 'alto' })).toEqual({ id: 'chuva', volume: NO_SOUND.volume });
    expect(cleanSound(null)).toEqual(NO_SOUND);
  });

  it('desfaz a escolha, e um arrasto do volume é um passo só', () => {
    const ed = new Editor();
    ed.setSound({ id: 'mar' });
    const before = ed.doc.sound.get();
    for (const volume of [55, 40, 25]) ed.doc.sound.set({ ...before, volume });
    ed.commitSound(before);
    ed.undo();
    expect(ed.doc.sound.get()).toEqual(before);
    ed.undo();
    expect(ed.doc.sound.get().id).toBeNull();
    expect(ed.getState().canUndo).toBe(false);
  });

  it('só a janela dos jogadores no mesmo computador começa muda', () => {
    expect(parsePrefs(null, 'mestre').on).toBe(true);
    expect(parsePrefs(null, 'sala').on).toBe(true);
    expect(parsePrefs(null, 'janela').on).toBe(false);
    expect(parsePrefs('{"on":true,"volume":30}', 'janela')).toEqual({ on: true, volume: 30 });
    expect(parsePrefs('{estragado', 'sala')).toEqual({ on: true, volume: 100 });
  });
});
