import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MapDocument, FOG_HIDDEN } from '../core/doc/MapDocument';
import { parseMap, serializeDoc } from '../core/doc/serialize';
import type { Token } from '../core/doc/objects';
import { ItemsCommand } from '../core/doc/ItemLayer';
import { Editor } from '../editor/Editor';
import { CombatDesk } from '../editor/combat';
import { DiceTable } from '../table/DiceTable';
import type { ViewRect } from '../editor/playerSync';
import { GuestDoor, HostDoor, type Wire } from './door';
import { forPlayers, type RoomMessage } from './protocol';
import { hostRoom, joinRoom, type HostedRoom, type JoinedRoom } from './room';
import { keyFromBase32, newKeys } from './seal';

/** O canal do Realtime em memória: entrega na hora, e `lose` deixa mensagens pelo caminho. */
const net = vi.hoisted(() => ({
  members: [] as { id: string; role: string; msg: (m: unknown) => void; peers: (n: number, ids: string[]) => void }[],
  lose: (_m: unknown): boolean => false,
  sent: [] as unknown[],
}));
vi.mock('./transport', () => ({
  openRoomChannel: async (_code: string, role: string, id = 'gm') => {
    const me: (typeof net.members)[number] = { id, role, msg: () => {}, peers: () => {} };
    net.members.push(me);
    const presence = () => net.members.forEach((m) => m.peers(net.members.length - 1, net.members.filter((q) => q.role === 'player').map((q) => q.id)));
    return {
      send: (m: unknown) => {
        const json = JSON.stringify(m);
        net.sent.push(JSON.parse(json));
        if (!net.lose(m)) net.members.forEach((q) => { if (q !== me) q.msg(JSON.parse(json)); });
      },
      onMessage: (fn: never) => { me.msg = fn; },
      onPeers: (fn: never) => { me.peers = fn; presence(); },
      onStatus: (fn: (s: string) => void) => fn('online'),
      close: () => { net.members = net.members.filter((q) => q !== me); presence(); },
    };
  },
}));

let gm: Editor, room: HostedRoom;
/** O que o mestre mandou, antes de ser fechado. */
let out: RoomMessage[] = [];
const kinds = () => out.filter((m) => ['chunk', 'patch', 'view'].includes(m.type)).map((m) => m.type);
const wait = (ms = 1000) => vi.advanceTimersByTimeAsync(ms);

const token = (id: string, x: number, more: Partial<Token> = {}): Token => ({ id, name: id, x, y: 48, size: 1, color: '#2e6fb5', pc: true, vision: 6, ...more });
function put(t: Token | null, id = t!.id) {
  const cmd = new ItemsCommand(gm.doc.tokens, 'x');
  cmd.set(id, t);
  gm.doc.tokens.emit();
  gm.history.push(cmd);
}

