import { useEffect, useId, useRef, useState } from 'react';
import type { Editor, EditorState } from '../../editor/Editor';
import { UiIcon } from '../icons';
import { MapThumb } from './MapThumb';
import { matches } from './search';

/**
 * Seletor de mapa no centro da barra de cima: mostra sempre o mapa aberto e
 * onde estão os jogadores. Abre uma lista com busca para trocar de mapa.
 */
export function MapSwitcher({ editor, state, thumbs, open, onOpenChange, onAddMap }: {
  editor: Editor;
  state: EditorState;
  thumbs: Record<string, string>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddMap: () => void;
}) {
  void state.campaignVersion;
  void state.docVersion;
  const doc = editor.doc;
  const players = editor.playerDoc;
  const maps = editor.maps;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  // A lista de mapas do editor muda no lugar: filtra a cada render.
  const list = maps.filter((m) => matches(m.options.name, query));
  const together = doc === players;

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(Math.max(0, maps.indexOf(doc)));
    const t = window.setTimeout(() => input.current?.focus(), 0);
    const onDown = (e: PointerEvent) => {
      const el = e.target as Node;
      if (!pop.current?.contains(el) && !btn.current?.contains(el)) onOpenChange(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.clearTimeout(t); window.removeEventListener('pointerdown', onDown, true); };
    // Só ao abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = () => { onOpenChange(false); btn.current?.focus(); };
  const choose = (mapId: string) => { editor.switchMap(mapId); close(); };

  return (
    <div className="map-switch-wrap">
      <button
        ref={btn}
        className={`map-switch${together ? '' : ' apart'}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="map-switcher"
        title="Trocar de mapa (Ctrl+Alt+M)"
        onClick={() => onOpenChange(!open)}
      >
        <UiIcon name="maps" />
        <span className="map-switch-name">{doc.options.name}</span>
        {together
          ? <span className="chip chip-players"><UiIcon name="players" size={13} /><span className="chip-text">jogadores</span></span>
          : <span className="chip chip-apart" title={`Os jogadores estão em ${players.options.name}`}><UiIcon name="players" size={13} /><span className="chip-text">jogadores em: {players.options.name}</span></span>}
        {maps.length > 1 && <span className="chip chip-count">{maps.length} mapas</span>}
        <UiIcon name="chevronDown" size={16} />
        {/* O nome do botão começa pelo texto visível; o resto vai só para o leitor de tela. */}
        <span className="sr-only">. {together ? 'Os jogadores estão neste mapa' : `Os jogadores estão em ${players.options.name}`}. Trocar de mapa</span>
      </button>
      {open && (
        <div ref={pop} className="map-switch-pop" role="dialog" aria-label="Trocar de mapa" onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }}>
          <div className="search-field">
            <UiIcon name="search" size={16} />
            <input
              ref={input}
              role="combobox"
              aria-expanded="true"
              aria-controls={`${id}-list`}
              aria-activedescendant={list[active] ? `${id}-${list[active].id}` : undefined}
              aria-label="Buscar mapa"
              placeholder="Buscar mapa…"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(list.length - 1, a + 1)); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
                else if (e.key === 'Enter' && list[active]) { e.preventDefault(); choose(list[active].id); }
              }}
            />
          </div>
          <ul id={`${id}-list`} role="listbox" aria-label="Mapas da campanha" className="map-cards compact">
            {list.map((m, i) => (
              <li
                key={m.id}
                id={`${id}-${m.id}`}
                role="option"
                aria-selected={m === doc}
                className={`map-card${m === doc ? ' current' : ''}${i === active ? ' focused' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(m.id)}
              >
                <MapThumb src={thumbs[m.id]} />
                <span className="map-card-text">
                  <b>{m.options.name}</b>
                  <small>{m === doc ? 'aberto · ' : ''}{m.options.gridKind === 'hex' ? 'hex ' : ''}{m.options.cols}×{m.options.rows}</small>
                </span>
                {m === players && <span className="chip chip-players">jogadores</span>}
                {m !== players && maps.indexOf(m) < 9 && <kbd aria-hidden="true">Alt+{maps.indexOf(m) + 1}</kbd>}
              </li>
            ))}
            {!list.length && <li className="empty" role="presentation">Nenhum mapa com esse nome.</li>}
          </ul>
          <div className="map-switch-actions">
            <button onClick={() => { onOpenChange(false); onAddMap(); }}><UiIcon name="plus" />Adicionar mapa</button>
            <button
              className="primary"
              disabled={together}
              title={together ? 'Os jogadores já estão neste mapa' : undefined}
              onClick={() => { editor.showMapToPlayers(); close(); }}
            >
              <UiIcon name="players" />Levar os jogadores para cá
            </button>
          </div>
          <p className="map-switch-hint">↑↓ escolher · Enter abrir · Esc fechar</p>
        </div>
      )}
    </div>
  );
}
