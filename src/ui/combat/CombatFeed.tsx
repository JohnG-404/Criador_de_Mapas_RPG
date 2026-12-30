import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import type { CombatDesk, CombatEntry, PendingHit } from '../../editor/combat';

const SHOW_MS = 9000;

/** Por cima do mapa: danos esperando o mestre e o resultado mais recente, com "Desfazer". */
export function CombatFeed({ desk }: { desk: CombatDesk }) {
  useSyncExternalStore(desk.subscribe, desk.getVersion);
  const last = desk.log.at(-1);
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  // Resultados que apareceram juntos (ataque em área, efeitos da vez) ficam juntos na tela.
  const seen = useRef(last?.id ?? 0);
  const fresh = desk.log.filter((e) => e.id > seen.current).slice(-4);
  useEffect(() => {
    if (!last || last.id <= seen.current) return;
    const t = window.setTimeout(() => { seen.current = last.id; redraw(); }, SHOW_MS);
    return () => window.clearTimeout(t);
  }, [last]);
  return (
    <>
      <div role="region" aria-label="Danos para confirmar">
        {desk.pending.map((p) => <PendingCard key={p.id} p={p} desk={desk} />)}
      </div>
      <div role="status" aria-label="Resultado do combate">
        {fresh.map((e) => (
          <div className="move-request combat-result" key={e.id} data-testid="combat-result">
            <span>{e.text}</span>
            <UndoButton desk={desk} entry={e} />
          </div>
        ))}
        {fresh.length > 0 && <button className="combat-dismiss" onClick={() => { seen.current = last!.id; redraw(); }}>Fechar aviso</button>}
      </div>
    </>
  );
}

function UndoButton({ desk, entry }: { desk: CombatDesk; entry: CombatEntry }) {
  if (!entry.changes.length) return null;
  return desk.isUndone(entry)
    ? <em>Desfeito</em>
    : <button onClick={() => desk.undo(entry.id)} aria-label={`Desfazer: ${entry.text}`}>Desfazer</button>;
}

function PendingCard({ p, desk }: { p: PendingHit; desk: CombatDesk }) {
  const [v, setV] = useState(String(p.amount));
  const n = Math.max(0, Math.round(Number(v)) || 0);
  return (
    <div className="move-request combat-pending" data-testid="pending-hit">
      <span>
        {p.text}{p.cond && <> Aplica <strong>{p.cond.name}</strong>{p.cond.rounds ? ` (${p.cond.rounds} rodadas)` : ''}.</>}
      </span>
      <label>{p.pool === 'hp' ? 'Dano' : 'Sanidade'} <input type="number" min={0} value={v} aria-label={`Dano em ${p.name}`} onChange={(e) => setV(e.target.value)} /></label>
      <button className="primary" onClick={() => desk.confirm(p.id, n)} aria-label={`Aplicar em ${p.name}`}>Aplicar</button>
      <button onClick={() => desk.confirm(p.id, Math.floor(n / 2))} aria-label={`Aplicar metade em ${p.name}`}>Metade</button>
      <button onClick={() => desk.ignore(p.id)} aria-label={`Ignorar o dano em ${p.name}`}>Ignorar</button>
    </div>
  );
}

/** Registro do combate no painel da iniciativa, do mais recente para o mais antigo. */
export function CombatLog({ desk }: { desk: CombatDesk }) {
  useSyncExternalStore(desk.subscribe, desk.getVersion);
  if (!desk.log.length) return null;
  return (
    <details className="combat-log">
      <summary>Registro do combate ({desk.log.length})</summary>
      <ol>
        {[...desk.log].reverse().map((e) => <li key={e.id} className={desk.isUndone(e) ? 'undone' : ''}><span>{e.text}</span><UndoButton desk={desk} entry={e} /></li>)}
      </ol>
    </details>
  );
}
