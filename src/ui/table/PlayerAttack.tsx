import { useEffect, useRef, useState } from 'react';
import type { MapDocument } from '../../core/doc/MapDocument';
import type { Token } from '../../core/doc/objects';
import type { Attack, TokenSheet } from '../../core/doc/tokenTemplates';
import { attackPool, attackTest } from '../../core/sheets/attack';
import { gapText, isNear, tokenGap } from '../../editor/combat';
import type { PlayerSeat } from '../../online/seats';
import { TokenThumb } from './InitiativePanel';
import '../combat/combat.css';

const SIDES = ['leste', 'sudeste', 'sul', 'sudoeste', 'oeste', 'noroeste', 'norte', 'nordeste'];
/** Para que lado do mapa está o alvo: distingue dois inimigos com o mesmo nome. */
const side = (from: Token, to: Token) => SIDES[(Math.round(Math.atan2(to.y - from.y, to.x - from.x) / (Math.PI / 4)) + 8) % 8];

/**
 * Tela do jogador: escolher o alvo de um ataque da própria ficha, o mais perto primeiro.
 * O mapa que chega aqui já vem sem quem ele não vê, e sem PV nem defesa dos inimigos.
 */
export function PlayerAttack({ token, attack, index, doc, seat, onClose }: {
  token: Token & { sheet: TokenSheet };
  attack: Attack;
  index: number;
  doc: MapDocument;
  seat: PlayerSeat;
  onClose: () => void;
}) {
  const area = !attack.roll;
  const [picked, setPicked] = useState<string[]>([]);
  const [half, setHalf] = useState<string[]>([]);
  const box = useRef<HTMLFieldSetElement>(null);
  const targets = doc.tokens.all().filter((t): t is Token & { sheet: TokenSheet } => !!t.sheet && t.id !== token.id)
    .map((t) => ({ t, gap: tokenGap(doc, token, t) })).sort((a, b) => a.gap - b.gap);
  const chosen = picked.filter((id) => targets.some(({ t }) => t.id === id));
  const key = chosen.join();
  // O traço no mapa mostra qual é o alvo.
  useEffect(() => { seat.aim(key ? key.split(',') : []); }, [seat, key]);
  useEffect(() => {
    box.current?.focus();
    box.current?.scrollIntoView({ block: 'nearest' });
    return () => seat.aim([]);
  }, [seat]);
  const go = () => { seat.attack(index, chosen, half.filter((id) => chosen.includes(id))); onClose(); };

  return (
    <fieldset className="player-attack" ref={box} tabIndex={-1} data-testid="player-attack"
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } }}>
      <legend>{area ? 'Escolha um ou mais alvos' : 'Escolha o alvo'}</legend>
      <p className="help">
        {attack.dmg && `Dano ${attack.dmg}${attackPool(attack) === 'san' ? ' na Sanidade' : ''}.`}
        {attack.onHit && ` Aplica ${attack.onHit.cond}${attack.onHit.rounds ? ` por ${attack.onHit.rounds} ${attack.onHit.rounds === 1 ? 'rodada' : 'rodadas'}` : ''}.`}
      </p>
      {targets.length === 0 ? <p className="help">Você não vê ninguém para atacar.</p> : (
        <ul className="target-list">
          {targets.map(({ t, gap }) => {
            const on = chosen.includes(t.id);
            const test = attackTest(token.sheet, attack, t.sheet, isNear(doc, token, t));
            return (
              <li key={t.id}>
                <label className={`target${on ? ' on' : ''}`}>
                  <input type={area ? 'checkbox' : 'radio'} name="player-target" checked={on}
                    onChange={() => setPicked(area ? (on ? chosen.filter((x) => x !== t.id) : [...chosen, t.id]) : [t.id])} />
                  <TokenThumb t={t} />
                  <span className="target-info">
                    <strong>{t.name}</strong>
                    <small>{[gapText(doc, gap), `a ${side(token, t)}`, t.sheet.hp <= 0 && 'caído', ...(t.sheet.conds ?? [])].filter(Boolean).join(' · ')}</small>
                    {!!test?.why.length && <small className="fx-why">{test.why.join(', ')}</small>}
                  </span>
                </label>
                {area && on && (
                  <label className="fx-check">
                    <input type="checkbox" checked={half.includes(t.id)} aria-label={`Metade do dano em ${t.name}`}
                      onChange={(e) => setHalf(e.target.checked ? [...half, t.id] : half.filter((x) => x !== t.id))} />
                    Metade (passou na salvaguarda)
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="row-buttons">
        <button className="primary" disabled={!chosen.length} onClick={go}>{chosen.length > 1 ? `Atacar ${chosen.length} alvos` : 'Confirmar ataque'}</button>
        <button onClick={onClose}>Cancelar</button>
      </div>
    </fieldset>
  );
}
