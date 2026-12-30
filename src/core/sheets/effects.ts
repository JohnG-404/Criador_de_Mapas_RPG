/**
 * Condições com efeito: o que cada uma faz nas rolagens, na defesa, no
 * deslocamento e na vez do token. Só funções puras.
 *
 * As condições ativas continuam em `sheet.conds` (nomes). `condInfo` guarda as
 * rodadas que faltam e o nível, e `customConds` as regras das criadas pelo mestre.
 *
 * D&D 5e: SRD 5.1 (CC-BY-4.0); Vantagem, Desvantagem e Sangrando são regras da casa.
 * Horror investigativo: regras genéricas próprias (+1 ou −1 dado = um d20 a mais ou a menos).
 */
import { bonus, rollExpression } from '../dice/dice';
import type { CondRule, TokenSheet, TokenSystem } from '../doc/tokenTemplates';
import { RULES, sheetSystem } from './systems';

const DND_RULES: Record<string, CondRule> = {
  Agarrado: { text: 'Deslocamento 0.', move: 0 },
  Amedrontado: { text: 'Desvantagem em ataques e testes de atributo.', attacks: -1, checks: -1 },
  Atordoado: { text: 'Perde a vez. Ataques contra ele têm vantagem.', skip: true, foes: 1, move: 0 },
  Caído: { text: 'Desvantagem nos ataques. De perto, atacam com vantagem; de longe, com desvantagem.', attacks: -1, foes: 1, foesFar: -1 },
  Cego: { text: 'Desvantagem nos ataques. Ataques contra ele têm vantagem.', attacks: -1, foes: 1 },
  Contido: { text: 'Deslocamento 0. Desvantagem nos ataques e em salvaguardas de Destreza. Ataques contra ele têm vantagem.', move: 0, attacks: -1, saves: -1, saveAttrs: [1], foes: 1 },
  Desvantagem: { text: 'Desvantagem em ataques, testes e salvaguardas.', attacks: -1, checks: -1, saves: -1 },
  Enfeitiçado: { text: 'Não pode atacar quem o enfeitiçou.' },
  Envenenado: { text: 'Desvantagem em ataques e testes de atributo.', attacks: -1, checks: -1 },
  Exausto: { text: 'Piora a cada nível, de 1 a 6.' },
  Incapacitado: { text: 'Não pode agir nem reagir.' },
  Inconsciente: { text: 'Perde a vez. Ataques contra ele têm vantagem, e de perto todo acerto é crítico.', skip: true, foes: 1, move: 0, critNear: true },
  Invisível: { text: 'Vantagem nos ataques. Ataques contra ele têm desvantagem.', attacks: 1, foes: -1 },
  Paralisado: { text: 'Perde a vez. Ataques contra ele têm vantagem, e de perto todo acerto é crítico.', skip: true, foes: 1, move: 0, critNear: true },
  Petrificado: { text: 'Perde a vez. Ataques contra ele têm vantagem, mas o dano cai pela metade.', skip: true, foes: 1, move: 0, resist: true },
  Sangrando: { text: 'Perde 1d4 de PV no começo da vez.', dot: '1d4' },
  Surdo: { text: 'Não ouve.' },
  Vantagem: { text: 'Vantagem em ataques, testes e salvaguardas.', attacks: 1, checks: 1, saves: 1 },
};

/** Exaustão do SRD: cada nível soma os efeitos dos anteriores. */
const EXHAUSTION: CondRule[] = [
  { text: 'Nível 1: desvantagem em testes de atributo.', checks: -1 },
  { text: 'Nível 2: desvantagem em testes e metade do deslocamento.', checks: -1, move: 0.5 },
  { text: 'Nível 3: desvantagem em testes, ataques e salvaguardas, e metade do deslocamento.', checks: -1, attacks: -1, saves: -1, move: 0.5 },
  { text: 'Nível 4: como o 3, e o PV máximo cai pela metade (ajuste à mão).', checks: -1, attacks: -1, saves: -1, move: 0.5 },
  { text: 'Nível 5: como o 4, e deslocamento 0.', checks: -1, attacks: -1, saves: -1, move: 0 },
  { text: 'Nível 6: morte.', skip: true, move: 0 },
];
export const MAX_EXHAUSTION = EXHAUSTION.length;

