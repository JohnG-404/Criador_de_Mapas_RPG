import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FOG_HIDDEN } from '../core/doc/MapDocument';
import { parseMap } from '../core/doc/serialize';
import { Editor } from '../editor/Editor';
import { forPlayers, type RoomMessage } from './protocol';
import { PlayerSeat, SeatTable, type Fight } from './seats';

/** Mestre e jogadores ligados por um canal em memória; `flush` entrega as mensagens. */
function room(fight?: Fight) {
  const gm = new Editor({ name: 'm', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
  const at = (col: number, row: number) => gm.doc.grid.cellToWorld({ col, row });
  gm.doc.tokens.put('ana', { id: 'ana', name: 'Thorin', ...at(1, 1), size: 1, color: '#fff', pc: true, vision: 12 });
  gm.doc.tokens.put('bia', { id: 'bia', name: 'Lia', ...at(1, 3), size: 1, color: '#fff', pc: true, vision: 12 });
  gm.doc.tokens.put('orc', { id: 'orc', name: 'Orc', ...at(8, 8), size: 1, color: '#f00' });
  const players: PlayerSeat[] = [];
  const editors: Editor[] = [];
  let toPlayers: RoomMessage[] = [];
  let toGm: RoomMessage[] = [];
  const table = new SeatTable(gm, (m) => toPlayers.push(structuredClone(m)), fight);
  const flush = () => {
    while (toGm.length || toPlayers.length) {
      const g = toGm, p = toPlayers;
      toGm = []; toPlayers = [];
      g.forEach((m) => table.receive(m));
      p.forEach((m) => players.forEach((s) => s.receive(m)));
    }
  };
  const sendMap = () => players.forEach((s) => s.loadMap(parseMap(structuredClone(forPlayers(gm.playerDoc)))));
  const enter = (name: string) => {
    const e = new Editor();
    const s = new PlayerSeat(e, (m) => toGm.push(structuredClone(m)));
    players.push(s); editors.push(e);
    s.join(name); flush(); sendMap();
    return s;
  };
  const pos = (e: Editor, id = 'ana') => { const t = e.playerDoc.tokens.get(id)!; return e.playerDoc.grid.worldToCell(t); };
  const drag = (s: PlayerSeat, col: number, row: number) => {
    const t = s.token!;
    expect(s.grab({ x: t.x + 3, y: t.y })).toBe(true);
    s.dragTo(at(col, row));
    s.drop();
  };
  return { gm, table, flush, sendMap, enter, editors, pos, drag, at, raw: (m: RoomMessage) => { toGm.push(m); flush(); }, lose: () => { toGm = []; } };
}

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

describe('personagens da sala', () => {
  it('cada um escolhe o seu; ocupado e inimigo não dá', () => {
    const r = room();
    const a = r.enter('Ana'), b = r.enter('Bia');
    a.claim('ana'); r.flush();
    expect(a.token?.name).toBe('Thorin');
    b.claim('ana'); r.flush();
    b.claim('orc'); r.flush();
    expect(b.token).toBeNull();
    expect(r.table.seats.map((s) => [s.name, s.token])).toEqual([['Ana', 'ana'], ['Bia', null]]);
  });

  it('o jogador só ganha Apontar e Medir se o app do mestre conhece as marcas', () => {
    const r = room();
    const a = r.enter('Ana');
    expect(a.canMark).toBe(true);
    // Mestre num app de desktop antigo.
    a.receive({ type: 'seats', mode: 'livre', list: [] });
    expect(a.canMark).toBe(false);
  });

  it('quem sai guarda o personagem, e outro aparelho pode retomar', () => {
    const r = room();
    const a = r.enter('Ana'), b = r.enter('Ana de novo');
    a.claim('ana'); r.flush();
    r.table.setOnline([b.id]);
    expect(r.table.seats.find((s) => s.id === a.id)).toMatchObject({ token: 'ana', online: false });
    r.flush();
    b.claim('ana'); r.flush();
    expect(b.token?.id).toBe('ana');
    expect(r.table.seats.find((s) => s.id === a.id)?.token).toBeNull();
  });
});

describe('movimento do jogador', () => {
  it('livre: anda na hora, vale no mapa do mestre e ele pode desfazer', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    r.drag(a, 4, 1);
    expect(r.pos(r.editors[0])).toEqual({ col: 4, row: 1 });
    expect(r.pos(r.gm)).toEqual({ col: 1, row: 1 });
    // Um mapa velho que ainda estava a caminho não puxa o token de volta.
    r.sendMap();
    expect(r.pos(r.editors[0])).toEqual({ col: 4, row: 1 });
    r.flush();
    expect(r.pos(r.gm)).toEqual({ col: 4, row: 1 });
    r.gm.undo(); r.sendMap();
    expect(r.pos(r.gm)).toEqual({ col: 1, row: 1 });
    expect(r.pos(r.editors[0])).toEqual({ col: 1, row: 1 });
  });

  it('andar revela a névoa pela visão, inclusive no mapa que o mestre não tem aberto', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    const doc = r.gm.doc;
    r.gm.addMap({ name: 'outro', gridKind: 'square', cols: 5, rows: 5, fill: 1, cellMeters: 1.5 });
    expect(r.gm.playerDoc).toBe(doc);
    doc.fog.set(9, 9, FOG_HIDDEN);
    const changed = vi.fn();
    r.gm.onDocChange(changed);
    r.drag(a, 5, 5); r.flush();
    expect(r.pos(r.gm)).toEqual({ col: 5, row: 5 });
    expect(doc.fog.get(9, 9)).not.toBe(FOG_HIDDEN);
    expect(changed).toHaveBeenCalled();
  });

  it('o mestre recusa quem mexe no token dos outros, atravessa parede ou manda lixo', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    const s = r.gm.doc.grid.cellSize;
    r.gm.doc.walls.put('w', { id: 'w', a: { x: 5 * s, y: 0 }, b: { x: 5 * s, y: 10 * s }, kind: 'wall' });
    const map = r.gm.doc.id;
    r.raw({ type: 'move', id: a.id, n: 1, token: 'bia', map, ...r.at(2, 2) });
    r.raw({ type: 'move', id: a.id, n: 2, token: 'orc', map, ...r.at(2, 2) });
    r.raw({ type: 'move', id: a.id, n: 3, token: 'ana', map, ...r.at(7, 1) });
    r.raw({ type: 'move', id: a.id, n: 4, token: 'ana', map, x: NaN, y: 0 });
    r.raw({ type: 'move', id: 'desconhecido', n: 5, token: 'ana', map, ...r.at(2, 2) });
    r.raw({ type: 'move', id: a.id, n: 6, token: 'ana', map: 'outro', ...r.at(2, 2) });
    expect([r.pos(r.gm), r.pos(r.gm, 'bia'), r.pos(r.gm, 'orc')]).toEqual([{ col: 1, row: 1 }, { col: 1, row: 3 }, { col: 8, row: 8 }]);
    // Na tela do jogador (que ainda não tem a parede) o token volta para o lugar.
    r.drag(a, 7, 1); r.flush();
    expect(r.pos(r.editors[0])).toEqual({ col: 1, row: 1 });
    expect(a.notice?.text).toContain('parede');
  });

  it('com aprovação: o token só anda quando o mestre permite', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.table.setMode('aprovar'); r.flush();
    r.drag(a, 4, 1); r.flush();
    expect(a.waiting).toBe(true);
    expect(r.gm.guides).toHaveLength(1);
    expect(r.pos(r.gm)).toEqual({ col: 1, row: 1 });
    expect(r.pos(r.editors[0])).toEqual({ col: 1, row: 1 });
    r.table.answer(a.id, false); r.flush();
    expect(a.notice?.text).toContain('não permitiu');
    r.drag(a, 5, 1); r.flush();
    r.table.answer(a.id, true); r.flush();
    expect(r.pos(r.gm)).toEqual({ col: 5, row: 1 });
    expect(r.pos(r.editors[0])).toEqual({ col: 5, row: 1 });
    expect(r.gm.guides).toHaveLength(0);
  });

  it('bloqueado: ninguém pega o token, e pedidos abertos caem', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.table.setMode('aprovar'); r.flush();
    r.drag(a, 4, 1); r.flush();
    r.table.setMode('travado'); r.flush();
    expect(r.table.requests).toHaveLength(0);
    expect(a.waiting).toBe(false);
    expect(a.grab(a.token!)).toBe(false);
    expect(a.step({ x: 1, y: 0 })).toBe(false);
  });

  it('mestre sem resposta: o token volta e o jogador é avisado', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    r.drag(a, 4, 1); r.lose();
    vi.advanceTimersByTime(9000);
    expect(r.pos(r.editors[0])).toEqual({ col: 1, row: 1 });
    expect(a.notice?.text).toContain('não respondeu');
  });

  it('mapa que chega no meio do arraste espera o token ser solto', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    a.grab(a.token!); a.dragTo(r.at(3, 3));
    const version = r.editors[0].getState().docVersion;
    r.sendMap();
    expect(r.editors[0].getState().docVersion).toBe(version);
    a.drop(); r.flush();
    expect(r.editors[0].getState().docVersion).toBeGreaterThan(version);
    expect(r.pos(r.gm)).toEqual({ col: 3, row: 3 });
  });

  it('setas seguidas: todos os passos chegam', () => {
    const r = room();
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    for (let i = 0; i < 3; i++) { a.step({ x: 1, y: 0 }); vi.advanceTimersByTime(150); }
    expect(r.pos(r.editors[0])).toEqual({ col: 4, row: 1 });
    r.flush();
    expect(r.pos(r.gm)).toEqual({ col: 4, row: 1 });
    expect(r.pos(r.editors[0])).toEqual({ col: 4, row: 1 });
  });
});

