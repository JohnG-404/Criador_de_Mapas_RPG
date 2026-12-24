import { useRef } from 'react';
import { TOOLS, type Editor, type ToolId } from '../../editor/Editor';
import { TOOL_ICONS, ToolIcon } from '../toolIcons';

/** As 18 ferramentas em quatro grupos, na ordem em que aparecem no trilho. */
export const TOOL_GROUPS: { name: string; tools: ToolId[] }[] = [
  { name: 'Ver', tools: ['pan', 'select'] },
  { name: 'Pintar', tools: ['brush', 'eraser', 'bucket', 'path', 'elevation'] },
  { name: 'Construir', tools: ['wall', 'door', 'object', 'link', 'label'] },
  { name: 'Mesa', tools: ['token', 'fog', 'light', 'effects', 'ruler', 'note'] },
];

const SHORT: Partial<Record<ToolId, string>> = { pan: 'Mover', path: 'Estrada' };
const ORDER = TOOL_GROUPS.flatMap((g) => g.tools);

/**
 * Trilho de ferramentas: um grupo de rádio com foco itinerante. As setas
 * andam pelas ferramentas (e escolhem), Home e End vão às pontas.
 */
export function ToolRail({ editor, tool, onPick, onToggleOptions, optionsOpen }: {
  editor: Editor;
  tool: ToolId;
  /** Chamado depois de escolher (o celular fecha a folha). */
  onPick?: (t: ToolId, sameAsBefore: boolean) => void;
  onToggleOptions?: () => void;
  optionsOpen?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const pick = (id: ToolId, focus = false) => {
    const same = id === tool;
    editor.setTool(id);
    onPick?.(id, same);
    if (focus) window.requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(`[data-tool="${id}"]`)?.focus());
  };
  const onKey = (e: React.KeyboardEvent) => {
    const i = ORDER.indexOf(tool);
    let next = -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') next = (i + 1) % ORDER.length;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') next = (i - 1 + ORDER.length) % ORDER.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = ORDER.length - 1;
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    pick(ORDER[next], true);
  };

  return (
    <div className="rail-inner">
      {onToggleOptions && (
        <button
          className={`rail-options-toggle${optionsOpen ? ' active' : ''}`}
          aria-pressed={!!optionsOpen}
          onClick={onToggleOptions}
          aria-label="Opções da ferramenta"
          title="Opções da ferramenta (Ctrl+[)"
        >
          <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
          <span>Opções</span>
        </button>
      )}
      <div ref={root} className="tool-rail" role="radiogroup" aria-label="Ferramenta" aria-orientation="vertical" onKeyDown={onKey}>
        {TOOL_GROUPS.map((g) => (
          <div key={g.name} className="rail-group" role="presentation">
            <span className="rail-group-name" aria-hidden="true">{g.name}</span>
            {g.tools.map((id) => {
              const t = TOOLS.find((x) => x.id === id)!;
              const on = tool === id;
              return (
                <button
                  key={id}
                  data-tool={id}
                  role="radio"
                  aria-checked={on}
                  aria-label={t.name}
                  aria-keyshortcuts={t.key.toUpperCase()}
                  tabIndex={on ? 0 : -1}
                  className={on ? 'active' : ''}
                  onClick={() => pick(id)}
                  title={`${t.name} (${t.key.toUpperCase()})`}
                >
                  <ToolIcon d={TOOL_ICONS[id]} />
                  <span className="rail-label" aria-hidden="true">{SHORT[id] ?? t.name}</span>
                  <span className="rail-key" aria-hidden="true">{t.key.toUpperCase()}</span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
