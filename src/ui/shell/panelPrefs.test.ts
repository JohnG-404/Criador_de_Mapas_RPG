import { describe, expect, it } from 'vitest';
import { DEFAULT_PANEL_PREFS, parsePanelPrefs } from './panelPrefs';

describe('preferências dos painéis', () => {
  it('usa o padrão quando não há nada salvo ou o valor é inválido', () => {
    expect(parsePanelPrefs(null)).toEqual(DEFAULT_PANEL_PREFS);
    expect(parsePanelPrefs('{quebrado')).toEqual(DEFAULT_PANEL_PREFS);
    expect(parsePanelPrefs('{"sideTab":"inventario","side":"sim"}')).toEqual(DEFAULT_PANEL_PREFS);
  });
  it('lê o que foi salvo', () => {
    expect(parsePanelPrefs('{"options":false,"side":true,"sideTab":"dados"}')).toEqual({ options: false, side: true, sideTab: 'dados', tablet: null });
  });
});
