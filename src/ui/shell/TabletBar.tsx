import { useSyncExternalStore } from 'react';
import { MAX_BRUSH, MIN_BRUSH, TOOLS, type Editor, type EditorState, type ToolId } from '../../editor/Editor';
import { UiIcon } from '../icons';
import { RULER_SHAPES } from '../RulerPanel';
import { TOOL_ICONS, ToolIcon } from '../toolIcons';

export const POINT_ICON = 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z';

/** As ferramentas de mesa que ficam à mão; o resto está em Mais. */
const BAR_TOOLS: ToolId[] = ['select', 'fog', 'ruler'];
const toolName = (id: ToolId) => TOOLS.find((t) => t.id === id)!.name;

/**
 * Modo tablet: barra embaixo com o que o mestre usa durante a partida e, logo
 * acima, os ajustes rápidos da ferramenta escolhida.
 */
export function TabletBar({ editor, state, pointing, onPointing, optionsOpen, onOptions, initiativeOpen, onInitiative, moreOpen, onMore, unseen }: {
  editor: Editor;
  state: EditorState;
  pointing: boolean;
  onPointing: (on: boolean) => void;
  optionsOpen: boolean;
  onOptions: (open: boolean) => void;
  initiativeOpen: boolean;
  onInitiative: () => void;
  moreOpen: boolean;
  onMore: () => void;
  /** Rolagem nova que ainda não foi vista. */
  unseen: boolean;
}) {
  const pick = (id: ToolId) => {
    const again = !pointing && state.tool === id;
    onPointing(false);
    if (again) onOptions(!optionsOpen);
    else { editor.setTool(id); onOptions(false); }
  };
  return (
    <nav className="tablet-bar" aria-label="Mesa no tablet" data-region="bottom">
      {BAR_TOOLS.map((id) => {
        const on = !pointing && state.tool === id;
        return (
          <button key={id} type="button" aria-pressed={on} className={on ? 'active' : ''} onClick={() => pick(id)}>
            <ToolIcon d={TOOL_ICONS[id]} size={24} /><span>{toolName(id)}</span>
          </button>
        );
      })}
      <button type="button" aria-pressed={pointing} className={pointing ? 'active' : ''} onClick={() => { onOptions(false); onPointing(!pointing); }}>
        <ToolIcon d={POINT_ICON} size={24} /><span>Apontar</span>
      </button>
      <span className="tablet-sep" aria-hidden="true" />
      <button type="button" aria-expanded={initiativeOpen} className={initiativeOpen ? 'open' : ''} onClick={onInitiative}>
        <UiIcon name="sword" size={24} /><span>Iniciativa</span>
      </button>
      <button type="button" aria-expanded={moreOpen} className={moreOpen ? 'open' : ''} onClick={onMore} aria-label="Mais">
        <UiIcon name="menu" size={24} /><span>Mais</span>
        {unseen && <span className="dot" aria-label="rolagem nova" />}
      </button>
    </nav>
  );
}

/** Ajustes rápidos por cima do mapa: o que muda no meio da partida, sem abrir painel. */
export function TabletQuick({ editor, state, pointing, apart, onOptions }: {
  editor: Editor;
  state: EditorState;
  pointing: boolean;
  /** Nome do mapa dos jogadores, quando não é o aberto. */
  apart: string | null;
  onOptions: () => void;
}) {
  const overlay = useSyncExternalStore((fn) => editor.onOverlay(fn), () => editor.overlay);
  const { tool, fogMode, brushSize, rulerShape } = state;
  if (pointing) {
    return (
      <div className="tablet-quick" data-testid="tablet-quick">
        <p>{apart ? `Os jogadores estão em ${apart} e não veem o ponto daqui.` : 'Toque no mapa e os jogadores veem o ponto.'}</p>
      </div>
    );
  }
  // Selecionar sem nada marcado, e Mover, não têm o que ajustar no meio da partida.
  const selected = tool === 'select' && !!(state.area || state.selection);
  if ((tool === 'select' && !selected) || tool === 'pan') return null;
  return (
    <div className="tablet-quick" data-testid="tablet-quick" role="toolbar" aria-label={`Ajustes rápidos: ${toolName(tool)}`}>
      {tool === 'fog' && (
        <>
          <div className="tablet-segment" role="group" aria-label="Modo da névoa">
            {(['hide', 'reveal'] as const).map((m) => (
              <button key={m} type="button" aria-pressed={fogMode === m} className={fogMode === m ? 'active' : ''} onClick={() => editor.setFogMode(m)}>
                {m === 'hide' ? 'Cobrir' : 'Revelar'}
              </button>
            ))}
          </div>
          <div className="tablet-segment" role="group" aria-label="Tamanho do pincel">
            <button type="button" aria-label="Pincel menor" disabled={brushSize <= MIN_BRUSH} onClick={() => editor.setBrushSize(brushSize - 1)}>−</button>
            <output aria-label="Tamanho do pincel">{brushSize}</output>
            <button type="button" aria-label="Pincel maior" disabled={brushSize >= MAX_BRUSH} onClick={() => editor.setBrushSize(brushSize + 1)}>+</button>
          </div>
        </>
      )}
      {tool === 'ruler' && (
        <>
          <div className="tablet-segment shapes" role="group" aria-label="Formato da régua">
            {RULER_SHAPES.map((s) => (
              <button key={s.name} type="button" aria-pressed={rulerShape === s.id} className={rulerShape === s.id ? 'active' : ''} onClick={() => editor.setRulerShape(s.id)}>
                <ToolIcon d={s.icon} size={18} /><span>{s.name}</span>
              </button>
            ))}
          </div>
          <button type="button" disabled={!overlay.ruler} onClick={() => editor.clearRuler()}>Limpar</button>
        </>
      )}
      {tool !== 'fog' && tool !== 'ruler' && (
        <strong><ToolIcon d={TOOL_ICONS[tool]} size={18} />{selected ? 'Seleção' : toolName(tool)}</strong>
      )}
      <button type="button" onClick={onOptions} aria-label="Ajustes da ferramenta">Ajustes</button>
    </div>
  );
}
