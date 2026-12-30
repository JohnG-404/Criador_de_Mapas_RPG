/** O que acontece quando a vez passa: condições que acabam, dano por rodada e quem perde a vez. */
import { rollExpression } from '../dice/dice';
import { nextTurn, type Initiative } from '../doc/initiative';
import type { Token } from '../doc/objects';
import type { TokenSheet } from '../doc/tokenTemplates';
import { changePool, losesTurn, tickConds, turnDamage, type Pool } from './effects';
import { sheetSystem } from './systems';

export type TurnEvent =
  /** Dano por rodada. `applied: false` = o mestre ainda vai confirmar. */
  | { kind: 'damage'; token: Token; cond: string; pool: Pool; amount: number; before: number; after: number; applied: boolean }
  | { kind: 'ended'; token: Token; cond: string }
  | { kind: 'skipped'; token: Token; cond: string }
  /** Personagem de D&D com 0 PV: a vez para nele, para o teste contra a morte. */
  | { kind: 'dying'; token: Token };

export interface TurnOptions {
  roll?: (expr: string, token: Token, cond: string) => number;
  /** false = só informa o dano por rodada, sem tirar (modo "mestre confirma"). */
  applyDamage?: boolean;
}

const dying = (t: Token, s: TokenSheet) => !!t.pc && sheetSystem(s) === 'dnd' && s.hp <= 0;

export function advanceTurn(ini: Initiative, tokenOf: (id: string) => Token | undefined, opts: TurnOptions = {}): {
  initiative: Initiative; sheets: Map<string, TokenSheet>; events: TurnEvent[];
} {
  const roll = opts.roll ?? ((expr: string) => rollExpression(expr).total);
  const sheets = new Map<string, TokenSheet>();
  const events: TurnEvent[] = [];
  const sheetOf = (t: Token) => sheets.get(t.id) ?? t.sheet;
  const current = (i: Initiative) => tokenOf(i.entries[i.turn]?.id ?? '');
  /** Condição que faz perder a vez agora (undefined = pode agir). */
  const skips = (t: Token | undefined) => {
    const s = t && sheetOf(t);
    return s && !dying(t, s) ? losesTurn(s) : undefined;
  };
  const end = (t: Token | undefined) => {
    const s = t && sheetOf(t);
    if (!s) return;
    const { sheet, ended } = tickConds(s);
    if (sheet !== s) sheets.set(t.id, sheet);
    for (const cond of ended) events.push({ kind: 'ended', token: t, cond });
  };
  const start = (t: Token | undefined) => {
    let s = t && sheetOf(t);
    if (!t || !s) return;
    for (const { cond, expr, pool } of turnDamage(s)) {
      const before = pool === 'hp' ? s.hp : s.san;
      // Quem já está em 0 não perde mais nada.
      if (before === undefined || before <= 0) continue;
      const amount = Math.max(0, roll(expr, t, cond));
      const applied = opts.applyDamage !== false;
      const next = changePool(s, pool, amount);
      const after = (pool === 'hp' ? next.hp : next.san) ?? before;
      events.push({ kind: 'damage', token: t, cond, pool, amount, before, after, applied });
      if (applied) { s = next; sheets.set(t.id, s); }
    }
  };

  const n = ini.entries.length;
  // Se ninguém pode agir, a vez anda de um em um, sem dar a volta na lista.
  const anyone = ini.entries.some((e) => { const t = tokenOf(e.id); return t && !skips(t); });
  let next = ini;
  if (n) end(current(ini));
  for (let i = 0; i < n; i++) {
    next = nextTurn(next);
    const t = current(next);
    start(t);
    const cond = skips(t);
    if (t && cond) events.push({ kind: 'skipped', token: t, cond });
    if (!cond || !anyone || i === n - 1) {
      const s = t && sheetOf(t);
      if (t && s && dying(t, s)) events.push({ kind: 'dying', token: t });
      break;
    }
    end(t);
  }
  return { initiative: next, sheets, events };
}
