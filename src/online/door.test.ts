import { describe, expect, it, vi } from 'vitest';
import { GuestDoor, HostDoor, type Wire } from './door';
import { CHUNK_CHARS, isOldRoomCode, newRoomCode, toChunks, validRoomCode, type RoomMessage } from './protocol';
import { keyFromBase32, newKeys, open, seal, toBase32, topicOf } from './seal';

/** Canal público em memória: todo mundo escuta tudo, e `log` é o que um estranho gravaria. */
function room() {
  const keys = newKeys();
  const log: Wire[] = [];
  const guests: { door: GuestDoor; got: RoomMessage[]; enter: ReturnType<typeof vi.fn>; offline: boolean }[] = [];
  const atHost: [string, RoomMessage][] = [];
  const removed: string[] = [];
  const host: HostDoor = new HostDoor(keys, (m) => { log.push(m); guests.forEach((g) => { if (!g.offline) g.door.receive(m); }); }, {
    message: (id, m) => atHost.push([id, m]),
    removed: (id) => removed.push(id),
  });
  const guest = (k = newKeys()) => {
    const g = { got: [] as RoomMessage[], enter: vi.fn(), offline: false } as (typeof guests)[number];
    g.door = new GuestDoor(k, keys.pub, (m) => { log.push(m); host.receive(m); }, { enter: g.enter, message: (m) => g.got.push(m) });
    guests.push(g);
    return g;
  };
  return { keys, log, host, guest, atHost, removed };
}
/**
 * Quais destes textos um estranho leria no canal: nas mensagens como passaram ou no conteúdo das
 * caixas sem o base64. Use textos longos ou com espaço: um nome de três letras, como "Bia",
 * aparece por acaso no base64 de uma caixa bem fechada.
 */
const leaked = (log: Wire[], texts: string[]) => {
  const heard = [JSON.stringify(log), ...log.map((m) => atob(m.box))];
  return texts.filter((t) => heard.some((h) => h.includes(t)));
};
const map: RoomMessage = { type: 'chunk', v: 1, i: 0, n: 1, data: 'SEGREDO' };

