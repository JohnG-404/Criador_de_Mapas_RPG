import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { matches } from './search';

export interface Command {
  id: string;
  label: string;
  /** Grupo mostrado à direita: Ferramenta, Mapa, Terreno, Arquivo… */
  group: string;
  hint?: string;
  /** Palavras extras para a busca (sinônimos). */
  keywords?: string;
  run: () => void;
}

/** Busca de ações (Ctrl+K): acha ferramentas, terrenos, mapas e comandos pelo nome. */
export function CommandPalette({ commands, onClose }: { commands: Command[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useMemo(
    () => commands.filter((c) => matches(`${c.label} ${c.group} ${c.keywords ?? ''}`, query)).slice(0, 60),
    [commands, query],
  );

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const run = (c: Command) => { onClose(); window.setTimeout(c.run, 0); };

  return (
    <dialog ref={ref} className="dialog command-palette" aria-label="Buscar ação">
      <div className="search-field big">
        <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true"><path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" /></svg>
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={`${id}-list`}
          aria-activedescendant={list[active] ? `${id}-${list[active].id}` : undefined}
          aria-label="Buscar ação, ferramenta, terreno ou mapa"
          placeholder="Buscar ação, ferramenta, terreno ou mapa…"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(list.length - 1, a + 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            else if (e.key === 'Enter' && list[active]) { e.preventDefault(); run(list[active]); }
          }}
        />
      </div>
      <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label="Resultados" className="command-list">
        {list.map((c, i) => (
          <li
            key={c.id}
            id={`${id}-${c.id}`}
            data-i={i}
            role="option"
            aria-selected={i === active}
            className={i === active ? 'focused' : ''}
            onMouseEnter={() => setActive(i)}
            onClick={() => run(c)}
          >
            <span className="command-label">{c.label}</span>
            <span className="command-group">{c.group}</span>
            {c.hint && <kbd>{c.hint}</kbd>}
          </li>
        ))}
        {!list.length && <li className="empty" role="presentation">Nada encontrado para “{query}”.</li>}
      </ul>
      <p className="help">↑↓ escolher · Enter executar · Esc fechar</p>
    </dialog>
  );
}