interface Player { ed: Editor; j: JoinedRoom; views: ViewRect[]; maps: number }
async function enter(name: string): Promise<Player> {
  const ed = new Editor();
  const p = { ed, views: [], maps: 0 } as unknown as Player;
  p.j = joinRoom(ed, room.code, (m) => { p.maps++; p.j.seat.loadMap(parseMap(m)); }, (r) => p.views.push(r));
  await wait(0);
  p.j.door!.knock(name);
  room.door.accept(p.j.door!.id);
  await wait();
  return p;
}
const shown = (p: Player) => JSON.stringify(serializeDoc(p.ed.doc));
const expected = () => JSON.stringify(serializeDoc(parseMap(structuredClone(forPlayers(gm.playerDoc)))));

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
  vi.stubGlobal('window', globalThis);
  Object.assign(net, { members: [], lose: () => false, sent: [] });
  out = [];
  const broadcast = HostDoor.prototype.broadcast;
  vi.spyOn(HostDoor.prototype, 'broadcast').mockImplementation(function (this: HostDoor, m) { out.push(m); broadcast.call(this, m); });
  gm = new Editor({ name: 'm', gridKind: 'square', cols: 30, rows: 30, fill: 1, cellMeters: 1.5 });
  gm.doc.tokens.put('ana', token('ana', 48));
  room = await hostRoom(gm);
});
afterEach(() => { room.stop(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('sala online com envio de diferenças', () => {
  it('quem entra recebe o mapa inteiro; depois, cada edição manda só o que mudou, e logo', async () => {
    const ana = await enter('Ana'), bia = await enter('Bia');
    expect(shown(ana)).toBe(expected());
    out = [];
    put(token('ana', 80));
    await wait(50);
    expect(kinds()).toEqual(['patch']);
    expect(JSON.stringify(out[0]).length).toBeLessThan(300);
    for (const p of [ana, bia]) expect(shown(p)).toBe(expected());
  });

  it('muitas edições seguidas saem no máximo a cada 400 ms', async () => {
    const ana = await enter('Ana');
    out = [];
    for (let i = 0; i < 40; i++) { put(token('ana', 48 + i)); await wait(50); }
    await wait();
    expect(kinds().length).toBeLessThanOrEqual(7);
    expect(shown(ana)).toBe(expected());
  });

  it('o que os jogadores não veem não gasta mensagem nenhuma', async () => {
    const ana = await enter('Ana');
    gm.doc.fog.set(5, 1, FOG_HIDDEN);
    gm.doc.fog.set(6, 1, FOG_HIDDEN);
    put(token('orc', 176, { pc: false, name: 'Orc escondido' }));
    await wait();
    out = [];
    put(token('orc', 208, { pc: false, name: 'Orc escondido' }));
    await wait();
    expect(kinds()).toEqual([]);
    // Sai da névoa: aparece.
    put(token('orc', 300, { pc: false, name: 'Orc escondido' }));
    await wait();
    expect(kinds()).toEqual(['patch']);
    expect(shown(ana)).toBe(expected());
  });

  it('mensagem perdida: a edição seguinte mostra a falta e o jogador se acerta sozinho', async () => {
    const ana = await enter('Ana');
    net.lose = (m) => (m as Wire).type === 'all';
    put(token('ana', 80));
    await wait();
    net.lose = () => false;
    put(token('bia', 200));
    await wait(100);
    expect(ana.ed.doc.tokens.get('bia')).toBeUndefined();
    await wait(1500);
    expect(shown(ana)).toBe(expected());
  });

  it('o pedido do mapa inteiro também pode se perder', async () => {
    const ana = await enter('Ana');
    net.lose = () => true;
    put(token('ana', 80));
    await wait();
    net.lose = (m) => (m as Wire).type === 'up';
    put(token('bia', 200));
    await wait(3000);
    expect(ana.ed.doc.tokens.get('bia')).toBeUndefined();
    net.lose = () => false;
    await wait(9000);
    expect(shown(ana)).toBe(expected());
  });

  it('quem já está em dia não faz o mapa ir de novo quando a conexão volta', async () => {
    const ana = await enter('Ana');
    out = [];
    const maps = ana.maps;
    ana.j.door!.retry();
    await wait();
    expect(kinds()).toEqual([]);
    // Entra mais alguém: o mapa inteiro vai para ele, e a tela de quem já estava não pisca.
    const bia = await enter('Bia');
    expect(shown(bia)).toBe(expected());
    expect(ana.maps).toBe(maps);
  });

  it('jogador removido e aceito de novo recebe o mapa, mesmo sem nenhuma edição', async () => {
    const ana = await enter('Ana');
    room.door.remove(ana.j.door!.id);
    // A tela do jogador removido esvazia (PlayerApp).
    ana.ed.loadDocument(new Editor().doc);
    await wait();
    ana.j.door!.knock('Ana');
    room.door.accept(ana.j.door!.id);
    await wait();
    expect(shown(ana)).toBe(expected());
  });

  it('com um jogador de versão antiga na sala, o mapa vai inteiro; quando ele sai, voltam as diferenças', async () => {
    const ana = await enter('Ana');
    const got: string[] = [];
    let ch: { send(m: unknown): void; close(): void } | null = null;
    const old: GuestDoor = new GuestDoor(newKeys(), keyFromBase32(room.code)!, (m) => ch?.send(m), {
      enter: () => old.message({ type: 'hello' }),
      message: (m) => got.push(m.type),
    });
    const { openRoomChannel } = await import('./transport');
    const c = await openRoomChannel<Wire>(room.code, 'player', old.id);
    ch = c;
    c.onMessage((m) => old.receive(m));
    c.onPeers(() => old.retry());
    old.knock('Velho');
    room.door.accept(old.id);
    await wait();
    expect(got).toContain('chunk');
    out = [];
    put(token('ana', 80));
    await wait();
    expect(kinds()).toEqual(['chunk']);
    expect(shown(ana)).toBe(expected());
    c.close();
    out = [];
    put(token('ana', 112));
    await wait();
    expect(kinds()).toEqual(['patch']);
    expect(shown(ana)).toBe(expected());
  });

  it('levar os jogadores para outro mapa manda o mapa inteiro e, depois dele, o enquadramento', async () => {
    const ana = await enter('Ana');
    out = [];
    const cave = gm.addMap({ name: 'Porão', gridKind: 'square', cols: 12, rows: 12, fill: 4, cellMeters: 1.5 });
    gm.showMapToPlayers(cave.id);
    const rect = { x: 1, y: 2, width: 30, height: 40 };
    room.showView(rect);
    await wait();
    expect(kinds().slice(-2)).toEqual(['chunk', 'view']);
    expect(ana.views.at(-1)).toEqual(rect);
    expect(shown(ana)).toBe(expected());
  });

  it('o enquadramento não volta a cada edição, mas chega a quem entra depois', async () => {
    const ana = await enter('Ana');
    const rect = { x: 1, y: 2, width: 30, height: 40 };
    room.showView(rect);
    put(token('ana', 80));
    await wait();
    put(token('ana', 112));
    await wait();
    expect(ana.views).toEqual([rect]);
    expect((await enter('Bia')).views).toContainEqual(rect);
  });

  it('num mapa grande, mover um personagem cabe em 1 KB', async () => {
    const big = new MapDocument({ name: 'g', gridKind: 'square', cols: 200, rows: 200, fill: 1, cellMeters: 1.5 });
    for (let i = 0; i < 40_000; i++) big.terrain.set(i % 200, Math.floor(i / 200), 1 + ((i * 7) % 11));
    for (let i = 0; i < 800; i++) big.objects.put(`o${i}`, { id: `o${i}`, asset: 'tree', x: i * 7, y: i * 5, rot: 0, scale: 1 });
    big.tokens.put('ana', token('ana', 48));
    gm.loadDocument(big);
    const ana = await enter('Ana');
    net.sent = [];
    put(token('ana', 80));
    await wait();
    const size = JSON.stringify(net.sent).length;
    expect(net.sent).toHaveLength(1);
    expect(size).toBeLessThan(1000);
    expect(JSON.stringify(forPlayers(big)).length).toBeGreaterThan(100_000);
    expect(shown(ana)).toBe(expected());
  });

  it('o jogador ataca: o mestre rola em nome dele, as rolagens chegam antes da resposta e o PV muda', async () => {
    room.stop();
    const dice = new DiceTable('mestre');
    dice.setMode('desligado');
    const desk = new CombatDesk(gm, dice);
    room = await hostRoom(gm, {}, dice, undefined, undefined, desk);
    const sheet = { hp: 50, hpMax: 50, def: 10, move: 9, attacks: [{ name: 'Sopro', roll: '', dmg: '1d2+4' }] };
    put(token('ana', 48, { sheet }));
    put(token('orc', 176, { pc: false, name: 'Orc', sheet }));
    const ana = await enter('Ana'), bia = await enter('Bia');
    ana.j.seat.claim('ana');
    await wait();
    out = [];
    ana.j.seat.attack(0, ['orc']);
    await wait();
    expect(out.filter((m) => m.type === 'roll' || m.type === 'attacked').map((m) => m.type)).toEqual(['roll', 'attacked']);
    const roll = dice.log.all().at(-1)!;
    expect(roll).toMatchObject({ autor: 'Jogador', papel: 'jogador', oculta: false });
    const hp = gm.doc.tokens.get('orc')!.sheet!.hp;
    expect(hp).toBe(50 - roll.total);
    expect(ana.j.seat.strike).toMatchObject({ status: 'done', rolls: [roll.id], wait: false });
    expect(bia.j.seat.strike).toBeNull();
    // O PV do inimigo continua só com o mestre.
    expect(ana.ed.doc.tokens.get('orc')!.sheet).toMatchObject({ hp: 1, hpMax: 1 });

    // Modo "confirmar": o dano espera o mestre, e o jogador fica sabendo.
    desk.setMode('confirm');
    ana.j.seat.attack(0, ['orc']);
    await wait();
    expect(ana.j.seat.strike).toMatchObject({ status: 'done', wait: true });
    expect(gm.doc.tokens.get('orc')!.sheet!.hp).toBe(hp);
    // Ninguém ataca no lugar de outro: a porta confere quem mandou.
    out = [];
    bia.j.door!.message({ type: 'attack', id: ana.j.seat.id, n: 1, token: 'ana', map: gm.doc.id, attack: 0, targets: ['orc'] });
    await wait();
    expect(out.filter((m) => m.type === 'attacked')).toEqual([]);
    expect(desk.pending).toHaveLength(1);
  });
});
