import { useEffect, useRef, useState } from 'react';
import { isValidExpression } from '../../core/dice/dice';
import { cleanCustomCond, MAX_CUSTOM_CONDS, type CustomCond, type TokenSheet, type TokenSystem } from '../../core/doc/tokenTemplates';
import { addCond, condText, describeRule, knownConds, MAX_EXHAUSTION, removeCond, setCondLevel, setCondRounds } from '../../core/sheets/effects';
import { sheetSystem } from '../../core/sheets/systems';
import { ConditionIcon } from '../ConditionIcon';

/**
 * Condições da ficha: as ativas com o que fazem, as rodadas que faltam e o botão de tirar;
 * as outras do sistema para ligar; e o formulário de efeito próprio.
 */
export function Conditions({ sheet, onChange }: { sheet: TokenSheet; onChange: (patch: Partial<TokenSheet>) => void }) {
  const [creating, setCreating] = useState(false);
  const apply = (s: TokenSheet) => onChange({ conds: s.conds, condInfo: s.condInfo, customConds: s.customConds });
  const on = sheet.conds ?? [];
  const own = new Set(sheet.customConds?.map((c) => c.name));
  return (
    <>
      {on.length > 0 && (
        <ul className="fx-list" aria-label="Efeitos ativos" data-testid="active-effects">
          {on.map((c) => (
            <li key={c}>
              <span className="fx-text"><ConditionIcon name={c} /><strong>{c}</strong> {condText(sheet, c)}</span>
              {c === 'Exausto' && sheetSystem(sheet) === 'dnd' && (
                <label className="fx-num">Nível
                  <input type="number" min={1} max={MAX_EXHAUSTION} value={sheet.condInfo?.Exausto?.level ?? 1} aria-label="Nível de Exausto"
                    onChange={(e) => apply(setCondLevel(sheet, c, Math.max(1, Math.min(MAX_EXHAUSTION, Number(e.target.value) || 1))))} />
                </label>
              )}
              <label className="fx-num">Rodadas
                <input type="number" min={1} max={99} placeholder="∞" value={sheet.condInfo?.[c]?.rounds ?? ''} aria-label={`Rodadas de ${c} (vazio = até tirar)`}
                  onChange={(e) => { const n = Math.floor(Number(e.target.value)); apply(setCondRounds(sheet, c, n > 0 ? Math.min(99, n) : undefined)); }} />
              </label>
              <button className="icon" onClick={() => apply(removeCond(sheet, c))} aria-label={`Tirar o efeito ${c}`} title="Tirar">×</button>
            </li>
          ))}
        </ul>
      )}
      <div className="cond-list">
        {knownConds(sheet).map((c) => {
          const active = on.includes(c);
          return (
            <button key={c} className={`cond-chip${active ? ' on' : ''}`} aria-pressed={active} title={condText(sheet, c)}
              onClick={() => apply(active ? removeCond(sheet, c) : addCond(sheet, c))}><ConditionIcon name={c} />{c}</button>
          );
        })}
        {!creating && own.size < MAX_CUSTOM_CONDS && <button className="cond-chip cond-new" onClick={() => setCreating(true)}>+ Efeito próprio</button>}
      </div>
      {creating && (
        <CustomForm
          sys={sheetSystem(sheet)}
          taken={knownConds(sheet)}
          onCancel={() => setCreating(false)}
          onSave={(rule, rounds) => {
            apply(addCond({ ...sheet, customConds: [...(sheet.customConds ?? []), rule] }, rule.name, rounds));
            setCreating(false);
          }}
        />
      )}
      {own.size > 0 && (
        <p className="help">
          Criados nesta ficha:{' '}
          {[...own].map((c) => (
            <button key={c} className="fx-forget" title="Apagar da ficha" aria-label={`Apagar o efeito próprio ${c}`}
              onClick={() => { const s = removeCond(sheet, c); apply({ ...s, customConds: s.customConds?.filter((x) => x.name !== c) }); }}>{c} ×</button>
          ))}
        </p>
      )}
    </>
  );
}

