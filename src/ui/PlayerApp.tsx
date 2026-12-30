import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { parseMap } from '../core/doc/serialize';
import { Editor } from '../editor/Editor';
import { listenToGm, ROOM_QUERY } from '../editor/playerSync';
import { joinRoom, type JoinedRoom } from '../online/room';
import { validRoomCode } from '../online/protocol';
import { CardInbox } from '../online/cards';
import { RevealScreen } from './cards/RevealScreen';
import { MapView } from '../render/MapView';
import { DiceTable } from '../table/DiceTable';
import type { PlayerSeat } from '../online/seats';
import type { GuestDoor } from '../online/door';
import { MarkBoard, type PlayerMarker } from '../online/marks';
import { MarkTools } from './table/MarkTools';
import { JoinCard } from './table/JoinCard';
import { useAmbience } from '../audio/useAmbience';
import { PlayerSound } from './SoundPanel';
import { currentLayout } from './layout';
import { useWakeLock } from './wakeLock';
import { DiceFlash, TableDock, type DockTab } from './table/TableDock';

const noSubscribe = () => () => {};
const zero = () => 0;

/**
 * Janela dos jogadores: mostra o mapa que o mestre está editando, com a névoa
 * opaca e sem ferramentas. Pensada para um segundo monitor ou TV.
 */
export function PlayerApp() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [editor] = useState(() => new Editor());
  const [connected, setConnected] = useState(false);
  const [room] = useState(() => new URLSearchParams(location.search).get(ROOM_QUERY));
  const [status, setStatus] = useState<'connecting' | 'online' | 'error'>('connecting');
  const [dice] = useState(() => new DiceTable('jogador'));
  const [cards] = useState(() => new CardInbox());
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const viewRef = useRef<MapView | null>(null);
  // Sala online: o painel começa aberto (cada jogador rola do próprio aparelho).
  // Janela no mesmo navegador (TV, 2º monitor): começa fechado e mostra as rolagens do mestre em 3D.
  const [dock, setDock] = useState<DockTab | null>(room !== null ? 'personagem' : null);
  const [seat, setSeat] = useState<PlayerSeat | null>(null);
  const [marker, setMarker] = useState<PlayerMarker | null>(null);
  const [door, setDoor] = useState<GuestDoor | null>(null);
  useSyncExternalStore(door?.subscribe ?? noSubscribe, door?.getVersion ?? zero);
  const outside = !!door && door.status !== 'in';
  const ambience = useAmbience(editor, room === null ? 'janela' : 'sala', connected && !outside);
  // Na sala online, a tela do celular não apaga no meio da sessão.
  useWakeLock(room !== null && connected && !outside);
  // Removido pelo mestre: o mapa sai da tela.
  useEffect(() => {
    if (!outside) return;
    setConnected(false);
    editor.loadDocument(new Editor().doc);
    cards.reset();
  }, [outside, editor, cards]);

  useEffect(() => {
    document.title = 'Atlas Board · Jogadores';
    const view = new MapView(editor, {}, 'player');
    viewRef.current = view;
    void view.mount(hostRef.current!);
    (window as unknown as { atlas?: unknown }).atlas = { editor, view };
    let joined: JoinedRoom | null = null;
    const onMap = (map: Parameters<typeof parseMap>[0]) => {
      try {
        const doc = parseMap(map);
        if (joined) joined.seat.loadMap(doc); else editor.loadDocument(doc);
        setConnected(true);
      } catch {
        // Mensagem inválida: mantém o mapa atual.
      }
    };
    // Sala online (link do mestre) ou janela no mesmo navegador.
    const onView = (rect: Parameters<MapView['showRect']>[0]) => view.showRect(rect);
    let stop = () => {};
    if (room === null) {
      const board = new MarkBoard(editor);
      const off = listenToGm(onMap, onView, dice, board, cards);
      stop = () => { off(); board.stop(); };
    }
    else if (validRoomCode(room)) {
      joined = joinRoom(editor, room, onMap, onView, setStatus, dice, cards);
      stop = joined.stop;
      view.mover = joined.seat;
      view.marker = joined.marker;
      setMarker(joined.marker);
      setSeat(joined.seat);
      setDoor(joined.door);
    } else setStatus('error');
    return () => {
      stop();
      view.destroy();
      viewRef.current = null;
    };
  }, [editor, room, dice, cards]);

  return (
    <div className="player-app">
      <main className="stage" ref={hostRef} />
      {outside ? null : dock ? (
        <TableDock editor={editor} docVersion={state.docVersion} dice={dice} gm={false} tab={dock} onTab={setDock} onClose={() => setDock(null)}
          onFocus={(t) => (dock === 'personagem' || dock === 'ficha' ? viewRef.current?.goToToken(t) : viewRef.current?.centerOn(t))} seat={seat}
          // No celular o painel cobre o mapa: sai da frente depois da escolha.
          onChosen={(t) => { viewRef.current?.goToToken(t); if (currentLayout() === 'phone') setDock(null); }} />
      ) : (
        connected && (
          <>
            <button className="dock-open" onClick={() => setDock(seat ? 'personagem' : 'dados')}>🎲 Mesa</button>
            {seat && <SheetButton seat={seat} onOpen={() => setDock('ficha')} />}
          </>
        )
      )}
      {seat && marker && connected && !outside && <MarkTools seat={seat} marker={marker} view={viewRef} />}
      {connected && !outside && <PlayerSound ambience={ambience} />}
      <DiceFlash dice={dice} />
      {!outside && <RevealScreen inbox={cards} />}
      {seat && connected && <SeatNotice seat={seat} />}
      {outside && <JoinCard door={door} dice={dice} offline={status === 'error'} />}
      {!connected && !outside && (
        <div className="player-wait" role="status">
          {room === null
            ? 'Aguardando o mapa do mestre. Deixe a janela do editor aberta neste navegador.'
            : status === 'error'
              ? 'Não foi possível entrar na sala. Confira o link com o mestre e a sua conexão.'
              : 'Entrando na sala do mestre…'}
        </div>
      )}
    </div>
  );
}

/** Atalho para a ficha, com o painel da mesa fechado. */
function SheetButton({ seat, onOpen }: { seat: PlayerSeat; onOpen: () => void }) {
  useSyncExternalStore(seat.subscribe, seat.getVersion);
  return seat.token?.sheet ? <button className="dock-open sheet-open" onClick={onOpen}>📜 Minha ficha</button> : null;
}

/** Avisos do movimento: esperando o mestre, recusado ou sem resposta. */
function SeatNotice({ seat }: { seat: PlayerSeat }) {
  useSyncExternalStore(seat.subscribe, seat.getVersion);
  const [closed, setClosed] = useState(0);
  const { notice } = seat;
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setClosed(notice.at), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);
  if (seat.waiting) return <div className="notice" role="status" data-testid="notice">Esperando o mestre permitir o movimento…</div>;
  if (!notice || notice.at === closed) return null;
  return <div className="notice error" role="alert" data-testid="notice">{notice.text}</div>;
}
