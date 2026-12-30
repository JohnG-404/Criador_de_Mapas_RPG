import { describe, expect, it } from 'vitest';
import { cleanSheet, tokenTemplate, type TokenSheet } from '../doc/tokenTemplates';
import type { Token } from '../doc/objects';
import {
  addCond, adjustAttack, adjustRoll, changePool, condRule, condText, effectiveDef, effectiveMove, knownConds, losesTurn, removeCond, syncHpConds, tickConds, turnDamage,
} from './effects';
import { DND, HORROR } from './systems';
import { checkHit, critDamage, damageExpr, attackPool, finalDamage } from './attack';
import { advanceTurn } from './turns';

const dnd = (p: Partial<TokenSheet> = {}): TokenSheet => ({ hp: 10, hpMax: 10, def: 14, move: 9, sys: 'dnd', ...p });
const horror = (p: Partial<TokenSheet> = {}): TokenSheet => ({ hp: 20, hpMax: 20, san: 12, sanMax: 12, def: 12, move: 9, sys: 'horror', ...p });

describe('condições nas rolagens', () => {
  it('toda condição dos dois sistemas tem regra e texto', () => {
    for (const [sys, rules] of [['dnd', DND], ['horror', HORROR]] as const) {
      for (const c of rules.conditions) {
        const s = { ...dnd({ sys }), conds: [c] };
        expect(condRule(s, c), `${sys} ${c}`).toBeDefined();
        expect(condText(s, c).length, `${sys} ${c}`).toBeGreaterThan(5);
      }
    }
  });

  it('D&D: desvantagem, vantagem e as duas se anulam', () => {
    const s = dnd({ conds: ['Envenenado'] });
    expect(adjustRoll(s, '1d20+5', { kind: 'attack' })).toEqual({ expr: '2d20kl1+5', why: ['desvantagem (Envenenado)'] });
    expect(adjustRoll(s, '1d20+5', { kind: 'save', attr: 2 })).toEqual({ expr: '1d20+5', why: [] });
    expect(adjustRoll(dnd({ conds: ['Envenenado', 'Vantagem'] }), '1d20+5', { kind: 'attack' }).expr).toBe('1d20+5');
    // Duas desvantagens continuam sendo uma, e a vantagem escrita no ataque conta.
    expect(adjustRoll(dnd({ conds: ['Envenenado', 'Cego'] }), 'd20+5', { kind: 'attack' })).toEqual({ expr: '2d20kl1+5', why: ['desvantagem (Envenenado, Cego)'] });
    expect(adjustRoll(s, 'd20+5 vantagem', { kind: 'attack' }).expr).toBe('1d20+5');
    expect(adjustRoll(dnd({ conds: ['Contido'] }), '1d20', { kind: 'save', attr: 1 }).expr).toBe('2d20kl1');
    expect(adjustRoll(dnd({ conds: ['Contido'] }), '1d20', { kind: 'save', attr: 0 }).expr).toBe('1d20');
  });

  it('horror: tira e põe d20, e abaixo de 1 fica o menor', () => {
    const s = horror({ conds: ['Abalado'] });
    const roll = (expr: string, conds: string[]) => adjustRoll({ ...s, conds }, expr, { kind: 'check', attr: 0 }).expr;
    expect(roll('3d20kh1+5', ['Abalado'])).toBe('2d20kh1+5');
    expect(roll('2d20kh1', ['Abalado'])).toBe('1d20');
    expect(roll('1d20', ['Abalado'])).toBe('2d20kl1');
    expect(roll('2d20kl1', ['Abalado'])).toBe('3d20kl1');
    expect(roll('1d20', ['Apavorado'])).toBe('3d20kl1');
    // Fraco só vale para Agilidade, Força e Vigor.
    expect(adjustRoll(horror({ conds: ['Fraco'] }), '2d20kh1', { kind: 'check', attr: 2 }).expr).toBe('2d20kh1');
  });

  it('o alvo caído muda quem ataca de perto e de longe', () => {
    const target = dnd({ conds: ['Caído'] });
    expect(adjustAttack(dnd(), target, '1d20+4', true)).toEqual({ expr: '2d20kh1+4', why: ['vantagem (alvo Caído)'] });
    expect(adjustAttack(dnd(), target, '1d20+4', false).expr).toBe('2d20kl1+4');
    expect(adjustAttack(horror(), horror({ conds: ['Cego'] }), '1d20+5', true).expr).toBe('2d20kh1+5');
  });

  it('efeito do mestre: bônus, defesa, deslocamento e nome igual ao de um campo do JavaScript', () => {
    const s = dnd({ conds: ['Maldição', 'constructor'], customConds: [{ name: 'Maldição', text: '', def: -2, move: 0.5, bonus: -1 }] });
    expect(effectiveDef(s)).toBe(12);
    expect(effectiveMove(s)).toBe(4.5);
    expect(adjustRoll(s, '1d20+3', { kind: 'check', attr: 0 })).toEqual({ expr: '1d20+3-1', why: ['−1 (Maldição)'] });
    expect(condText(s, 'Maldição')).toBe('−1 nas rolagens, −2 na CA, metade do deslocamento.');
    expect(condRule(s, 'constructor')).toBeUndefined();
    expect(knownConds(s)).toContain('Maldição');
  });

  it('exausto piora por nível', () => {
    const s = (level: number) => dnd({ conds: ['Exausto'], condInfo: { Exausto: { level } } });
    expect(adjustRoll(s(1), '1d20', { kind: 'attack' }).expr).toBe('1d20');
    expect(adjustRoll(s(3), '1d20', { kind: 'attack' }).expr).toBe('2d20kl1');
    expect([effectiveMove(s(1)), effectiveMove(s(2)), effectiveMove(s(5))]).toEqual([9, 4.5, 0]);
  });

  it('expressão inválida ou sem d20 não quebra', () => {
    expect(adjustRoll(dnd({ conds: ['Envenenado'] }), 'abc', { kind: 'attack' })).toEqual({ expr: 'abc', why: [] });
    expect(adjustRoll(dnd({ conds: ['Envenenado'] }), '3d6', { kind: 'attack' }).expr).toBe('3d6');
  });
});

