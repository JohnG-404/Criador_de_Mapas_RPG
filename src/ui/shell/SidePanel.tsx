import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Token } from '../../core/doc/objects';
import type { Editor, EditorState } from '../../editor/Editor';
import type { CombatDesk } from '../../editor/combat';
import type { DiceTable } from '../../table/DiceTable';
import { MapsPanel } from '../CampaignPanel';
import { UiIcon, type IconName } from '../icons';
import { DicePanel } from '../table/DicePanel';
import { InitiativePanel } from '../table/InitiativePanel';
import { LayersPanel } from '../LayersPanel';

export type SideTab = 'campanha' | 'camadas' | 'dados' | 'iniciativa';

export const SIDE_TABS: { id: SideTab; name: string; icon: IconName; key: string }[] = [
  { id: 'campanha', name: 'Campanha', icon: 'maps', key: 'C' },
  { id: 'camadas', name: 'Camadas', icon: 'layers', key: 'L' },
  { id: 'dados', name: 'Dados', icon: 'dice', key: 'D' },
  { id: 'iniciativa', name: 'Iniciativa', icon: 'sword', key: 'I' },
];

/** Avisa quando chega uma rolagem com a aba Dados escondida. */
export function useUnseenRolls(dice: DiceTable, visible: boolean) {
  const version = useSyncExternalStore(dice.subscribe, dice.getVersion);
  const seen = useRef(version);
  if (visible) seen.current = version;
  return !visible && version !== seen.current;
}

/**
 * Barra lateral direita: Campanha, Camadas, Dados e Iniciativa em abas.
 * Recolhida, vira uma faixa de ícones que abre direto na aba.
 */
export function SidePanel({ editor, state, dice, thumbs, tab, open, onTab, onToggle, onFocusPoint, onFocusToken, combat, onAttack, mode }: {
  editor: Editor;
  state: EditorState;
  dice: DiceTable;
  thumbs: Record<string, string>;
  tab: SideTab;
  open: boolean;
  onTab: (t: SideTab) => void;
  onToggle: (open: boolean) => void;
  onFocusPoint: (p: { x: number; y: number }) => void;
  onFocusToken: (t: Token) => void;
  combat?: CombatDesk;
  onAttack?: (tokenId: string, attack: number) => void;
  /** panel: barra fixa; drawer: gaveta do tablet; sheet: folha do celular. */
  mode: 'panel' | 'drawer' | 'sheet';
}) {
  const unseen = useUnseenRolls(dice, open && tab === 'dados');
  const tabRefs = useRef<Partial<Record<SideTab, HTMLButtonElement | null>>>({});
  const [focusTab, setFocusTab] = useState<SideTab | null>(null);
  useEffect(() => {
    if (focusTab) { tabRefs.current[focusTab]?.focus(); setFocusTab(null); }
  }, [focusTab]);

  const onTabKey = (e: React.KeyboardEvent) => {
    const i = SIDE_TABS.findIndex((t) => t.id === tab);
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % SIDE_TABS.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + SIDE_TABS.length) % SIDE_TABS.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = SIDE_TABS.length - 1;
    if (n < 0) return;
    e.preventDefault();
    onTab(SIDE_TABS[n].id);
    setFocusTab(SIDE_TABS[n].id);
  };

  if (!open && mode === 'sheet') return null;
  if (!open) {
    // Faixa de ícones: cada um abre a barra naquela aba.
    return (
      <div className="side-strip" role="toolbar" aria-label="Painéis da campanha e da mesa" aria-orientation="vertical">
        <button className="strip-btn" onClick={() => onToggle(true)} aria-label="Abrir painel lateral" title="Abrir painel (Ctrl+])">
          <UiIcon name="chevronLeft" />
        </button>
        {SIDE_TABS.map((t) => (
          <button
            key={t.id}
            className="strip-btn"
            onClick={() => { onTab(t.id); onToggle(true); }}
            aria-label={t.name}
            title={`${t.name} (Ctrl+Alt+${t.key})`}
          >
            <UiIcon name={t.icon} />
            {t.id === 'dados' && unseen && <span className="dot" aria-label="rolagem nova" />}
            {t.id === 'campanha' && editor.maps.length > 1 && <span className="count-badge" aria-hidden="true">{editor.maps.length}</span>}
          </button>
        ))}
      </div>
    );
  }

  const current = SIDE_TABS.find((t) => t.id === tab)!;
  return (
    <div className="side-inner">
      <div className="side-tabs">
        {/* O botão de fechar fica fora da lista de abas. */}
        <div className="tab-list" role="tablist" aria-label="Campanha e mesa" onKeyDown={onTabKey}>
          {SIDE_TABS.map((t) => (
            <button
              key={t.id}
              ref={(el) => { tabRefs.current[t.id] = el; }}
              id={`side-tab-${t.id}`}
              role="tab"
              aria-selected={tab === t.id}
              aria-controls="side-tabpanel"
              tabIndex={tab === t.id ? 0 : -1}
              className={tab === t.id ? 'active' : ''}
              onClick={() => onTab(t.id)}
              title={`${t.name} (Ctrl+Alt+${t.key})`}
            >
              <UiIcon name={t.icon} />
              <span>{t.name}</span>
              {t.id === 'dados' && unseen && <span className="dot" aria-label="rolagem nova" />}
              {t.id === 'campanha' && editor.maps.length > 1 && <span className="count-badge" aria-hidden="true">{editor.maps.length}</span>}
            </button>
          ))}
        </div>
        <button
          className="side-close"
          onClick={() => onToggle(false)}
          aria-label={mode === 'panel' ? 'Recolher painel lateral' : 'Fechar painel'}
          title={mode === 'panel' ? 'Recolher (Ctrl+])' : 'Fechar (Esc)'}
        >
          <UiIcon name={mode === 'panel' ? 'chevronRight' : 'close'} />
        </button>
      </div>
      <div className="side-body" id="side-tabpanel" role="tabpanel" aria-labelledby={`side-tab-${current.id}`} tabIndex={-1}>
        {tab === 'campanha' && <MapsPanel editor={editor} state={state} thumbs={thumbs} onFocusPoint={onFocusPoint} />}
        {tab === 'camadas' && <LayersPanel editor={editor} state={state} />}
        {tab === 'dados' && <div className="dock-body"><DicePanel dice={dice} /></div>}
        {tab === 'iniciativa' && <div className="dock-body"><InitiativePanel editor={editor} docVersion={state.docVersion} dice={dice} gm onFocus={onFocusToken} combat={combat} onAttack={onAttack} /></div>}
      </div>
    </div>
  );
}
