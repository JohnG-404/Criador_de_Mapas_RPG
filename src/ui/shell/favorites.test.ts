import { describe, expect, it } from 'vitest';
import { EMPTY_PICKS, MAX_RECENT, addRecent, parsePicks, shelve, toggleFavorite } from './favorites';

describe('favoritos e recentes', () => {
  it('a estrela liga e desliga, sem mexer nos outros catálogos', () => {
    const on = toggleFavorite(EMPTY_PICKS, 'terrain', 'grass');
    expect(on.favorites.terrain).toEqual(['grass']);
    expect(on.favorites.object).toEqual([]);
    expect(toggleFavorite(on, 'terrain', 'grass').favorites.terrain).toEqual([]);
  });

  it('o último usado vem primeiro, sem repetir e com limite', () => {
    let p = EMPTY_PICKS;
    for (let i = 0; i < MAX_RECENT + 3; i++) p = addRecent(p, 'object', `o${i}`);
    p = addRecent(p, 'object', 'o5');
    expect(p.recent.object[0]).toBe('o5');
    expect(p.recent.object).toHaveLength(MAX_RECENT);
    expect(new Set(p.recent.object).size).toBe(MAX_RECENT);
  });

  it('repetir o que já está na frente não cria estado novo', () => {
    const p = addRecent(EMPTY_PICKS, 'token', 'goblin');
    expect(addRecent(p, 'token', 'goblin')).toBe(p);
  });

  it('ignora dado guardado estragado', () => {
    expect(parsePicks(null)).toEqual(EMPTY_PICKS);
    expect(parsePicks('{{')).toEqual(EMPTY_PICKS);
    expect(parsePicks('{"favorites":{"terrain":["grass",3,"grass"]},"recent":7}').favorites.terrain).toEqual(['grass']);
  });

  it('favoritos seguem a ordem do catálogo; recentes, a de uso; chave que sumiu fica de fora', () => {
    const items = [{ key: 'a' }, { key: 'b' }, { key: 'c' }];
    let p = toggleFavorite(toggleFavorite(EMPTY_PICKS, 'object', 'c'), 'object', 'a');
    p = addRecent(addRecent(addRecent(p, 'object', 'b'), 'object', 'sumiu'), 'object', 'c');
    expect(shelve(items, p, 'object', 'all')).toEqual(items);
    expect(shelve(items, p, 'object', 'favorites').map((i) => i.key)).toEqual(['a', 'c']);
    expect(shelve(items, p, 'object', 'recent').map((i) => i.key)).toEqual(['c', 'b']);
  });
});
