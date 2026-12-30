import { useState, useSyncExternalStore } from 'react';
import { bonus, isValidExpression } from '../../core/dice/dice';
import type { Token } from '../../core/doc/objects';
import { SYSTEMS, tokenTemplate, type TokenSheet } from '../../core/doc/tokenTemplates';
import { attrCheck, attrValue, dndMod, dndSkillBonus, initiativeExpr, profBonus, RULES, saveBonus, sheetSystem, skillCheck } from '../../core/sheets/systems';
import type { DiceTable } from '../../table/DiceTable';
import { TokenThumb } from './InitiativePanel';
import './playerSheet.css';

/**
 * Sala online, tela do jogador: a ficha do próprio personagem, só para leitura.
 * Quem edita é o mestre; cada teste rola direto nos dados da mesa.
 */
export function PlayerSheet({ token, dice }: { token: Token & { sheet: TokenSheet }; dice: DiceTable }) {
  useSyncExternalStore(dice.subscribe, dice.getVersion);
  const [last, setLast] = useState<{ what: string; id?: string; text: string } | null>(null);
  const [allSkills, setAllSkills] = useState(false);

  const tpl = tokenTemplate(token.template);
  const sys = sheetSystem(token.sheet, tpl?.system);
  const s = { ...token.sheet, sys };
  const rules = RULES[sys];
  const dnd = sys === 'dnd';

  const roll = (expr: string, what: string) => {
    const r = dice.quick(expr, `${token.name} · ${what}`);
    setLast(typeof r === 'string' ? { what, text: r } : { what, id: r.id, text: String(r.total) });
  };
  /** Botão que rola: o leitor de tela ouve o que ele rola, e o comando de voz acha o texto que está à vista. */
  const die = (expr: string, what: string, text: string) => (
    <button className="roll-btn" disabled={!isValidExpression(expr)} onClick={() => roll(expr, what)} title={`Rolar ${expr}`}>
      <span aria-hidden="true">🎲</span> <span className="sr-only">{text.startsWith(what) ? 'Rolar ' : `Rolar ${what}: `}</span>{text}
    </button>
  );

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
        <div><dt>{SYSTEMS[sys].def}</dt><dd>{s.def}</dd></div>
        <div><dt>Desloc.</dt><dd>{String(s.move).replace('.', ',')} m</dd></div>
        {dnd && <div><dt>Proficiência</dt><dd>+{profBonus(s)}</dd></div>}
      </dl>
      {die(initiativeExpr(s), 'Iniciativa', `Iniciativa ${initiativeExpr(s)}`)}

      {!!s.conds?.length && (
        <>
          <h3>Condições</h3>
          <ul className="cond-list" aria-label="Condições ativas">
            {s.conds.map((c) => <li key={c} className="cond-chip on">{c}</li>)}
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
                  <div>
                    {a.roll && die(a.roll, name, a.roll)}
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
              {die(attrCheck(s, i), a.name, dnd ? bonus(dndMod(v)) || '+0' : short(attrCheck(s, i)))}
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
                {die(`1d20${bonus(saveBonus(s, i))}`, `Salvaguarda de ${a.name}`, bonus(saveBonus(s, i)) || '+0')}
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
            {die(skillCheck(s, k), k.name, dnd ? bonus(dndSkillBonus(s, k)) || '+0' : short(skillCheck(s, k)))}
          </li>
        ))}
      </ul>
      {trained.length > 0 && (
        <button aria-expanded={allSkills} onClick={() => setAllSkills(!allSkills)}>{allSkills ? 'Mostrar só as treinadas' : 'Mostrar todas as perícias'}</button>
      )}

      <p className="help">Só o mestre muda a ficha.</p>
      {/* O total só aparece depois que o dado 3D para. */}
      <p className="sheet-last" role="status" data-testid="sheet-last">
        {last && !(last.id && dice.isRolling(last.id)) && <>{last.what}: <b>{last.text}</b></>}
      </p>
    </section>
  );
}

/** Teste de horror sem a notação: 3d20kh1+5 → 3d20+5; o de atributo 0 fica o menor (↓). */
const short = (expr: string) => expr.replace('d20kl1', 'd20↓').replace('d20kh1', 'd20');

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
