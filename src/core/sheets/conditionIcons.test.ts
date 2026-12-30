import { describe, expect, it } from 'vitest';
import { conditionBadges, conditionIcon, shownConditions, CONDITION_ICONS, UNKNOWN_CONDITION_ICON } from './conditionIcons';
import { DND, HORROR } from './systems';

const sheet = { hp: 5, hpMax: 10, def: 10, move: 9, conds: ['Caído', 'Cego'] };

describe('ícones de condição', () => {
  it('toda condição das fichas tem um desenho só dela', () => {
    const names = [...new Set([...DND.conditions, ...HORROR.conditions])];
    for (const n of names) expect(conditionIcon(n), n).not.toBe(UNKNOWN_CONDITION_ICON);
    expect(new Set(Object.values(CONDITION_ICONS)).size).toBe(Object.keys(CONDITION_ICONS).length);
    expect(Object.keys(CONDITION_ICONS).sort()).toEqual(names.sort());
  });

  it('condição desconhecida (até com nome de propriedade) ganha o "?"', () => {
    expect(conditionIcon('Sonolento')).toBe(UNKNOWN_CONDITION_ICON);
    expect(conditionIcon('constructor')).toBe(UNKNOWN_CONDITION_ICON);
  });

  it('jogadores só veem as condições dos personagens deles', () => {
    expect(shownConditions({ pc: true, sheet }, true)).toEqual(['Caído', 'Cego']);
    expect(shownConditions({ sheet }, true)).toEqual([]);
    expect(shownConditions({ sheet }, false)).toEqual(['Caído', 'Cego']);
    expect(shownConditions({ pc: true }, false)).toEqual([]);
  });

  it('os selos ficam na borda de baixo, sem encavalar, e o excesso vira +N', () => {
    const cell = 32, r = 14.4;
    expect(conditionBadges([], r, cell)).toEqual([]);
    const one = conditionBadges(['Cego'], r, cell);
    expect(one[0].x).toBeCloseTo(0);
    expect(one[0].y).toBeCloseTo(r);

    const many = conditionBadges(DND.conditions, r, cell);
    const shown = many.filter((b) => b.name).length;
    expect(many.at(-1)!.more).toBe(DND.conditions.length - shown);
    for (let i = 1; i < many.length; i++) {
      expect(Math.hypot(many[i].x - many[i - 1].x, many[i].y - many[i - 1].y)).toBeGreaterThanOrEqual(many[i].r * 2 - 1e-6);
    }
    expect(many[0].x).toBeLessThan(many.at(-1)!.x);
    // Nada sobe até a barra de PV.
    for (const b of many) expect(b.y - b.r).toBeGreaterThan(-r);
    // Num token grande cabem mais.
    expect(conditionBadges(DND.conditions, r * 2, cell).length).toBeGreaterThan(many.length);
  });
});