describe('PV e duração', () => {
  it('0 PV derruba e a cura levanta, sem tirar o que o mestre marcou', () => {
    const down = changePool(dnd({ hp: 4 }), 'hp', 9);
    expect([down.hp, down.conds]).toEqual([0, ['Inconsciente']]);
    expect(changePool(down, 'hp', -3)).toMatchObject({ hp: 3, conds: [] });
    // Dormindo por magia, com PV: curar não acorda.
    expect(changePool(dnd({ hp: 4, conds: ['Inconsciente'] }), 'hp', -3).conds).toEqual(['Inconsciente']);
    expect(changePool(dnd({ hp: 9 }), 'hp', -30).hp).toBe(10);
  });

  it('horror: metade do PV machuca, 0 deixa morrendo; Sanidade à parte', () => {
    expect(changePool(horror(), 'hp', 10).conds).toEqual(['Machucado']);
    expect(changePool(horror(), 'hp', 50).conds).toEqual(['Morrendo', 'Machucado']);
    expect(changePool(horror(), 'san', 20)).toMatchObject({ san: 0, hp: 20 });
    expect(changePool(dnd(), 'san', 5)).toEqual(dnd());
    expect(syncHpConds(horror({ hp: 3 }), horror({ hp: 2 })).conds).toBeUndefined();
  });

  it('a duração cai no fim da vez e aplicar de novo não encurta', () => {
    let s = addCond(dnd(), 'Atordoado', 2);
    expect(addCond(s, 'Atordoado', 1).condInfo).toEqual({ Atordoado: { rounds: 2 } });
    expect(addCond(s, 'Atordoado').condInfo).toBeUndefined();
    expect(addCond(addCond(dnd(), 'Cego'), 'Cego', 1).condInfo).toBeUndefined();
    s = tickConds(s).sheet;
    expect(s.condInfo).toEqual({ Atordoado: { rounds: 1 } });
    const end = tickConds(s);
    expect([end.ended, end.sheet.conds, end.sheet.condInfo]).toEqual([['Atordoado'], [], undefined]);
    expect(removeCond(s, 'Atordoado').condInfo).toBeUndefined();
  });

  it('guarda e limpa os campos novos da ficha', () => {
    const s = cleanSheet({
      ...dnd(), conds: ['Cego', 'Praga'], condInfo: { Cego: { rounds: 3 }, Praga: { rounds: 'x', level: 2 }, Surdo: { rounds: 1 } },
      customConds: [{ name: 'Praga', dot: '1d4', dotSan: true, move: 3, checks: -99, skip: 1 }, { name: 'Praga' }, { name: ' ' }, null, { name: 'Ruim', dot: 'x' }],
      attacks: [{ name: 'Mordida', roll: '1d20', dmg: '1d6', target: 'san', onHit: { cond: 'Envenenado', rounds: 10 } }, { name: 'B', roll: '', dmg: '1', target: 'x', onHit: { cond: 3 } }],
    })!;
    expect(s.condInfo).toEqual({ Cego: { rounds: 3 }, Praga: { level: 2 } });
    expect(s.customConds).toEqual([{ name: 'Praga', text: '', checks: -5, dot: '1d4', dotSan: true }, { name: 'Ruim', text: '' }]);
    expect(s.attacks).toEqual([{ name: 'Mordida', roll: '1d20', dmg: '1d6', target: 'san', onHit: { cond: 'Envenenado', rounds: 10 } }, { name: 'B', roll: '', dmg: '1' }]);
    expect(cleanSheet(s)).toEqual(s);
  });
});

