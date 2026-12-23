import { useSyncExternalStore } from 'react';
import type { HostedRoom } from '../../online/room';
import { MOVE_MODES } from '../../online/seats';

/** Dentro da janela Sala online: como os jogadores se movem e quem é quem. */
export function RoomPlayers({ room: { seats, door } }: { room: HostedRoom }) {
  useSyncExternalStore(seats.subscribe, seats.getVersion);
  const characters = seats.characters();
  return (
    <>
      <fieldset className="move-mode">
        <legend>Movimento dos jogadores</legend>
        <div className="segmented three">
          {MOVE_MODES.map((m) => (
            <button key={m.id} type="button" className={seats.mode === m.id ? 'active' : ''} aria-pressed={seats.mode === m.id} onClick={() => seats.setMode(m.id)}>{m.name}</button>
          ))}
        </div>
        <p className="help">{MOVE_MODES.find((m) => m.id === seats.mode)!.help}</p>
      </fieldset>
      {seats.seats.length > 0 && (
        <ul className="room-players" aria-label="Jogadores na sala">
          {seats.seats.map((s) => (
            <li key={s.id} data-testid="room-player">
              <span>{s.name}{!s.online && <small> (saiu)</small>}</span>
              <select aria-label={`Personagem de ${s.name}`} value={s.token ?? ''} onChange={(e) => seats.assign(s.id, e.target.value || null)}>
                <option value="">Sem personagem</option>
                {s.token && !characters.some((t) => t.id === s.token) && <option value={s.token}>Em outro mapa</option>}
                {characters.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
              <button type="button" onClick={() => door.remove(s.id)} aria-label={`Remover ${s.name} da sala`}>Remover</button>
            </li>
          ))}
        </ul>
      )}
      {!characters.length && <p className="help">Para um jogador ter o que mover, selecione um token e marque Personagem de jogador.</p>}
    </>
  );
}
