import type { MapFile } from '../core/doc/serialize';
import type { Editor } from '../editor/Editor';
import type { ViewRect } from '../editor/playerSync';
import { CardReceiver, CardSender, type CardInbox, type RevealStage } from './cards';
import { ImageInbox, ImageSender, splitImages } from './images';
import { MapInbox, MapOutbox } from './mapSync';
import { forPlayers, isOldRoomCode, newRoomCode, type RoomMessage } from './protocol';
import { openRoomChannel, type RoomChannel } from './transport';
import type { DiceTable } from '../table/DiceTable';
import type { CombatDesk } from '../editor/combat';
import { GuestDoor, HostDoor, type Wire } from './door';
import { keyFromBase32, newKeys, toBase32, topicOf, type Keys } from './seal';
import { PlayerSeat, SeatTable, type Fight } from './seats';
import { isMarkMessage, MarkBoard, PlayerMarker } from './marks';

/** Intervalo entre dois envios do mapa. */
const SEND_DELAY_MS = 400;
/** Uma edição isolada só espera isto: um clique pode mexer em mais de uma coisa. */
const FIRST_DELAY_MS = 30;

export interface HostedRoom {
  /** Vai no link: é a chave pública do mestre, que os jogadores usam para pedir para entrar. */
  code: string;
  /** Quem está pedindo para entrar. */
  door: HostDoor;
  /** Jogadores, personagens e pedidos de movimento. */
  seats: SeatTable;
  showView(rect: ViewRect): void;
  stop(): void;
}

