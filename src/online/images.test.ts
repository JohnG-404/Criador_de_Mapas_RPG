import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapDocument } from '../core/doc/MapDocument';
import type { MapFile } from '../core/doc/serialize';
import { attachBackground } from '../core/import/uvtt';
import { ImageInbox, ImageSender, splitImages } from './images';
import { CHUNK_CHARS, forPlayers, type RoomMessage } from './protocol';

const DATA = `data:image/webp;base64,${'QUJD'.repeat(80_000)}`;

function mapWithImage(data = DATA) {
  const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 0, cellMeters: 1.5 });
  attachBackground(doc, data, 10, 10);
  return doc;
}

/** Mestre e jogador ligados por uma rede que pode perder mensagens. */
function table() {
  const net = { lose: (_m: RoomMessage) => false, sent: [] as RoomMessage[] };
  const maps: MapFile[] = [];
  const sender = new ImageSender((m) => { net.sent.push(m); if (!net.lose(m) && m.type === 'image') inbox.receive(m); });
  const inbox: ImageInbox = new ImageInbox((m) => { net.sent.push(m); if (!net.lose(m) && m.type === 'need') sender.request(m.ids); }, (m) => maps.push(m));
  const send = (doc: MapDocument) => {
    const { map, images } = splitImages(forPlayers(doc));
    sender.offer(images);
    inbox.map(JSON.parse(JSON.stringify(map)));
    return JSON.stringify(map).length;
  };
  return { net, maps, sender, inbox, send };
}

describe('imagens grandes na sala online', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('os jogadores recebem a imagem de fundo', () => {
    const doc = mapWithImage();
    expect(forPlayers(doc)).toMatchObject({ background: doc.background, assets: [{ data: DATA }] });
  });

  it('a imagem vai uma vez só, e as edições seguintes mandam só o mapa', () => {
    const t = table();
    const doc = mapWithImage();
    expect(t.send(doc)).toBeLessThan(2_000);
    expect(t.maps).toHaveLength(0);
    vi.advanceTimersByTime(3_000);
    expect(t.maps).toHaveLength(1);
    expect(t.maps[0].assets![0].data).toBe(DATA);
    const chunks = t.net.sent.filter((m) => m.type === 'image');
    expect(chunks).toHaveLength(Math.ceil(DATA.length / CHUNK_CHARS));

    doc.tokens.put('a', { id: 'a', name: 'Ana', x: 16, y: 16, size: 1, color: '#2e6fb5', pc: true });
    t.send(doc);
    expect(t.maps[1].tokens).toHaveLength(1);
    expect(t.maps[1].assets![0].data).toBe(DATA);
    vi.advanceTimersByTime(20_000);
    expect(t.net.sent.filter((m) => m.type === 'image')).toHaveLength(chunks.length);
  });

  it('pede de novo quando um pedaço se perde', () => {
    const t = table();
    let lost = false;
    t.net.lose = (m) => { const hit = !lost && m.type === 'image' && m.i === 1; lost ||= hit; return hit; };
    t.send(mapWithImage());
    vi.advanceTimersByTime(3_000);
    expect(t.maps).toHaveLength(0);
    vi.advanceTimersByTime(10_000);
    expect(t.maps).toHaveLength(1);
  });

  it('mostra só o mapa mais novo quando a imagem termina de chegar', () => {
    const t = table();
    const doc = mapWithImage();
    t.send(doc);
    doc.tokens.put('a', { id: 'a', name: 'Ana', x: 16, y: 16, size: 1, color: '#2e6fb5', pc: true });
    t.send(doc);
    vi.advanceTimersByTime(3_000);
    expect(t.maps).toHaveLength(1);
    expect(t.maps[0].tokens).toHaveLength(1);
  });

  it('o mestre só manda imagens do mapa que os jogadores veem', () => {
    const t = table();
    t.send(mapWithImage());
    vi.advanceTimersByTime(3_000);
    const before = t.net.sent.length;
    t.sender.request(['outra', 7, null]);
    t.sender.request('x');
    vi.advanceTimersByTime(3_000);
    expect(t.net.sent).toHaveLength(before);
  });

  it('mapa sem imagem grande passa direto', () => {
    const t = table();
    t.send(mapWithImage('data:image/png;base64,iVBORw0KGgo='));
    expect(t.maps[0].assets![0].data).toBe('data:image/png;base64,iVBORw0KGgo=');
    expect(t.net.sent).toHaveLength(0);
  });
});
