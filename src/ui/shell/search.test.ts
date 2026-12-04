import { describe, expect, it } from 'vitest';
import { fold, matches } from './search';

describe('busca nos painéis', () => {
  it('ignora acentos e maiúsculas', () => {
    expect(fold('  Água Rasa ')).toBe('agua rasa');
    expect(matches('Piso de pedra', 'PEDRA')).toBe(true);
    expect(matches('Água', 'agua')).toBe(true);
  });
  it('exige todas as palavras', () => {
    expect(matches('Calçamento com musgo', 'calc musgo')).toBe(true);
    expect(matches('Calçamento com musgo', 'calc areia')).toBe(false);
    expect(matches('Qualquer', '')).toBe(true);
  });
});