describe('ataque do jogador', () => {
  /** Mesa com fichas: Ana está com o Thorin, e o ataque 1 da ficha não tem teste (vários alvos). */
  function table(answer: Partial<ReturnType<Fight>> = {}) {
    const fight = vi.fn<Fight>(() => ({ error: null, rolls: ['r1', 'r2'], wait: false, ...answer }));
    const r = room(fight);
    const sheet = { hp: 20, hpMax: 20, def: 15, move: 9, attacks: [{ name: 'Machado', roll: '1d20+5', dmg: '1d8' }, { name: 'Sopro', roll: '', dmg: '2d6' }] };
    for (const id of ['ana', 'bia', 'orc']) r.gm.doc.tokens.put(id, { ...r.gm.doc.tokens.get(id)!, sheet });
    r.gm.doc.tokens.put('lobo', { ...r.gm.doc.tokens.get('orc')!, id: 'lobo', name: 'Lobo', ...r.at(6, 6) });
    const a = r.enter('Ana');
    a.claim('ana'); r.flush();
    const ask = (more: Record<string, unknown> = {}) => {
      fight.mockClear();
      let answer: RoomMessage | undefined;
      const receive = a.receive.bind(a);
      a.receive = (m) => { if (m.type === 'attacked') answer = m; receive(m); };
      r.raw({ type: 'attack', id: a.id, n: 1, token: 'ana', map: r.gm.playerDoc.id, attack: 0, targets: ['orc'], ...more } as RoomMessage);
      a.receive = receive;
      return answer;
    };
    return { r, a, fight, ask };
  }

  it('vai para o mestre com o nome do jogador, e a resposta volta para a ficha', () => {
    const { r, a, fight } = table({ wait: true });
    a.attack(1, ['orc', 'lobo'], ['lobo']);
    expect(a.strike).toMatchObject({ what: 'Sopro', status: 'sent' });
    // Um de cada vez: o segundo toque não ataca de novo.
    a.attack(1, ['orc']);
    r.flush();
    expect(fight).toHaveBeenCalledTimes(1);
    expect(fight).toHaveBeenCalledWith({ attackerId: 'ana', attack: 1, targetIds: ['orc', 'lobo'], halfIds: ['lobo'], by: 'Ana' });
    expect(a.strike).toMatchObject({ status: 'done', rolls: ['r1', 'r2'], wait: true });
  });

  it('o mestre recusa personagem alheio, outro mapa, ataque que não existe e alvo a mais', () => {
    const { r, fight, ask } = table();
    expect(ask()).toMatchObject({ rolls: ['r1', 'r2'] });
    for (const bad of [{ token: 'bia' }, { token: 'orc' }, { map: 'outro' }, { attack: 9 }, { attack: 0.5 }, { attack: '__proto__' }, { targets: [] }, { targets: 'orc' },
      { targets: ['ana'] }, { targets: ['ninguém'] }, { targets: ['orc', 'lobo'] }]) {
      expect(ask(bad), JSON.stringify(bad)).toMatchObject({ rolls: [], error: expect.any(String) });
      expect(fight).not.toHaveBeenCalled();
    }
    // Largou o personagem: não ataca mais com ele.
    r.table.assign(r.table.seats[0].id, null);
    expect(ask()).toMatchObject({ error: 'Esse personagem não é mais seu.' });
  });

  it('alvo na névoa dá a mesma resposta de alvo que não existe', () => {
    const { r, fight, ask } = table();
    r.gm.doc.fog.set(8, 8, FOG_HIDDEN);
    const hidden = ask();
    expect(hidden).toMatchObject({ error: 'Esse alvo não está mais à vista.' });
    expect(ask({ targets: ['ninguém'] })).toEqual(hidden);
    expect(fight).not.toHaveBeenCalled();
  });

  it('sem resposta, avisa e não repete sozinho; com um app do mestre antigo, não oferece', () => {
    const { r, a } = table();
    expect(a.canAttack).toBe(true);
    a.attack(0, ['orc']);
    r.lose();
    vi.advanceTimersByTime(9000);
    expect(a.strike).toMatchObject({ status: 'error', error: expect.stringContaining('não respondeu') });
    a.receive({ type: 'seats', mode: 'livre', list: r.table.seats.map((s) => ({ ...s })), marks: true });
    expect(a.canAttack).toBe(false);
    a.attack(0, ['orc']);
    expect(a.strike?.status).toBe('error');
  });

  it('os alvos marcados ganham um traço no mapa do jogador', () => {
    const { a, r } = table();
    a.aim(['orc']);
    const orc = r.gm.doc.tokens.get('orc')!;
    expect(r.editors[0].guides).toMatchObject([{ token: 'orc', to: { x: orc.x, y: orc.y } }]);
    a.aim([]);
    expect(r.editors[0].guides).toEqual([]);
  });
});
