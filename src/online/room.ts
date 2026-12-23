import type { MapFile } from '../core/doc/serialize';
import type { Editor } from '../editor/Editor';
import type { ViewRect } from '../editor/playerSync';
import { ChunkAssembler, forPlayers, newRoomCode, toChunks, validRoomCode, type RoomMessage } from './protocol';
import { openRoomChannel, type RoomChannel } from './transport';
import type { DiceTable } from '../table/DiceTable';
import { PlayerSeat, SeatTable } from './seats';

const SEND_DELAY_MS = 400;

export interface HostedRoom {
  code: string;
  /** Jogadores, personagens e pedidos de movimento. */
  seats: SeatTable;
  showView(rect: ViewRect): void;
  stop(): void;
}

/** Mestre: abre a sala e manda o mapa (sem notas) a cada edição e para quem entra. */
export async function hostRoom(
  editor: Editor,
  code: string,
  events: { onPeers?: (n: number) => void; onStatus?: (s: 'connecting' | 'online' | 'error') => void } = {},
  dice?: DiceTable,
): Promise<HostedRoom> {
  const ch: RoomChannel = await openRoomChannel(code, 'gm');
  let version = Date.now();
  let timer = 0;
  let lastView: ViewRect | null = null;
  let lastMap = editor.playerDoc.id;
  const seats = new SeatTable(editor, (m) => ch.send(m));
  const send = () => {
    timer = 0;
    version += 1;
    const doc = editor.playerDoc;
    // Mapa novo (passagem): o enquadramento antigo não vale mais.
    if (doc.id !== lastMap) { lastMap = doc.id; lastView = null; }
    for (const m of toChunks(JSON.stringify(forPlayers(doc)), version)) ch.send(m);
    if (lastView) ch.send({ type: 'view', rect: lastView });
  };
  const schedule = () => { if (!timer) timer = window.setTimeout(send, SEND_DELAY_MS); };
  ch.onMessage((m) => {
    if (m?.type === 'hello') {
      schedule();
      if (dice) ch.send({ type: 'rolls', list: dice.log.publicHistory() });
    } else if (m?.type === 'roll') dice?.receive(m.roll);
    else seats.receive(m);
  });
  const offDice = dice?.addSender((roll) => ch.send({ type: 'roll', roll }));
  ch.onPeers((n, players) => { events.onPeers?.(n); seats.setOnline(players); });
  ch.onStatus((s) => { events.onStatus?.(s); if (s === 'online') schedule(); });
  const offChange = editor.onDocChange(() => { schedule(); seats.refresh(); });
  return {
    code,
    seats,
    showView: (rect) => { lastView = rect; lastMap = editor.playerDoc.id; ch.send({ type: 'view', rect }); },
    stop: () => { offDice?.(); offChange(); window.clearTimeout(timer); editor.setGuides([]); ch.close(); },
  };
}

export interface JoinedRoom {
  seat: PlayerSeat;
  stop(): void;
}

/** O id do jogador fica na aba: recarregar a página devolve o mesmo personagem. */
function rememberedSeat(code: string): string {
  const key = `atlas-board:lugar:${code}`;
  try {
    const saved = sessionStorage.getItem(key);
    if (validRoomCode(saved)) return saved;
    const id = newRoomCode();
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    return newRoomCode();
  }
}

/** Jogador: entra na sala, recebe o mapa e o enquadramento do mestre e pode mover o próprio personagem. */
export function joinRoom(
  editor: Editor,
  code: string,
  onMap: (map: MapFile) => void,
  onView: (rect: ViewRect) => void,
  onStatus?: (s: 'connecting' | 'online' | 'error') => void,
  dice?: DiceTable,
): JoinedRoom {
  let ch: RoomChannel | null = null;
  let closed = false;
  let offDice: (() => void) | undefined;
  let offName: (() => void) | undefined;
  const asm = new ChunkAssembler();
  const seat = new PlayerSeat(editor, (m) => ch?.send(m), rememberedSeat(code));
  let name = dice?.name ?? '';
  const hello = () => { ch?.send({ type: 'hello' }); seat.join(name); };
  void openRoomChannel(code, 'player', seat.id).then((c) => {
    if (closed) { c.close(); return; }
    ch = c;
    c.onMessage((m: RoomMessage) => {
      if (m?.type === 'chunk') {
        const json = asm.push(m);
        if (json) { try { onMap(JSON.parse(json)); } catch { /* mapa inválido: ignora */ } }
      } else if (m?.type === 'view' && m.rect) onView(m.rect);
      else if (m?.type === 'roll') dice?.receive(m.roll);
      else if (m?.type === 'rolls') dice?.receiveHistory(m.list);
      else seat.receive(m);
    });
    offDice = dice?.addSender((roll) => c.send({ type: 'roll', roll }));
    offName = dice?.subscribe(() => {
      if (dice.name === name) return;
      name = dice.name;
      seat.join(name);
    });
    c.onStatus((s) => { onStatus?.(s); if (s === 'online') hello(); });
    // Quando o mestre entra depois do jogador, a presença avisa e pedimos o mapa de novo.
    c.onPeers(hello);
  }).catch(() => onStatus?.('error'));
  return { seat, stop: () => { closed = true; offDice?.(); offName?.(); seat.stop(); ch?.close(); } };
}
