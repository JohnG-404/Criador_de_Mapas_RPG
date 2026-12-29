import { describe, expect, it } from 'vitest';
import { tabletModeOn } from './tabletMode';
import { parsePanelPrefs } from './panelPrefs';

describe('modo tablet', () => {
  it('sem escolha, liga sozinho em tela de toque e fica desligado com mouse', () => {
    for (const l of ['compact', 'medium', 'wide'] as const) {
      expect(tabletModeOn(null, true, l)).toBe(true);
      expect(tabletModeOn(null, false, l)).toBe(false);
    }
  });
  it('a escolha do mestre vale mais que o tipo de tela', () => {
    expect(tabletModeOn(true, false, 'wide')).toBe(true);
    expect(tabletModeOn(false, true, 'compact')).toBe(false);
  });
  it('no celular não existe: ele já tem barra embaixo', () => {
    expect(tabletModeOn(true, true, 'phone')).toBe(false);
  });
  it('a escolha é lembrada', () => {
    expect(parsePanelPrefs(null).tablet).toBeNull();
    expect(parsePanelPrefs('{"tablet":false}').tablet).toBe(false);
    expect(parsePanelPrefs('{"tablet":"sim"}').tablet).toBeNull();
  });
});
