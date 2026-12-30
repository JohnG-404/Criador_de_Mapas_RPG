import { beforeEach, describe, expect, it } from 'vitest';
import { Editor } from './Editor';
import { CombatDesk } from './combat';
import { DiceTable } from '../table/DiceTable';
import type { Rolagem } from '../table/rolls';
import type { TokenSheet } from '../core/doc/tokenTemplates';
import { FOG_HIDDEN } from '../core/doc/MapDocument';

// Dados que sempre dão o mesmo: 1d20+100 acerta (menos no 1) e "1d2+N" dá N+1 ou N+2.
const SURE = '1d20+100';

function setup(attack: Partial<NonNullable<TokenSheet['attacks']>[number]> = {}) {
  const e = new Editor({ name: 't', gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
  const dice = new DiceTable('mestre');
  dice.setMode('desligado');
  const put = (tpl: string, col: number) => {
    e.setTokenTemplate(tpl);
    e.pointerDown(e.doc.grid.cellToWorld({ col, row: 5 }));
    e.pointerUp();
    return e.getState().selection!.id;
  };
  const goblin = put('goblin', 2), guerreiro = put('guerreiro', 3), mago = put('mago', 9);
  const patch = (id: string, p: Partial<TokenSheet>) => { e.selectToken(id); e.updateTokenSheet(p); };
  patch(goblin, { attacks: [{ name: 'Sopro', roll: '', dmg: '1d2+4', ...attack }] });
  patch(guerreiro, { hp: 100, hpMax: 100 });
  patch(mago, { hp: 100, hpMax: 100 });
  const desk = new CombatDesk(e, dice);
  const sheet = (id: string) => e.doc.tokens.get(id)!.sheet!;
  return { e, dice, desk, goblin, guerreiro, mago, patch, sheet };
}

describe('CombatDesk', () => {
  beforeEach(() => { try { localStorage.clear(); } catch { /* sem localStorage no teste */ } });

  it('acerta: tira o PV num passo só, registra e desfaz pelo botão', () => {
    const { e, dice, desk, goblin, guerreiro, sheet } = setup({ name: 'Cimitarra', roll: SURE });
    // 1 natural erra: repete até acertar.
    while (sheet(guerreiro).hp === 100) expect(desk.attack({ attackerId: goblin, attack: 0, targetIds: [guerreiro] })).toBeNull();
    const hp = sheet(guerreiro).hp;
    const entry = desk.log.at(-1)!;
    expect(entry.text).toMatch(new RegExp(`^Goblin ataca Guerreiro com Cimitarra: \\d+ contra CA 16, (acertou|crítico)\\. \\d+ de PV \\(100 → ${hp}\\)\\.$`));
    expect(dice.log.all().at(-2)).toMatchObject({ rotulo: 'Goblin → Guerreiro', oculta: true });
    expect(dice.log.all().at(-2)!.nota).toMatch(/acertou|crítico/);
    desk.undo(entry.id);
    expect(sheet(guerreiro).hp).toBe(100);
    expect(desk.isUndone(desk.log.at(-1)!)).toBe(true);
    // O botão não devolve duas vezes; desfazer o "desfazer" traz o dano de volta.
    desk.undo(entry.id);
    expect(sheet(guerreiro).hp).toBe(100);
    e.undo();
    expect(sheet(guerreiro).hp).toBe(hp);
    expect(desk.isUndone(desk.log.at(-1)!)).toBe(false);
    e.undo();
    expect(sheet(guerreiro).hp).toBe(100);
    // Depois do Ctrl+Z, o botão não cura além do que tirou.
    e.selectToken(guerreiro);
    e.changeHp(-30);
    desk.undo(entry.id);
    expect(sheet(guerreiro).hp).toBe(70);
  });

  it('ataque sem teste: um dano só para todos, metade sem a condição', () => {
    const { e, desk, goblin, guerreiro, mago, sheet } = setup({ onHit: { cond: 'Caído', rounds: 2 } });
    expect(desk.attack({ attackerId: goblin, attack: 0, targetIds: [guerreiro, mago] })).toBeNull();
    expect(sheet(guerreiro).hp).toBe(sheet(mago).hp);
    expect(sheet(mago)).toMatchObject({ conds: ['Caído'], condInfo: { Caído: { rounds: 2 } } });
    e.undo();
    expect([sheet(guerreiro).hp, sheet(mago).hp, sheet(mago).conds]).toEqual([100, 100, undefined]);
    desk.attack({ attackerId: goblin, attack: 0, targetIds: [guerreiro, mago], halfIds: [mago] });
    expect(100 - sheet(mago).hp).toBe(Math.floor((100 - sheet(guerreiro).hp) / 2));
    expect([sheet(guerreiro).conds, sheet(mago).conds]).toEqual([['Caído'], undefined]);
  });

  it('desfazer só tira o que o ataque causou, sem mexer no que veio depois', () => {
    const { desk, goblin, mago, patch, sheet } = setup({ onHit: { cond: 'Cego' } });
    desk.attack({ attackerId: goblin, attack: 0, targetIds: [mago] });
    const lost = 100 - sheet(mago).hp;
    patch(mago, { hp: sheet(mago).hp - 20, conds: ['Cego', 'Surdo'] });
    desk.undo(desk.log.at(-1)!.id);
    expect(sheet(mago)).toMatchObject({ hp: 80, conds: ['Surdo'] });
    expect(lost).toBeGreaterThan(4);
  });

  it('mestre confirma: nada muda até aplicar, com o valor ajustado, ou ignorar', () => {
    const { desk, goblin, guerreiro, mago, sheet } = setup({ onHit: { cond: 'Cego' } });
    desk.setMode('confirm');
    desk.attack({ attackerId: goblin, attack: 0, targetIds: [guerreiro, mago] });
    expect(sheet(mago).hp).toBe(100);
    expect(desk.pending).toHaveLength(2);
    desk.confirm(desk.pending[0].id, 7);
    expect(sheet(guerreiro)).toMatchObject({ hp: 93, conds: ['Cego'] });
    desk.ignore(desk.pending[0].id);
    expect([desk.pending.length, sheet(mago).hp, sheet(mago).conds]).toEqual([0, 100, undefined]);
  });

  it('condição criada na ficha de quem ataca leva a regra para o alvo', () => {
    const { desk, goblin, mago, patch, sheet } = setup({ dmg: '', onHit: { cond: 'Praga', rounds: 1 } });
    patch(goblin, { customConds: [{ name: 'Praga', text: '', def: -3 }] });
    desk.attack({ attackerId: goblin, attack: 0, targetIds: [mago] });
    expect(sheet(mago).customConds).toEqual([{ name: 'Praga', text: '', def: -3 }]);
    expect(desk.log.at(-1)!.text).toBe('Goblin ataca Mago com Sopro. Praga por 1 rodada.');
  });

  it('erros viram mensagem e não mudam nada', () => {
    const { desk, goblin, mago, sheet } = setup({ dmg: 'xyz' });
    expect(desk.attack({ attackerId: goblin, attack: 0, targetIds: [mago] })).toMatch(/^Dano do ataque:/);
    expect(desk.attack({ attackerId: goblin, attack: 5, targetIds: [mago] })).toMatch(/não está mais na ficha/);
    expect(desk.attack({ attackerId: goblin, attack: 0, targetIds: [goblin] })).toMatch(/alvo/);
    expect(sheet(mago).hp).toBe(100);
  });

  it('rolagens que envolvem quem os jogadores não veem ficam ocultas', () => {
    const { e, dice, desk, goblin, guerreiro, patch } = setup();
    const sent: Rolagem[] = [];
    dice.addSender((r) => sent.push(r));
    dice.setHidden(false);
    patch(guerreiro, { attacks: [{ name: 'Espada', roll: SURE, dmg: '1d2' }] });
    e.doc.fog.set(2, 5, FOG_HIDDEN);
    desk.attack({ attackerId: goblin, attack: 0, targetIds: [guerreiro] });
    desk.attack({ attackerId: guerreiro, attack: 0, targetIds: [goblin] });
    expect(sent).toHaveLength(0);
    e.doc.fog.set(2, 5, 0);
    desk.attack({ attackerId: guerreiro, attack: 0, targetIds: [goblin], by: 'Ana' });
    expect(sent[0]).toMatchObject({ autor: 'Ana', papel: 'jogador', oculta: false });
  });

  it('a vez aplica o dano por rodada, e "Anterior" logo em seguida devolve', () => {
    const { e, desk, goblin, mago, patch, sheet } = setup();
    patch(mago, { conds: ['Sangrando'], condInfo: { Sangrando: { rounds: 2 } } });
    e.rollInitiative([goblin, mago], (_, t) => (t.id === goblin ? 20 : 10));
    desk.nextTurn();
    expect(sheet(mago).hp).toBeLessThan(100);
    expect(desk.log.at(-1)!.text).toMatch(/^Mago: Sangrando tira \d de PV \(100 → \d+\)\.$/);
    e.prevTurn();
    expect([sheet(mago).hp, e.doc.initiative.get().turn]).toEqual([100, 0]);
    expect(desk.isUndone(desk.log.at(-1)!)).toBe(true);
    desk.setMode('confirm');
    desk.nextTurn();
    expect([sheet(mago).hp, desk.pending.length]).toEqual([100, 1]);
    desk.prevTurn();
    expect(desk.pending).toHaveLength(0);
  });

  it('PV digitado na ficha derruba e levanta', () => {
    const { mago, patch, sheet } = setup();
    patch(mago, { hp: 0 });
    expect(sheet(mago).conds).toEqual(['Inconsciente']);
    patch(mago, { hp: 5 });
    expect(sheet(mago).conds).toBeUndefined();
  });
});