const HORROR_RULES: Record<string, CondRule> = {
  Abalado: { text: '−1 dado em testes e ataques.', checks: -1, attacks: -1 },
  Apavorado: { text: '−2 dados em testes e ataques.', checks: -2, attacks: -2 },
  Atordoado: { text: 'Perde a vez. Ataques contra ele ganham 1 dado.', skip: true, foes: 1, move: 0 },
  Caído: { text: '−1 dado nos ataques. De perto, atacam com 1 dado a mais; de longe, com 1 a menos.', attacks: -1, foes: 1, foesFar: -1 },
  Cego: { text: '−1 dado nos ataques. Ataques contra ele ganham 1 dado.', attacks: -1, foes: 1 },
  Enlouquecendo: { text: 'Sanidade no fim. O mestre decide o que acontece.' },
  Envenenado: { text: 'Perde 1d4 de PV no começo da vez e tem −1 dado em testes de Agilidade, Força e Vigor.', dot: '1d4', checks: -1, checkAttrs: [0, 1, 4] },
  Fraco: { text: '−1 dado em testes de Agilidade, Força e Vigor.', checks: -1, checkAttrs: [0, 1, 4] },
  Inconsciente: { text: 'Perde a vez. Ataques contra ele ganham 1 dado.', skip: true, foes: 1, move: 0 },
  Lento: { text: 'Metade do deslocamento.', move: 0.5 },
  Machucado: { text: 'Com metade do PV ou menos.' },
  Morrendo: { text: 'Com 0 PV. Perde a vez.', skip: true, foes: 1, move: 0 },
  Paralisado: { text: 'Perde a vez. Ataques contra ele ganham 1 dado.', skip: true, foes: 1, move: 0 },
  Sangrando: { text: 'Perde 1d6 de PV no começo da vez.', dot: '1d6' },
  Surdo: { text: 'Não ouve.' },
};

const CATALOG: Record<TokenSystem, Record<string, CondRule>> = { dnd: DND_RULES, horror: HORROR_RULES };

/** A regra de uma condição nesta ficha (a do mestre vale mais que a do catálogo). */
export function condRule(s: TokenSheet, name: string): CondRule | undefined {
  const own = s.customConds?.find((c) => c.name === name);
  if (own) return own;
  if (name === 'Exausto' && sheetSystem(s) === 'dnd') {
    return EXHAUSTION[Math.max(1, Math.min(MAX_EXHAUSTION, s.condInfo?.Exausto?.level ?? 1)) - 1];
  }
  const rules = CATALOG[sheetSystem(s)];
  return Object.hasOwn(rules, name) ? rules[name] : undefined;
}

/** Texto curto do que a condição faz (o das criadas pelo mestre é montado pelas regras). */
export function condText(s: TokenSheet, name: string): string {
  const r = condRule(s, name);
  return r ? r.text || describeRule(r, sheetSystem(s)) : 'Só um lembrete, sem efeito automático.';
}

const signed = (n: number) => (n > 0 ? `+${n}` : `−${-n}`);

export function describeRule(r: CondRule, sys: TokenSystem): string {
  const dice = (n: number) => (sys === 'dnd' ? (n > 0 ? 'vantagem' : 'desvantagem') : `${signed(n)} ${Math.abs(n) === 1 ? 'dado' : 'dados'}`);
  const out: string[] = [];
  if (r.attacks && r.attacks === r.checks) out.push(`${dice(r.attacks)} em testes e ataques`);
  else {
    if (r.checks) out.push(`${dice(r.checks)} em testes`);
    if (r.attacks) out.push(`${dice(r.attacks)} nos ataques`);
  }
  if (r.bonus) out.push(`${signed(r.bonus)} nas rolagens`);
  if (r.def) out.push(`${signed(r.def)} na ${sys === 'dnd' ? 'CA' : 'Defesa'}`);
  if (r.foes) out.push(`ataques contra ele com ${dice(r.foes)}`);
  if (r.move === 0) out.push('deslocamento 0');
  else if (r.move !== undefined && r.move !== 1) out.push('metade do deslocamento');
  if (r.dot) out.push(`perde ${r.dot} de ${r.dotSan ? 'Sanidade' : 'PV'} por rodada`);
  if (r.skip) out.push('perde a vez');
  const text = out.join(', ');
  return text ? `${text[0].toUpperCase()}${text.slice(1)}.` : 'Só um lembrete, sem efeito automático.';
}

export type RollKind = 'attack' | 'check' | 'save';
export interface Adjusted {
  expr: string;
  /** O que mudou e por quê, ex.: ["desvantagem (Envenenado)"]. Vazio = nada. */
  why: string[];
}
/** Vantagem (+) ou desvantagem (−) vinda de uma condição, ou um bônus fixo. */
interface Mod { cond: string; dice: number; bonus: number }

const active = (s: TokenSheet) => (s.conds ?? []).map((name) => ({ name, r: condRule(s, name) })).filter((x): x is { name: string; r: CondRule } => !!x.r);