/** Mestre: abre a sala e manda o mapa (sem notas) para quem entra e o que mudou a cada edição. */
export async function hostRoom(
  editor: Editor,
  events: { onStatus?: (s: 'connecting' | 'online' | 'error') => void } = {},
  dice?: DiceTable,
  marks?: MarkBoard,
  reveal?: RevealStage,
  combat?: CombatDesk,
): Promise<HostedRoom> {
  const keys = newKeys();
  const ch: RoomChannel<Wire> = await openRoomChannel<Wire>(topicOf(keys.pub), 'gm');
  let timer = 0;
  let sentAt = 0;
  /** O que o próximo envio leva. `whole`: o mapa inteiro. */
  let due = { map: false, whole: false, view: false, rolls: false };
  /** Jogadores com uma versão antiga do app: enquanto houver algum, todos recebem o mapa inteiro. */
  const outdated = new Set<string>();
  let online: string[] = [];
  let lastView: ViewRect | null = null;
  let lastMap = editor.playerDoc.id;
  const door: HostDoor = new HostDoor(keys, (m) => ch.send(m), {
    message: (id, m) => {
      if (m.type === 'hello') {
        cards?.hello();
        if (m.patch) outdated.delete(id); else outdated.add(id);
        const whole = !m.patch || m.v !== outbox.version;
        // Quando alguém entra ou cai, todos se apresentam de novo; quem está em dia não precisa de nada.
        due = { map: due.map || whole, whole: due.whole || whole, view: due.view || !sameRect(m.view, lastView), rolls: true };
        schedule(SEND_DELAY_MS);
      } else if (m.type === 'need') images.request(m.ids);
      else if (m.type === 'card-need') cards?.need();
      else if (m.type === 'roll') {
        dice?.receive(m.roll);
        // Os jogadores só falam com o mestre; ele repassa a rolagem para os outros.
        if (m.roll && typeof m.roll === 'object') door.broadcast({ type: 'roll', roll: { ...m.roll, papel: 'jogador' } });
      } else if ((m.type === 'join' || m.type === 'claim' || m.type === 'move' || m.type === 'attack') && m.id === id) seats.receive(m);
      else if (isMarkMessage(m) && m.id === id) {
        const seat = seats.seats.find((s) => s.id === id);
        if (seat) marks?.pass(m, seat.name);
      }
    },
    removed: (id) => { outdated.delete(id); seats.remove(id); },
  });
  const images = new ImageSender((m) => door.broadcast(m));
  /** Ataque de um jogador. As rolagens à vista vão para a sala antes da resposta. */
  const fight: Fight | undefined = combat && ((r) => {
    const rolls: string[] = [];
    const off = dice?.addSender((x) => rolls.push(x.id));
    const waiting = combat.pending.length;
    try {
      return { error: combat.attack(r), rolls, wait: combat.pending.length > waiting };
    } finally { off?.(); }
  });
  const seats = new SeatTable(editor, (m) => door.broadcast(m), fight);
  const cards = reveal && new CardSender(reveal, (m) => door.broadcast(m));
  const outbox = new MapOutbox((m) => door.broadcast(m));
  const send = () => {
    timer = 0;
    const now = due;
    due = { map: false, whole: false, view: false, rolls: false };
    if (now.map) sendMap(now.whole || outdated.size > 0);
    if (now.view && lastView) door.broadcast({ type: 'view', rect: lastView });
    if (now.rolls && dice) door.broadcast({ type: 'rolls', list: dice.log.publicHistory() });
  };
  const sendMap = (whole: boolean) => {
    sentAt = Date.now();
    const doc = editor.playerDoc;
    // Mapa novo (passagem): o enquadramento antigo não vale mais.
    if (doc.id !== lastMap) { lastMap = doc.id; lastView = null; }
    const { map, images: big } = splitImages(forPlayers(doc));
    images.offer(big);
    outbox.push(map, whole);
  };
  const schedule = (wait: number) => { if (!timer) timer = window.setTimeout(send, wait); };
  const edited = () => {
    due.map = true;
    schedule(outdated.size ? SEND_DELAY_MS : Math.max(FIRST_DELAY_MS, sentAt + SEND_DELAY_MS - Date.now()));
  };
  ch.onMessage((m) => door.receive(m));
  const offDice = dice?.addSender((roll) => door.broadcast({ type: 'roll', roll }));
  const offMarks = marks?.addSender((m) => door.broadcast(m));
  ch.onPeers((_n, players) => {
    for (const id of online) if (!players.includes(id)) outdated.delete(id);
    online = players;
    door.setOnline(players);
    seats.setOnline(players);
  });
  // O mestre voltou: o que ele mandou enquanto estava fora se perdeu.
  ch.onStatus((s) => { events.onStatus?.(s); if (s === 'online') { due.map = due.whole = due.view = true; schedule(SEND_DELAY_MS); } });
  const offChange = editor.onDocChange(() => { edited(); seats.refresh(); });
  return {
    code: toBase32(keys.pub),
    door,
    seats,
    showView: (rect) => {
      lastView = rect;
      lastMap = editor.playerDoc.id;
      door.broadcast({ type: 'view', rect });
      // Tem mapa a caminho (passagem): ele reenquadra a tela, então o enquadramento vai de novo depois.
      if (timer) due.view = true;
    },
    stop: () => { offDice?.(); offMarks?.(); offChange(); window.clearTimeout(timer); images.stop(); cards?.stop(); editor.setGuides([]); ch.close(); },
  };
}

const sameRect = (a: unknown, b: ViewRect | null) => !b || JSON.stringify(a) === JSON.stringify(b);

export interface JoinedRoom {
  seat: PlayerSeat;
  /** Apontar e medir no mapa. */
  marker: PlayerMarker;
  /** A porta da sala. Null nas salas de versões antigas, que não têm. */
  door: GuestDoor | null;
  stop(): void;
}

function remember(key: string, value: string | null) {
  try {
    if (value === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, value);
  } catch { /* sem armazenamento: só não lembra */ }
}
function recall(key: string): string | null {
  try { return sessionStorage.getItem(key); } catch { return null; }
}

