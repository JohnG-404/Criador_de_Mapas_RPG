import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapDocument } from '../core/doc/MapDocument';
import type { MapFile } from '../core/doc/serialize';
import { MapInbox, MapOutbox } from './mapSync';
import { CHUNK_CHARS, forPlayers, type RoomMessage } from './protocol';

type Piece = Extract<RoomMessage, { type: 'chunk' | 'patch' }>;

function table() {
  const doc = new MapDocument({ name: 't', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
  const sent: Piece[] = [], maps: MapFile[] = [];
  const ask = vi.fn();
  const outbox = new MapOutbox((m) => sent.push(m as Piece));
  const inbox = new MapInbox((m) => maps.push(m), ask);
  /** Faz uma edição e devolve o que o mestre mandaria. */
  const edit = (x: number, whole = false) => {
    doc.tokens.put('a', { id: 'a', name: 'Ana', x, y: 16, size: 1, color: '#2e6fb5', pc: true });
    outbox.push(forPlayers(doc), whole);
    return sent.splice(0);
  };
  return { doc, outbox, inbox, maps, ask, edit, sent };
}
const xs = (maps: MapFile[]) => maps.map((m) => m.tokens[0].x);

describe('versões do mapa na sala', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('mudanças fora de ordem esperam a que falta, sem pedir nada', () => {
    const t = table();
    t.edit(1, true).forEach((m) => t.inbox.receive(m));
    const [b, c, d] = [t.edit(2), t.edit(3), t.edit(4)].flat();
    t.inbox.receive(d);
    t.inbox.receive(c);
    expect(xs(t.maps)).toEqual([1]);
    t.inbox.receive(b);
    t.inbox.receive(b);
    expect(xs(t.maps)).toEqual([1, 4]);
    vi.advanceTimersByTime(60_000);
    expect(t.ask).not.toHaveBeenCalled();
    expect(t.inbox.version).toBe(t.outbox.version);
  });

  it('uma mudança grande vai em pedaços', () => {
    const t = table();
    t.edit(1, true).forEach((m) => t.inbox.receive(m));
    // O mapa já é grande, senão compensaria mandar inteiro.
    const labels = (n: number, from = 0) => { for (let i = from; i < from + n; i++) t.doc.labels.put(`l${i}`, { id: `l${i}`, x: 16, y: 16, text: 'Salão do trono', size: 1, rot: 0 }); };
    labels(3000);
    t.edit(2).forEach((m) => t.inbox.receive(m));
    labels(2500, 3000);
    const parts = t.edit(3);
    expect(parts.map((m) => m.type)).toEqual(['patch', 'patch']);
    expect(Math.max(...parts.map((m) => m.data.length))).toBeLessThanOrEqual(CHUNK_CHARS);
    parts.reverse().forEach((m) => t.inbox.receive(m));
    expect(t.maps.at(-1)).toEqual(JSON.parse(JSON.stringify(forPlayers(t.doc))));
  });

  it('mapa inteiro que para no meio é pedido de novo', () => {
    const t = table();
    for (let i = 0; i < 3000; i++) t.doc.labels.put(`l${i}`, { id: `l${i}`, x: 16, y: 16, text: 'Salão do trono', size: 1, rot: 0 });
    const parts = t.edit(1, true);
    expect(parts.length).toBeGreaterThan(1);
    t.inbox.receive(parts[0]);
    // Edição enquanto ele chega: não é motivo para pedir.
    t.edit(2).forEach((m) => t.inbox.receive(m));
    vi.advanceTimersByTime(9_000);
    expect(t.ask).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1_500);
    expect(t.ask).toHaveBeenCalledTimes(1);
    // O mapa vai inteiro de novo, na versão atual.
    t.edit(2, true).forEach((m) => t.inbox.receive(m));
    expect(xs(t.maps)).toEqual([2]);
    vi.advanceTimersByTime(60_000);
    expect(t.ask).toHaveBeenCalledTimes(1);
  });

  it('mudança que não se aplica: pede o mapa inteiro e continua com o que tem', () => {
    const t = table();
    t.edit(1, true).forEach((m) => t.inbox.receive(m));
    const [bad] = t.edit(2);
    t.inbox.receive({ ...bad, data: '{"cells":{"terrain":"/////w=="}}' });
    expect(t.ask).toHaveBeenCalledTimes(1);
    expect(xs(t.maps)).toEqual([1]);
    t.edit(2, true).forEach((m) => t.inbox.receive(m));
    expect(xs(t.maps)).toEqual([1, 2]);
  });

  it('mestre com versão antiga do app só manda mapas inteiros, e funciona', () => {
    const t = table();
    for (const x of [1, 2, 3]) t.edit(x, true).forEach((m) => t.inbox.receive(m));
    expect(xs(t.maps)).toEqual([1, 2, 3]);
  });

  it('lixo não derruba nada', () => {
    const t = table();
    t.edit(1, true).forEach((m) => t.inbox.receive(m));
    const v = t.inbox.version! + 1;
    for (const m of [{ v: 'x' }, { v, i: 0, n: 1e9, data: 'x' }, { v, i: 2, n: 1, data: 'x' }, { v, i: 0, n: 1, data: 5 }, { v, i: 0, n: 1, data: '{' }, { v, i: 0, n: 1, data: 'null' }]) {
      expect(() => t.inbox.receive({ type: 'patch', ...m } as never)).not.toThrow();
    }
    expect(xs(t.maps)).toEqual([1]);
  });
});