function ownMods(s: TokenSheet, kind: RollKind, attr?: number): Mod[] {
  return active(s).map(({ name, r }) => {
    const only = kind === 'check' ? r.checkAttrs : kind === 'save' ? r.saveAttrs : undefined;
    const applies = !only || (attr !== undefined && only.includes(attr));
    const dice = !applies ? 0 : (kind === 'attack' ? r.attacks : kind === 'save' ? r.saves : r.checks) ?? 0;
    return { cond: name, dice, bonus: r.bonus ?? 0 };
  }).filter((m) => m.dice || m.bonus);
}

/** O que as condições do alvo dão a quem o ataca (near = corpo a corpo). */
function foeMods(target: TokenSheet, near: boolean): Mod[] {
  return active(target).map(({ name, r }) => ({ cond: `alvo ${name}`, dice: (near ? r.foes : r.foesFar ?? r.foes) ?? 0, bonus: 0 })).filter((m) => m.dice);
}

const D20 = /(^|[+-])(\d*)d20(k[hl]1)?(?=$|[+-])/;

/** Aplica os modificadores ao d20 do teste. Expressão sem d20 (ou inválida) só recebe o bônus fixo. */
function applyMods(expr: string, sys: TokenSystem, mods: Mod[]): Adjusted {
  if (!mods.length) return { expr, why: [] };
  let clean: string;
  try { clean = rollExpression(expr, () => 1).expressao; } catch { return { expr, why: [] }; }
  const why: string[] = [];
  const m = clean.match(D20);
  const n = m ? Number(m[2] || 1) : 0;
  const plain = m && (m[3] ? true : n === 1);
  if (m && plain) {
    let next = '';
    if (sys === 'dnd') {
      const adv = m[3] === 'kh1' || mods.some((x) => x.dice > 0);
      const dis = m[3] === 'kl1' || mods.some((x) => x.dice < 0);
      next = adv === dis ? '1d20' : adv ? '2d20kh1' : '2d20kl1';
    } else {
      const pool = (m[3] === 'kl1' ? 2 - n : n) + mods.reduce((a, x) => a + x.dice, 0);
      next = pool <= 0 ? `${2 - pool}d20kl1` : pool === 1 ? '1d20' : `${pool}d20kh1`;
    }
    clean = clean.replace(D20, `$1${next}`);
    // "desvantagem (Envenenado, Cego)": junta as condições que fazem o mesmo.
    const by = new Map<string, string[]>();
    for (const x of mods) {
      if (!x.dice) continue;
      const what = sys === 'dnd' ? (x.dice > 0 ? 'vantagem' : 'desvantagem') : `${signed(x.dice)}d20`;
      by.set(what, [...(by.get(what) ?? []), x.cond]);
    }
    for (const [what, conds] of by) why.push(`${what} (${conds.join(', ')})`);
  }
  for (const x of mods) {
    if (!x.bonus) continue;
    clean += bonus(x.bonus);
    why.push(`${signed(x.bonus)} (${x.cond})`);
  }
  // Condições demais podem estourar o limite da expressão: melhor a original do que nenhuma.
  try { rollExpression(clean, () => 1); } catch { return { expr, why: [] }; }
  return { expr: why.length ? clean : expr, why };
}

/** Um teste da ficha com as condições ativas. `attr` = índice do atributo usado. */
export function adjustRoll(s: TokenSheet, expr: string, what: { kind: RollKind; attr?: number }): Adjusted {
  return applyMods(expr, sheetSystem(s), ownMods(s, what.kind, what.attr));
}

/** O teste de um ataque: condições de quem ataca e do alvo. */
export function adjustAttack(attacker: TokenSheet, target: TokenSheet, expr: string, near: boolean): Adjusted {
  return applyMods(expr, sheetSystem(attacker), [...ownMods(attacker, 'attack'), ...foeMods(target, near)]);
}

export function effectiveDef(s: TokenSheet): number {
  return s.def + active(s).reduce((a, { r }) => a + (r.def ?? 0), 0);
}

export function effectiveMove(s: TokenSheet): number {
  const factor = active(s).reduce((a, { r }) => Math.min(a, r.move ?? 1), 1);
  return Math.round(s.move * factor * 10) / 10;
}

/** Condição que faz o token perder a vez, se houver. */
export const losesTurn = (s: TokenSheet): string | undefined => active(s).find(({ r }) => r.skip)?.name;
export const halvesDamage = (s: TokenSheet) => active(s).some(({ r }) => r.resist);
export const critWhenNear = (s: TokenSheet) => active(s).some(({ r }) => r.critNear);

