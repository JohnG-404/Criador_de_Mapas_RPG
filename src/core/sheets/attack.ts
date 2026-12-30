/** Um ataque da ficha contra um alvo: teste, acerto, crítico e dano. Só funções puras. */
import { rollExpression, termLabel, type DieTerm, type RollResult } from '../dice/dice';
import type { Attack, TokenSheet } from '../doc/tokenTemplates';
import { adjustAttack, critWhenNear, effectiveDef, halvesDamage, type Adjusted, type Pool } from './effects';

/** Onde o dano entra. Fichas antigas só dizem no nome: "Lamento (Sanidade)". */
export const attackPool = (a: Attack): Pool => a.target ?? (/sanidade/i.test(a.name) ? 'san' : 'hp');

/** O teste do ataque contra este alvo; null = ataque sem teste (sopro, magia de área). */
export function attackTest(attacker: TokenSheet, attack: Attack, target: TokenSheet, near: boolean): Adjusted | null {
  return attack.roll ? adjustAttack(attacker, target, attack.roll, near) : null;
}

/** Dobra os dados do dano (não os bônus): 1d8+3 → 2d8+3. */
export function critDamage(expr: string): string {
  const r = rollExpression(expr, () => 1);
  return r.termos.map((t, i) => {
    const sign = t.sinal < 0 ? '-' : i > 0 ? '+' : '';
    return sign + (t.tipo === 'mod' ? t.valor : termLabel({ ...t, qtd: t.qtd * 2, manter: doubleKeep(t) }));
  }).join('');
}
const doubleKeep = (t: DieTerm) => t.manter && `${t.manter.slice(0, 2)}${Number(t.manter.slice(2)) * 2}`;

/** O valor do d20 que valeu no teste (null se o teste não usa d20). */
function naturalD20(r: Pick<RollResult, 'termos'>): number | null {
  const t = r.termos.find((x): x is DieTerm => x.tipo === 'dado' && x.lados === 20);
  const kept = t?.valores.filter((_, i) => t.mantidos[i]) ?? [];
  return kept.length === 1 ? kept[0] : null;
}

export interface Hit { hit: boolean; crit: boolean; total: number; def: number }

/** Compara o teste com a defesa: 20 natural sempre acerta e é crítico, 1 natural sempre erra. */
export function checkHit(test: Pick<RollResult, 'termos' | 'total'>, target: TokenSheet, near: boolean): Hit {
  const def = effectiveDef(target);
  const nat = naturalD20(test);
  const hit = nat === 20 || (nat !== 1 && test.total >= def);
  return { hit, crit: hit && (nat === 20 || (near && critWhenNear(target))), total: test.total, def };
}

/** Dano que entra de verdade: metade (salvaguarda) e resistência do alvo arredondam para baixo. */
export function finalDamage(rolled: number, target: TokenSheet, pool: Pool, half = false): number {
  let n = Math.max(0, Math.floor(rolled));
  if (half) n = Math.floor(n / 2);
  if (pool === 'hp' && halvesDamage(target)) n = Math.floor(n / 2);
  return n;
}

/** Dano do ataque, com os dados dobrados no crítico. */
export function damageExpr(attack: Attack, crit: boolean): string {
  if (!attack.dmg || !crit) return attack.dmg;
  try {
    const doubled = critDamage(attack.dmg);
    rollExpression(doubled, () => 1);
    return doubled;
  } catch { return attack.dmg; }
}