function CustomForm({ sys, taken, onSave, onCancel }: { sys: TokenSystem; taken: string[]; onSave: (c: CustomCond, rounds?: number) => void; onCancel: () => void }) {
  const [f, setF] = useState({ name: '', dice: 0, foes: 0, bonus: 0, def: 0, move: 1, dot: '', dotSan: false, skip: false, rounds: 0 });
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => { form.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const put = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  const dot = f.dot.trim();
  const rule = cleanCustomCond({ ...f, text: '', checks: f.dice, attacks: f.dice, saves: f.dice, dot: dot || undefined });
  const badDot = !!dot && !isValidExpression(dot);
  const repeated = !!rule && taken.includes(rule.name);
  const dnd = sys === 'dnd';
  // D&D só tem vantagem ou desvantagem; no horror, conta quantos d20 entram ou saem.
  const steps = dnd ? [0, 1, -1] : [0, 1, 2, -1, -2];
  const diceName = (n: number) => (n === 0 ? 'Não muda' : dnd ? (n > 0 ? 'Vantagem' : 'Desvantagem') : `${n > 0 ? '+' : '−'}${Math.abs(n)} ${Math.abs(n) === 1 ? 'dado' : 'dados'}`);
  const pick = (label: string, value: number, onChange: (n: number) => void) => (
    <label className="mini">{label}
      <select value={value} onChange={(e) => onChange(Number(e.target.value))}>{steps.map((n) => <option key={n} value={n}>{diceName(n)}</option>)}</select>
    </label>
  );
  const num = (label: string, value: number, onChange: (n: number) => void) => (
    <label className="mini">{label}<input type="number" min={-20} max={20} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} /></label>
  );
  return (
    <form ref={form} className="fx-form" aria-label="Novo efeito" onSubmit={(e) => { e.preventDefault(); if (rule && !badDot && !repeated) onSave(rule, f.rounds > 0 ? Math.min(99, f.rounds) : undefined); }}>
      <label className="mini wide">Nome do efeito<input value={f.name} maxLength={24} autoFocus placeholder="Ex.: Maldição da bruxa" onChange={(e) => put({ name: e.target.value })} /></label>
      {pick('Nas rolagens dele', f.dice, (dice) => put({ dice }))}
      {pick('Para quem o ataca', f.foes, (foes) => put({ foes }))}
      {num('Bônus nas rolagens', f.bonus, (bonus) => put({ bonus }))}
      {num(dnd ? 'Bônus na CA' : 'Bônus na Defesa', f.def, (def) => put({ def }))}
      <label className="mini">Deslocamento
        <select value={f.move} onChange={(e) => put({ move: Number(e.target.value) })}><option value={1}>Não muda</option><option value={0.5}>Metade</option><option value={0}>Parado</option></select>
      </label>
      <label className="mini">Rodadas (0 = até tirar)<input type="number" min={0} max={99} value={f.rounds} onChange={(e) => put({ rounds: Math.max(0, Math.floor(Number(e.target.value)) || 0) })} /></label>
      <label className="mini">Dano por rodada<input value={f.dot} maxLength={40} placeholder="Ex.: 1d4" className={badDot ? 'bad' : ''} aria-invalid={badDot} onChange={(e) => put({ dot: e.target.value })} /></label>
      {!dnd && <label className="fx-check"><input type="checkbox" checked={f.dotSan} onChange={(e) => put({ dotSan: e.target.checked })} />O dano é na Sanidade</label>}
      <label className="fx-check"><input type="checkbox" checked={f.skip} onChange={(e) => put({ skip: e.target.checked })} />Perde a vez</label>
      <p className="help wide" role="status">
        {badDot ? 'Dano por rodada inválido. Use algo como 1d4 ou 2d6+1.' : repeated ? 'Já existe um efeito com esse nome.' : rule ? describeRule(rule, sys) : 'Dê um nome ao efeito.'}
      </p>
      <div className="row-buttons wide">
        <button type="submit" className="primary" disabled={!rule || badDot || repeated}>Criar e aplicar</button>
        <button type="button" onClick={onCancel}>Cancelar</button>
      </div>
    </form>
  );
}