/** Dano por rodada das condições ativas, no começo da vez. */
export function turnDamage(s: TokenSheet): { cond: string; expr: string; pool: Pool }[] {
  return active(s).flatMap(({ name, r }) => (r.dot ? [{ cond: name, expr: r.dot, pool: (r.dotSan ? 'san' : 'hp') as Pool }] : []));
}

// ---- mudanças na ficha (devolvem uma ficha nova)

export type Pool = 'hp' | 'san';

/** Liga uma condição. Rodadas ausentes = até o mestre tirar. */
export function addCond(s: TokenSheet, name: string, rounds?: number): TokenSheet {
  const conds = s.conds?.includes(name) ? s.conds : [...(s.conds ?? []), name];
  const old = s.condInfo?.[name];
  // Aplicar de novo não encurta a que já está valendo.
  const left = !s.conds?.includes(name) ? rounds : old?.rounds === undefined || rounds === undefined ? undefined : Math.max(old.rounds, rounds);
  return setInfo({ ...s, conds }, name, { ...old, rounds: left });
}

export function removeCond(s: TokenSheet, name: string): TokenSheet {
  if (!s.conds?.includes(name)) return s;
  return setInfo({ ...s, conds: s.conds.filter((c) => c !== name) }, name, {});
}

export function setCondRounds(s: TokenSheet, name: string, rounds: number | undefined): TokenSheet {
  return setInfo(s, name, { ...s.condInfo?.[name], rounds });
}

export function setCondLevel(s: TokenSheet, name: string, level: number): TokenSheet {
  return setInfo(s, name, { ...s.condInfo?.[name], level });
}

function setInfo(s: TokenSheet, name: string, info: { rounds?: number; level?: number }): TokenSheet {
  const all = { ...s.condInfo };
  delete all[name];
  const clean = { ...(info.rounds !== undefined ? { rounds: info.rounds } : {}), ...(info.level !== undefined ? { level: info.level } : {}) };
  if (Object.keys(clean).length) all[name] = clean;
  const out: TokenSheet = { ...s, condInfo: all };
  if (!Object.keys(all).length) delete out.condInfo;
  return out;
}

/** Fim da vez: desconta uma rodada e tira as condições que acabaram. */
export function tickConds(s: TokenSheet): { sheet: TokenSheet; ended: string[] } {
  const ended: string[] = [];
  let sheet = s;
  for (const name of s.conds ?? []) {
    const left = s.condInfo?.[name]?.rounds;
    if (left === undefined) continue;
    if (left <= 1) { ended.push(name); sheet = removeCond(sheet, name); } else sheet = setCondRounds(sheet, name, left - 1);
  }
  return { sheet, ended };
}

const downName = (s: TokenSheet) => (sheetSystem(s) === 'dnd' ? 'Inconsciente' : 'Morrendo');

/**
 * Condições que vêm do PV: 0 PV derruba; no horror, metade do PV ou menos deixa Machucado.
 * Só muda quando o PV cruza o limite, para não brigar com o que o mestre marcou à mão.
 */
export function syncHpConds(before: TokenSheet, after: TokenSheet): TokenSheet {
  let out = after;
  const cross = (name: string, low: (s: TokenSheet) => boolean) => {
    if (low(before) === low(after)) return;
    out = low(after) ? addCond(out, name) : removeCond(out, name);
  };
  cross(downName(after), (s) => s.hp <= 0);
  if (sheetSystem(after) === 'horror') cross('Machucado', (s) => s.hp <= s.hpMax / 2);
  return out;
}

/** Dano (positivo) ou cura (negativo). Dano não deixa abaixo de 0; cura não passa do máximo. */
export function changePool(s: TokenSheet, pool: Pool, amount: number): TokenSheet {
  const now = pool === 'hp' ? s.hp : s.san;
  if (now === undefined || !amount) return s;
  const max = pool === 'hp' ? s.hpMax : s.sanMax ?? now;
  const next = amount > 0 ? Math.min(now, Math.max(0, now - amount)) : Math.max(now, Math.min(max, now - amount));
  return pool === 'hp' ? syncHpConds(s, { ...s, hp: next }) : { ...s, san: next };
}

/** Todas as condições que a ficha pode ter: as do sistema e as criadas nela. */
export function knownConds(s: TokenSheet): string[] {
  const base = RULES[sheetSystem(s)].conditions;
  const extra = [...(s.customConds ?? []).map((c) => c.name), ...(s.conds ?? [])];
  return [...new Set([...base, ...extra])];
}