describe('ataque', () => {
  const test = (v: number, mod = 0) => ({ termos: [{ tipo: 'dado' as const, sinal: 1 as const, qtd: 1, lados: 20, manter: null, valores: [v], mantidos: [true], subtotal: v }], total: v + mod });

  it('acerto, crítico, 1 natural e crítico de perto no paralisado', () => {
    expect(checkHit(test(10, 4), dnd(), true)).toEqual({ hit: true, crit: false, total: 14, def: 14 });
    expect(checkHit(test(9, 4), dnd(), true).hit).toBe(false);
    expect(checkHit(test(20), dnd({ def: 40 }), true)).toMatchObject({ hit: true, crit: true });
    expect(checkHit(test(1, 50), dnd(), true).hit).toBe(false);
    expect(checkHit(test(15), dnd({ conds: ['Paralisado'] }), true).crit).toBe(true);
    expect(checkHit(test(15), dnd({ conds: ['Paralisado'] }), false).crit).toBe(false);
  });

  it('crítico dobra só os dados', () => {
    expect(critDamage('1d8+3')).toBe('2d8+3');
    expect(critDamage('2d10+6+1d6')).toBe('4d10+6+2d6');
    expect(critDamage('4d6kh3-1')).toBe('8d6kh6-1');
    // Dobrar passaria do limite de dados: fica o dano normal.
    expect(damageExpr({ name: '', roll: '', dmg: '80d6' }, true)).toBe('80d6');
  });

  it('metade, resistência e Sanidade pelo nome', () => {
    expect(finalDamage(9, dnd(), 'hp', true)).toBe(4);
    expect(finalDamage(9, dnd({ conds: ['Petrificado'] }), 'hp')).toBe(4);
    expect(finalDamage(-2, dnd(), 'hp')).toBe(0);
    const lament = tokenTemplate('espectro')!.sheet.attacks!;
    expect(lament.map(attackPool)).toEqual(['hp', 'san']);
  });
});

describe('passagem da vez', () => {
  const tok = (id: string, sheet: TokenSheet, pc = false) => ({ id, name: id, x: 0, y: 0, size: 1, color: '#fff', sheet, ...(pc ? { pc } : {}) }) as Token;
  const run = (list: Token[], turn = 0, opts = {}) => advanceTurn(
    { entries: list.map((t, i) => ({ id: t.id, value: 20 - i })), turn, round: 1 }, (id) => list.find((t) => t.id === id), { roll: () => 3, ...opts },
  );

  it('sangra no começo da vez e o efeito de 3 rodadas some na 3ª', () => {
    let a = tok('a', addCond(dnd({ hp: 30, hpMax: 30 }), 'Sangrando', 3));
    const b = tok('b', dnd());
    const hp: number[] = [];
    let turn = 1;
    for (let i = 0; i < 8; i++) {
      const r = run([a, b], turn);
      turn = r.initiative.turn;
      a = { ...a, sheet: r.sheets.get('a') ?? a.sheet };
      if (turn === 0) hp.push(a.sheet!.hp);
    }
    expect(hp).toEqual([27, 24, 21, 21]);
    expect(turnDamage(a.sheet!)).toEqual([]);
  });

  it('pula quem perde a vez, desconta a duração dele e conta a rodada', () => {
    const list = [tok('a', dnd()), tok('b', addCond(dnd(), 'Atordoado', 1)), tok('c', dnd({ hp: 0, conds: ['Inconsciente'] }))];
    const r = run(list);
    expect(r.initiative).toMatchObject({ turn: 0, round: 2 });
    expect(r.events.map((e) => `${e.kind} ${e.token.id}`)).toEqual(['skipped b', 'ended b', 'skipped c']);
    expect(r.sheets.get('b')!.conds).toEqual([]);
  });

  it('personagem de D&D com 0 PV não é pulado; se ninguém age, anda de um em um', () => {
    const down = dnd({ hp: 0, conds: ['Inconsciente'] });
    const r = run([tok('a', dnd()), tok('pc', down, true)]);
    expect([r.initiative.turn, r.events[0].kind]).toEqual([1, 'dying']);
    const all = run([tok('a', down), tok('b', down), tok('c', down)]);
    expect([all.initiative.turn, all.events.length]).toEqual([1, 1]);
    expect(losesTurn(down)).toBe('Inconsciente');
    expect(advanceTurn({ entries: [], turn: 0, round: 1 }, () => undefined).initiative.round).toBe(1);
  });

  it('modo de confirmação: informa o dano sem tirar', () => {
    const r = run([tok('a', dnd()), tok('b', dnd({ conds: ['Sangrando'] }))], 0, { applyDamage: false });
    expect(r.events[0]).toMatchObject({ kind: 'damage', amount: 3, applied: false });
    expect(r.sheets.size).toBe(0);
  });
});
