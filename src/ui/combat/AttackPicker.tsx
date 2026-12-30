import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { attackPool, attackTest } from '../../core/sheets/attack';
import { effectiveDef } from '../../core/sheets/effects';
import { sheetSystem } from '../../core/sheets/systems';
import { SYSTEMS } from '../../core/doc/tokenTemplates';
import type { Token } from '../../core/doc/objects';
import { isNear, tokenGap, type CombatDesk } from '../../editor/combat';
import type { Editor } from '../../editor/Editor';
import { TokenThumb } from '../table/InitiativePanel';

export interface AttackChoice { attackerId: string; attack: number }

/**
 * Escolher o alvo de um ataque: na lista (mais perto primeiro) ou tocando num token do mapa.
 * Fica por cima do mapa sem tapá-lo; ataque sem teste aceita vários alvos.
 */
export function AttackPicker({ editor, desk, choice, onClose, notify }: {
  editor: Editor; desk: CombatDesk; choice: AttackChoice; onClose: () => void; notify: (text: string, error?: boolean) => void;
}) {
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const doc = editor.doc;
  const attacker = doc.tokens.get(choice.attackerId);
  const attack = attacker?.sheet?.attacks?.[choice.attack];
  const area = !!attack && !attack.roll;
  const [picked, setPicked] = useState<string[]>([]);
  const [half, setHalf] = useState<string[]>([]);
  const title = useRef<HTMLHeadingElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);

  // O toque no mapa chega como seleção: com quem ataca selecionado, a próxima seleção é o alvo.
  useEffect(() => { editor.selectToken(choice.attackerId); title.current?.focus(); }, [editor, choice.attackerId]);
  const selected = state.selection?.layer === 'tokens' ? state.selection.id : null;
  // O token que já estava selecionado ao abrir não é um alvo escolhido.
  const ready = useRef(false);
  useEffect(() => {
    if (selected === choice.attackerId) ready.current = true;
    if (!ready.current || !selected || selected === choice.attackerId || !editor.doc.tokens.get(selected)?.sheet) return;
    setPicked((p) => (area ? (p.includes(selected) ? p.filter((x) => x !== selected) : [...p, selected]) : [selected]));
    // Volta para quem ataca, para o mesmo token poder ser tocado de novo.
    editor.selectToken(choice.attackerId);
  }, [selected, area, editor, choice.attackerId]);

  const close = () => { onClose(); window.setTimeout(() => { if (opener.current?.isConnected) opener.current.focus(); }, 0); };
  const gone = !attacker?.sheet || !attack;
  useEffect(() => { if (gone) onClose(); }, [gone, onClose]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (gone) return null;

  const from = attacker.sheet!;
  const targets = doc.tokens.all().filter((t): t is Token & { sheet: NonNullable<Token['sheet']> } => !!t.sheet && t.id !== attacker.id)
    .map((t) => ({ t, gap: tokenGap(doc, attacker, t) })).sort((a, b) => a.gap - b.gap);
  const chosen = picked.filter((id) => targets.some(({ t }) => t.id === id));
  const go = () => {
    const error = desk.attack({ ...choice, targetIds: chosen, halfIds: half });
    if (error) notify(error, true); else close();
  };
  const metres = (gap: number) => (gap <= 0.6 ? 'ao lado' : `${(Math.round((gap + 1) * doc.options.cellMeters * 2) / 2).toLocaleString('pt-BR')} m`);

  return (
    <section className="attack-picker" role="dialog" aria-modal="false" aria-labelledby="attack-title" data-testid="attack-picker">
      <header>
        <h2 id="attack-title" tabIndex={-1} ref={title}>{attacker.name}: {attack.name || 'ataque'}</h2>
        <button className="icon" onClick={close} aria-label="Cancelar ataque">×</button>
      </header>
      <p className="help">
        {area ? 'Escolha um ou mais alvos, na lista ou no mapa.' : 'Escolha o alvo, na lista ou no mapa.'}
        {attack.dmg && ` Dano ${attack.dmg}${attackPool(attack) === 'san' ? ' na Sanidade' : ''}.`}
        {attack.onHit && ` Aplica ${attack.onHit.cond}${attack.onHit.rounds ? ` por ${attack.onHit.rounds} rodadas` : ''}.`}
      </p>
      {targets.length === 0 ? <p className="help">Nenhum outro token com ficha neste mapa.</p> : (
        <ul className="target-list">
          {targets.map(({ t, gap }) => {
            const test = attackTest(from, attack, t.sheet, isNear(doc, attacker, t));
            const on = chosen.includes(t.id);
            return (
              <li key={t.id}>
                <label className={`target${on ? ' on' : ''}`}>
                  <input type={area ? 'checkbox' : 'radio'} name="attack-target" checked={on}
                    onChange={() => setPicked(area ? (on ? chosen.filter((x) => x !== t.id) : [...chosen, t.id]) : [t.id])} />
                  <TokenThumb t={t} />
                  <span className="target-info">
                    <strong>{t.name}</strong>
                    <small>
                      {metres(gap)} · PV {t.sheet.hp}/{t.sheet.hpMax}
                      {test && ` · ${SYSTEMS[sheetSystem(t.sheet)].def} ${effectiveDef(t.sheet)} · ${test.expr}`}
                    </small>
                    {test && test.why.length > 0 && <small className="fx-why">{test.why.join(', ')}</small>}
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
        <button className="primary" disabled={!chosen.length} onClick={go}>{chosen.length > 1 ? `Atacar ${chosen.length} alvos` : 'Atacar'}</button>
        <button onClick={close}>Cancelar</button>
      </div>
    </section>
  );
}
