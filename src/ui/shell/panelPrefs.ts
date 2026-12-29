import type { SideTab } from './SidePanel';

/** Como o mestre deixou os painéis no monitor e no notebook (lembrado entre sessões). */
export interface PanelPrefs {
  options: boolean;
  side: boolean;
  sideTab: SideTab;
  /** Modo tablet do mestre; null: liga sozinho em tela de toque. */
  tablet: boolean | null;
}

const KEY = 'atlas-board:paineis';
const TABS: SideTab[] = ['campanha', 'camadas', 'dados', 'iniciativa'];
export const DEFAULT_PANEL_PREFS: PanelPrefs = { options: true, side: true, sideTab: 'campanha', tablet: null };

export function parsePanelPrefs(raw: string | null): PanelPrefs {
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') return { ...DEFAULT_PANEL_PREFS };
    return {
      options: typeof v.options === 'boolean' ? v.options : DEFAULT_PANEL_PREFS.options,
      side: typeof v.side === 'boolean' ? v.side : DEFAULT_PANEL_PREFS.side,
      sideTab: TABS.includes(v.sideTab) ? v.sideTab : DEFAULT_PANEL_PREFS.sideTab,
      tablet: typeof v.tablet === 'boolean' ? v.tablet : null,
    };
  } catch {
    return { ...DEFAULT_PANEL_PREFS };
  }
}

export function loadPanelPrefs(): PanelPrefs {
  try { return parsePanelPrefs(localStorage.getItem(KEY)); } catch { return { ...DEFAULT_PANEL_PREFS }; }
}

export function savePanelPrefs(p: PanelPrefs) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* armazenamento bloqueado: só não lembra */ }
}