/** O lugar do jogador fica na aba: recarregar a página devolve o mesmo personagem, sem pedir de novo. */
function rememberedKeys(code: string): Keys {
  const key = `atlas-board:chave:${code}`;
  const saved = keyFromBase32(recall(key));
  const keys = newKeys(saved ?? undefined);
  if (!saved) remember(key, toBase32(keys.secret));
  return keys;
}
function rememberedSeat(code: string): string {
  const key = `atlas-board:lugar:${code}`;
  const saved = recall(key);
  if (isOldRoomCode(saved)) return saved;
  const id = newRoomCode();
  remember(key, id);
  return id;
}

/** Jogador: pede para entrar, recebe o mapa e o enquadramento do mestre e pode mover o próprio personagem. */
export function joinRoom(
  editor: Editor,
  code: string,
  onMap: (map: MapFile) => void,
  onView: (rect: ViewRect) => void,
  onStatus?: (s: 'connecting' | 'online' | 'error') => void,
  dice?: DiceTable,
  cardInbox?: CardInbox,
): JoinedRoom {
  let ch: RoomChannel<Wire | RoomMessage> | null = null;
  let closed = false;
  let view: ViewRect | undefined;
  let name = dice?.name ?? '';
  const receive = (m: RoomMessage) => {
    if (m?.type === 'chunk' || m?.type === 'patch') maps.receive(m);
    else if (m?.type === 'image') images.receive(m);
    else if (m?.type === 'card' || m?.type === 'card-state') cards.receive(m);
    else if (m?.type === 'view' && m.rect) { view = m.rect; onView(m.rect); }
    else if (m?.type === 'roll') dice?.receive(m.roll);
    else if (m?.type === 'rolls') dice?.receiveHistory(m.list);
    else if (isMarkMessage(m)) board.show(m);
    else seat.receive(m);
  };
  const ask = () => send({ type: 'hello', patch: true, v: maps.version, view });
  const hello = () => { ask(); seat.join(name); };

  const roomPub = keyFromBase32(code);
  const askedKey = `atlas-board:pediu:${code}`;
  const door = roomPub && new GuestDoor(rememberedKeys(code), roomPub, (m) => ch?.send(m), { enter: hello, message: receive });
  const offDoor = door?.subscribe(() => {
    const { status } = door;
    // Fora da sala o mapa sai da tela: ao voltar, precisa dele inteiro.
    if (status !== 'in') { maps.reset(); view = undefined; }
    remember(askedKey, status === 'no' || status === 'out' ? null : '1');
  });
  const send = (m: RoomMessage) => { if (door) door.message(m); else ch?.send(m); };
  const images = new ImageInbox(send, onMap);
  const maps = new MapInbox((map) => images.map(map), ask);
  const cards = new CardReceiver(send, cardInbox);
  const seat = new PlayerSeat(editor, send, door ? door.id : rememberedSeat(code));
  const board = new MarkBoard(editor, seat.id);
  const marker = new PlayerMarker(editor, board, send, seat.id, () => seat.me?.name ?? '');
  // Quem já tinha pedido e recarregou a página não precisa pedir de novo.
  if (door && recall(askedKey) && name) door.knock(name);

  const offDice = dice?.addSender((roll) => send({ type: 'roll', roll }));
  const offName = dice?.subscribe(() => {
    if (dice.name === name) return;
    name = dice.name;
    seat.join(name);
  });
  const again = () => { if (door) door.retry(); else hello(); };
  void openRoomChannel<Wire | RoomMessage>(roomPub ? topicOf(roomPub) : code, 'player', seat.id).then((c) => {
    if (closed) { c.close(); return; }
    ch = c;
    c.onMessage((m) => { if (door) door.receive(m as Wire); else receive(m as RoomMessage); });
    c.onStatus((s) => { onStatus?.(s); if (s === 'online') again(); });
    // Quando o mestre entra depois do jogador, a presença avisa e pedimos o mapa de novo.
    c.onPeers(again);
  }).catch(() => onStatus?.('error'));
  return { seat, marker, door, stop: () => { closed = true; maps.stop(); images.stop(); cards.reset(); marker.stop(); board.stop(); offDice?.(); offName?.(); offDoor?.(); seat.stop(); ch?.close(); } };
}
