import { useState, useSyncExternalStore } from 'react';
import type { PlayerSeat } from '../../online/seats';
import type { DiceTable } from '../../table/DiceTable';
import type { Token } from '../../core/doc/objects';
import { TokenThumb } from './InitiativePanel';

/** Sala online, tela do jogador: diz quem é, escolhe o personagem e aprende a movê-lo. */
export function CharacterPanel({ seat, dice, onFocus, onChosen, onSheet }: {
  seat: PlayerSeat;
  dice: DiceTable;
  onFocus?: (t: Token) => void;
  onChosen?: (t: Token) => void;
  onSheet?: () => void;
}) {
  useSyncExternalStore(seat.subscribe, seat.getVersion);
  const [name, setName] = useState(dice.name);
  const mine = seat.token;
  const list = seat.characters();

  return (
    <div className="character-panel" data-testid="character-panel">
      <label className="dice-name">
        <span>Seu nome</span>
        <input
          value={name}
          maxLength={24}
          placeholder="Ex.: Aragorn"
          onChange={(e) => setName(e.target.value)}
          onBlur={() => dice.setName(name)}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        />
      </label>
      {mine ? (
        <>
          <h3>Seu personagem</h3>
          <div className="character-mine">
            <TokenThumb t={mine} />
            <strong>{mine.name}</strong>
            <button onClick={() => onFocus?.(mine)}>Ver no mapa</button>
          </div>
          {mine.sheet && <button className="primary" onClick={onSheet}>Minha ficha</button>}
          <p className="help">
            {seat.mode === 'travado'
              ? 'O mestre bloqueou o movimento por enquanto.'
              : 'Arraste o seu token no mapa ou use as setas do teclado. Paredes, portas fechadas e a névoa barram o caminho.'}
          </p>
          {seat.mode === 'aprovar' && <p className="help">O mestre confirma cada movimento.</p>}
          <button onClick={() => seat.claim(null)}>Trocar de personagem</button>
        </>
      ) : (
        <>
          <h3>Quem é você?</h3>
          {seat.me?.token && <p className="help">O seu personagem não está neste mapa.</p>}
          {!list.length && <p className="help">Ainda não há personagens de jogador neste mapa. Peça ao mestre para pôr o seu.</p>}
          <ul className="character-list">
            {list.map(({ token, owner }) => (
              <li key={token.id}>
                <button disabled={!!owner || !seat.me} onClick={() => { dice.setName(name); seat.claim(token.id); onChosen?.(token); }}>
                  <TokenThumb t={token} />
                  <span>{token.name}</span>
                  {owner && <small>com {owner.name}</small>}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