describe('porta da sala', () => {
  it('só quem o mestre aceita recebe o mapa', () => {
    const r = room();
    const ana = r.guest(), bia = r.guest(), espiao = r.guest();
    ana.door.knock('Ana Prado');
    bia.door.knock('Bia Prado');
    expect(r.host.waiting.map((w) => w.name)).toEqual(['Ana Prado', 'Bia Prado']);
    expect(ana.door.status).toBe('wait');
    r.host.accept(ana.door.id);
    r.host.refuse(bia.door.id);
    r.host.broadcast(map);
    expect([ana.door.status, bia.door.status, espiao.door.status]).toEqual(['in', 'no', 'ask']);
    expect(ana.enter).toHaveBeenCalledTimes(1);
    expect(ana.got).toEqual([map]);
    expect(bia.got).toEqual([]);
    expect(espiao.got).toEqual([]);
    expect(leaked(r.log, ['SEGREDO', 'Ana Prado', 'Bia Prado'])).toEqual([]);
    expect(r.host.waiting).toEqual([]);
  });

  it('nada é enviado enquanto ninguém entrou', () => {
    const r = room();
    r.guest().door.knock('Ana');
    const before = r.log.length;
    r.host.broadcast(map);
    expect(r.log).toHaveLength(before);
  });

  it('mensagem de quem não entrou é ignorada, mesmo com o canal nas mãos', () => {
    const r = room();
    const ana = r.guest();
    ana.door.knock('Ana');
    ana.door.message({ type: 'hello' });
    // Cliente alterado: fecha direto com a chave certa, mas ainda espera.
    (ana.door as unknown as { up(m: RoomMessage): void }).up({ type: 'hello' });
    expect(r.atHost).toEqual([]);
    r.host.accept(ana.door.id);
    ana.door.message({ type: 'hello' });
    expect(r.atHost).toEqual([[ana.door.id, { type: 'hello' }]]);
  });

  it('ninguém se passa por outro jogador nem pelo mestre', () => {
    const r = room();
    const ana = r.guest();
    ana.door.knock('Ana');
    r.host.accept(ana.door.id);
    const up = r.log.find((m) => m.type === 'up')!;
    const evil = newKeys();
    r.host.receive({ ...up, box: seal(evil.secret, { c: Date.now() + 9e6, m: { type: 'hello' } }) } as Wire);
    expect(r.atHost).toEqual([]);
    ana.door.receive({ type: 'all', e: 1, box: seal(evil.secret, { c: Date.now() + 9e6, m: map }) });
    ana.door.receive({ type: 'down', to: ana.door.id, box: seal(evil.secret, { c: Date.now() + 9e6, m: { type: 'answer', s: '', status: 'out' } }) });
    expect(ana.got).toEqual([]);
    expect(ana.door.status).toBe('in');
  });

  it('repetir mensagens gravadas não tem efeito', () => {
    const r = room();
    const ana = r.guest();
    ana.door.knock('Ana');
    r.host.accept(ana.door.id);
    ana.door.message({ type: 'hello' });
    r.host.broadcast(map);
    const recorded = [...r.log];
    recorded.forEach((m) => { r.host.receive(m); ana.door.receive(m); });
    expect(r.atHost).toHaveLength(1);
    expect(ana.got).toHaveLength(1);
    expect(ana.enter).toHaveBeenCalledTimes(1);
  });

  it('remover troca a chave: quem saiu não lê mais nada e os outros continuam', () => {
    const r = room();
    const ana = r.guest(), bia = r.guest();
    for (const g of [ana, bia]) { g.door.knock('x'); r.host.accept(g.door.id); }
    const old = (bia.door as unknown as { room: { key: Uint8Array } }).room.key;
    r.host.remove(bia.door.id);
    expect(r.removed).toEqual([bia.door.id]);
    r.host.broadcast(map);
    expect(bia.door.status).toBe('out');
    expect(bia.got).toEqual([]);
    expect(open(old, r.log.at(-1)!.box)).toBeNull();
    expect(ana.got).toEqual([map]);
    // Bater de novo sozinho (reconexão) não devolve a pessoa à lista; pedir de novo, sim.
    bia.door.retry();
    expect(r.host.waiting).toEqual([]);
    bia.door.knock('Bia');
    expect(r.host.waiting.map((w) => w.name)).toEqual(['Bia']);
  });

  it('quem perdeu a troca de chave sem conexão pede a nova sozinho', () => {
    const r = room();
    const ana = r.guest(), bia = r.guest();
    for (const g of [ana, bia]) { g.door.knock('x'); r.host.accept(g.door.id); }
    ana.offline = true;
    r.host.remove(bia.door.id);
    ana.offline = false;
    r.host.broadcast(map);
    r.host.broadcast(map);
    expect(ana.got).toEqual([map]);
  });

  it('recarregar a página devolve o lugar sem pedir de novo', () => {
    const r = room();
    const k = newKeys();
    const ana = r.guest(k);
    ana.door.knock('Ana');
    r.host.accept(ana.door.id);
    ana.offline = true;
    vi.useFakeTimers({ now: Date.now() + 5000 });
    const back = r.guest(k);
    back.door.knock('Ana');
    vi.useRealTimers();
    expect(back.door.status).toBe('in');
    expect(r.host.waiting).toEqual([]);
  });

  it('a fila tem limite e quem desiste sai dela', () => {
    const r = room();
    const all = Array.from({ length: 25 }, () => r.guest());
    all.forEach((g, i) => g.door.knock(`J${i}`));
    expect(r.host.waiting).toHaveLength(20);
    r.host.setOnline(all.map((g) => g.door.id));
    r.host.setOnline([all[3].door.id]);
    expect(r.host.waiting.map((w) => w.name)).toEqual(['J3']);
  });

  it('lixo no canal não derruba o mestre nem o jogador', () => {
    const r = room();
    const ana = r.guest();
    ana.door.knock('Ana');
    for (const m of [null, 1, {}, { type: 'up' }, { type: 'up', from: toBase32(new Uint8Array(32)), box: 'x' }, { type: 'up', from: toBase32(newKeys().pub), box: '!!' },
      { type: 'down', to: ana.door.id, box: 5 }, { type: 'all', e: 'x', box: null }]) {
      expect(() => { r.host.receive(m as Wire); ana.door.receive(m as Wire); }).not.toThrow();
    }
    expect(r.host.waiting).toHaveLength(1);
  });
});

describe('convite', () => {
  it('o código é a chave pública do mestre; os curtos são das versões antigas', () => {
    const { pub } = newKeys();
    const code = toBase32(pub);
    expect(code).toMatch(/^[a-z0-9]{52}$/);
    expect(keyFromBase32(code)).toEqual(pub);
    expect(validRoomCode(code)).toBe(true);
    expect(isOldRoomCode(code)).toBe(false);
    expect(isOldRoomCode(newRoomCode())).toBe(true);
    expect(validRoomCode(code.slice(0, 51))).toBe(false);
    expect(topicOf(pub)).not.toContain(code.slice(0, 8));
  });

  it('um pedaço do mapa, fechado, cabe no limite de 256 KB do Realtime', () => {
    const json = JSON.stringify(Array.from({ length: 20_000 }, (_, i) => ({ id: `t${i}`, name: 'Pé', x: i, y: 1 })));
    const [m] = toChunks(json, 1);
    expect(m.type === 'chunk' && m.data.length).toBe(CHUNK_CHARS);
    expect(seal(newKeys().secret, { c: Date.now(), m }).length).toBeLessThan(240_000);
  });
});
