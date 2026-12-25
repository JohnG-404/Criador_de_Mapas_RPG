import { describe, expect, it } from 'vitest';
import { parseFirstUse, TOOL_TIPS } from './firstUse';

describe('primeiro uso', () => {
  it('recebe quem está começando com a tela e as dicas', () => {
    expect(parseFirstUse(null, false)).toEqual({ welcomed: false, tips: true, seen: [] });
  });
  it('não mostra nada a quem já tinha um mapa salvo', () => {
    expect(parseFirstUse(null, true)).toEqual({ welcomed: true, tips: false, seen: [] });
  });
  it('lembra as escolhas e ignora ferramentas desconhecidas', () => {
    expect(parseFirstUse('{"welcomed":true,"tips":true,"seen":["wall","laser","brush"]}', true))
      .toEqual({ welcomed: true, tips: true, seen: ['brush', 'wall'] });
  });
  it('volta ao padrão quando o que foi salvo é inválido', () => {
    expect(parseFirstUse('{quebrado', false)).toEqual({ welcomed: false, tips: true, seen: [] });
    expect(parseFirstUse('{"welcomed":"sim","seen":3}', false)).toEqual({ welcomed: false, tips: true, seen: [] });
  });
  it('mantém as dicas curtas', () => {
    for (const tip of Object.values(TOOL_TIPS)) expect(tip.length).toBeLessThanOrEqual(120);
  });
});
