import { useRef, useState, useSyncExternalStore } from 'react';
import { bonus, isValidExpression } from '../../core/dice/dice';
import type { MapDocument } from '../../core/doc/MapDocument';
import type { Token } from '../../core/doc/objects';
import { SYSTEMS, tokenTemplate, type TokenSheet } from '../../core/doc/tokenTemplates';
import { adjustRoll, condText, effectiveDef, effectiveMove, type RollKind } from '../../core/sheets/effects';
import { attrCheck, attrValue, dndMod, dndSkillBonus, initiativeExpr, profBonus, RULES, saveBonus, sheetSystem, skillCheck } from '../../core/sheets/systems';
import type { DiceTable } from '../../table/DiceTable';
import type { PlayerSeat, Strike } from '../../online/seats';
import { ConditionIcon } from '../ConditionIcon';
import { TokenThumb } from './InitiativePanel';
import { PlayerAttack } from './PlayerAttack';
import './playerSheet.css';

/**
 * Sala online, tela do jogador: a ficha do próprio personagem, só para leitura.
 * Quem edita é o mestre; cada teste rola direto nos dados da mesa, já com o efeito das condições,
 * e os ataques vão para o app do mestre, que rola e aplica.
 */
export function PlayerSheet({ token, doc, dice, seat }: { token: Token & { sheet: TokenSheet }; doc: MapDocument; dice: DiceTable; seat: PlayerSeat }) {
  useSyncExternalStore(dice.subscribe, dice.getVersion);
  const [last, setLast] = useState<{ what: string; id?: string; text: string; at: number } | null>(null);
  const [aiming, setAiming] = useState<number | null>(null);
  const aimButton = useRef<HTMLButtonElement | null>(null);
  const [allSkills, setAllSkills] = useState(false);

  const tpl = tokenTemplate(token.template);
  const sys = sheetSystem(token.sheet, tpl?.system);
  const s = { ...token.sheet, sys };
  const rules = RULES[sys];
  const dnd = sys === 'dnd';

  const roll = (expr: string, what: string) => {
    const r = dice.quick(expr, `${token.name} · ${what}`);
    setLast(typeof r === 'string' ? { what, text: r, at: Date.now() } : { what, id: r.id, text: String(r.total), at: Date.now() });
  };
  /** Botão que rola, com as condições ativas: o leitor de tela ouve o que ele rola e por quê, e o comando de voz acha o texto que está à vista. */
  const die = (base: string, what: string, text: string, kind?: RollKind, attr?: number) => {
    const { expr, why } = kind && isValidExpression(base) ? adjustRoll(s, base, { kind, attr }) : { expr: base, why: [] };
    const reason = why.length ? `, ${why.join(', ')}` : '';
    const named = text.startsWith(what);
    return (
      <button className={`roll-btn${why.length ? ' changed' : ''}`} disabled={!isValidExpression(expr)} onClick={() => roll(expr, what)}
        title={`Rolar ${expr}${reason}`}>
        <span aria-hidden="true">🎲</span> <span className="sr-only">{named ? 'Rolar ' : `Rolar ${what}: `}</span>{why.length ? `${named ? `${what} ` : ''}${short(expr, dnd)}` : text}
        <span className="sr-only">{reason}</span>
      </button>
    );
  };
  const closeAim = () => { setAiming(null); window.setTimeout(() => aimButton.current?.focus(), 0); };

  const def = effectiveDef(s), move = effectiveMove(s);
  const metres = (n: number) => `${n.toLocaleString('pt-BR')} m`;
  const strike = seat.strike?.token === token.id && seat.strike.at >= (last?.at ?? 0) ? seat.strike : null;
  const trained = rules.skills.filter((k) => s.skills?.[k.key]);
  const skills = allSkills || !trained.length ? [...trained, ...rules.skills.filter((k) => !trained.includes(k))] : trained;
  const attacks = s.attacks ?? [];

  return (
    <section className="player-sheet" aria-labelledby="player-sheet-name" data-testid="player-sheet">
      <header>
        <TokenThumb t={token} />
        <div>
          <h2 id="player-sheet-name">{token.name}</h2>
          <span>Nível {s.level ?? 1} · {SYSTEMS[sys].name}</span>
        </div>
      </header>

      <Bar label="PV" value={s.hp} max={s.hpMax} life />
      {!dnd && s.sanMax !== undefined && <Bar label="Sanidade" value={s.san ?? 0} max={s.sanMax} />}
      {!dnd && s.energyMax !== undefined && <Bar label="Energia" value={s.energy ?? 0} max={s.energyMax} />}

      <dl className="sheet-facts">
        <div><dt>{SYSTEMS[sys].def}</dt><dd>{def}{def !== s.def && <small>sem condições: {s.def}</small>}</dd></div>
        <div><dt>Desloc.</dt><dd>{metres(move)}{move !== s.move && <small>sem condições: {metres(s.move)}</small>}</dd></div>
        {dnd && <div><dt>Proficiência</dt><dd>+{profBonus(s)}</dd></div>}
      </dl>
      {die(initiativeExpr(s), 'Iniciativa', `Iniciativa ${initiativeExpr(s)}`, 'check', dnd ? 1 : 0)}

      {!!s.conds?.length && (
        <>
          <h3>Condições</h3>
          <ul className="sheet-conds" aria-label="Condições ativas">
            {s.conds.map((c) => {
              const left = s.condInfo?.[c]?.rounds;
              return (
                <li key={c}>
                  <strong><ConditionIcon name={c} />{c}{left ? ` (${left} ${left === 1 ? 'rodada' : 'rodadas'})` : ''}</strong>
                  <span>{condText(s, c)}</span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {attacks.length > 0 && (
        <>
          <h3>Ataques</h3>
          <ul className="sheet-attacks">
            {attacks.map((a, i) => {
              const name = a.name || 'Ataque';
              return (
                <li key={i}>
                  <strong>{name}</strong>
                  {seat.canAttack && (a.dmg || a.onHit) && (
                    <button className="primary" aria-expanded={aiming === i} aria-label={`Atacar um alvo com ${name}`} disabled={seat.strike?.status === 'sent'}
                      onClick={(e) => { aimButton.current = e.currentTarget; setAiming(aiming === i ? null : i); }}>⚔ Atacar</button>
                  )}
                  {aiming === i && seat.canAttack && <PlayerAttack key={i} token={token} attack={a} index={i} doc={doc} seat={seat} onClose={closeAim} />}
                  <div>
                    {a.roll && die(a.roll, name, a.roll, 'attack')}
                    {a.dmg && die(a.dmg, `Dano · ${name}`, `Dano ${a.dmg}`)}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <h3>Atributos</h3>
      <ul className="sheet-attrs">
        {rules.attrs.map((a, i) => {
          const v = attrValue(s, i);
          return (
            <li key={a.key} title={a.name}>
              <span className="attr-short" aria-hidden="true">{a.short}</span>
              <b><span className="sr-only">{a.name}: </span>{v}</b>
              {die(attrCheck(s, i), a.name, dnd ? bonus(dndMod(v)) || '+0' : short(attrCheck(s, i)), 'check', i)}
            </li>
          );
        })}
      </ul>

      {dnd && (
        <>
          <h3>Salvaguardas</h3>
          <ul className="sheet-lines two">
            {rules.attrs.map((a, i) => (
              <li key={a.key} className={s.saves?.includes(i) ? 'trained' : ''}>
                <span title={a.name}>{a.short}</span>
                {die(`1d20${bonus(saveBonus(s, i))}`, `Salvaguarda de ${a.name}`, bonus(saveBonus(s, i)) || '+0', 'save', i)}
              </li>
            ))}
          </ul>
        </>
      )}

      <h3>Perícias</h3>
      <ul className="sheet-lines">
        {skills.map((k) => (
          <li key={k.key} className={trained.includes(k) ? 'trained' : ''}>
            <span>{k.name} <small>{rules.attrs[k.attr].short}</small></span>
            {die(skillCheck(s, k), k.name, dnd ? bonus(dndSkillBonus(s, k)) || '+0' : short(skillCheck(s, k)), 'check', k.attr)}
          </li>
        ))}
      </ul>
      {trained.length > 0 && (
        <button aria-expanded={allSkills} onClick={() => setAllSkills(!allSkills)}>{allSkills ? 'Mostrar só as treinadas' : 'Mostrar todas as perícias'}</button>
      )}

      <p className="help">Só o mestre muda a ficha.</p>
      {/* O total só aparece depois que o dado 3D para. */}
      <p className="sheet-last" role="status" data-testid="sheet-last">
        {strike ? <StrikeResult strike={strike} dice={dice} /> : last && !(last.id && dice.isRolling(last.id)) && <>{last.what}: <b>{last.text}</b></>}
      </p>
    </section>
  );
}

/** Teste sem a notação: 2d20kl1+5 → 2d20↓+5 (fica o menor). O maior é o normal no horror; no D&D é vantagem (↑). */
const short = (expr: string, dnd = false) => expr.replace('d20kl1', 'd20↓').replace('d20kh1', dnd ? 'd20↑' : 'd20');

/** O que o mestre respondeu ao ataque, com as rolagens que ele fez em nome do jogador. */
function StrikeResult({ strike: s, dice }: { strike: Strike; dice: DiceTable }) {
  if (s.status === 'error') return <>{s.what}: {s.error}</>;
  if (s.status === 'sent' || s.rolls.some(dice.isRolling)) return <>{s.what}: rolando…</>;
  const lines = s.rolls.flatMap((id) => dice.log.get(id) ?? []).map((r) => `${r.rotulo}: ${r.total}${r.nota ? `, ${r.nota}` : ''}.`);
  return <>{lines.length ? lines.map((l) => <span key={l}>{l} </span>) : `${s.what}: ataque feito. `}{s.wait && 'O mestre vai confirmar o dano.'}</>;
}

function Bar({ label, value, max, life }: { label: string; value: number; max: number; life?: boolean }) {
  const k = Math.max(0, Math.min(1, value / Math.max(1, max)));
  // O estado vai também em texto: não depende da cor.
  const state = !life ? '' : value <= 0 ? 'Caído' : k < 0.25 ? 'Crítico' : k < 0.5 ? 'Ferido' : '';
  return (
    <div className={`sheet-bar${life ? ' life' : ''}${state ? ' low' : ''}`}>
      <span>{label}{state && <em>{state}</em>}</span>
      <b>{value} / {max}</b>
      <div aria-hidden="true"><i style={{ width: `${k * 100}%` }} /></div>
    </div>
  );
}
