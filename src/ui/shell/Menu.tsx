import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { UiIcon, type IconName } from '../icons';

export interface MenuItem {
  id: string;
  label: string;
  icon?: IconName;
  /** Texto curto à direita, como um atalho ("Ctrl+S") ou um estado ("2 online"). */
  hint?: string;
  title?: string;
  disabled?: boolean;
  danger?: boolean;
  separatorBefore?: boolean;
  /** O menu continua aberto depois de escolher (ex.: girar várias vezes). */
  keepOpen?: boolean;
  onSelect: () => void;
}

/**
 * O menu em si (padrão menu da WAI-ARIA), no <body> para não ser cortado por
 * painéis com rolagem: setas, Home, End, Esc e a primeira letra movem o foco;
 * Tab ou um clique fora fecham.
 */
export function MenuPopup({ id, items, menuRef, labelledBy, label, className = '', style, isAnchor, onClose }: {
  id?: string;
  items: MenuItem[];
  menuRef: RefObject<HTMLDivElement | null>;
  labelledBy?: string;
  label?: string;
  className?: string;
  style: CSSProperties;
  /** Cliques aqui não fecham o menu (ex.: o botão que o abriu). */
  isAnchor?: (t: Node) => boolean;
  /** `focus`: devolver o foco para quem abriu o menu. */
  onClose: (focus: boolean) => void;
}) {
  const live = useRef({ isAnchor, onClose });
  live.current = { isAnchor, onClose };
  const menuItems = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])];
  const focusItem = (i: number) => {
    const list = menuItems();
    if (list.length) list[(i + list.length) % list.length].focus();
  };

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => focusItem(0));
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !live.current.isAnchor?.(t)) live.current.onClose(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => { window.cancelAnimationFrame(raf); window.removeEventListener('pointerdown', onDown, true); };
  }, []);

  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = menuItems();
    const cur = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') focusItem(cur + 1);
    else if (e.key === 'ArrowUp') focusItem(cur - 1);
    else if (e.key === 'Home') focusItem(0);
    else if (e.key === 'End') focusItem(list.length - 1);
    else if (e.key === 'Escape') onClose(true);
    else if (e.key === 'Tab') { onClose(false); return; }
    else if (e.key.length === 1 && /\S/.test(e.key)) {
      const k = e.key.toLowerCase();
      const next = list.findIndex((el, i) => i > cur && el.textContent?.trim().toLowerCase().startsWith(k));
      const first = list.findIndex((el) => el.textContent?.trim().toLowerCase().startsWith(k));
      if (next >= 0) focusItem(next); else if (first >= 0) focusItem(first);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return createPortal(
    <div ref={menuRef} id={id} role="menu" aria-labelledby={labelledBy} aria-label={label} className={`menu-pop ${className}`} style={style} onKeyDown={onMenuKey}>
      {items.map((it) => (
        <div key={it.id} className="menu-group">
          {it.separatorBefore && <div role="separator" className="menu-sep" />}
          <button
            role="menuitem"
            tabIndex={-1}
            className={it.danger ? 'danger-item' : ''}
            aria-disabled={it.disabled || undefined}
            aria-keyshortcuts={it.hint?.startsWith('Ctrl+') ? it.hint.replace('Ctrl+', 'Control+') : undefined}
            title={it.title}
            onClick={() => {
              if (it.disabled) return;
              if (!it.keepOpen) onClose(false);
              it.onSelect();
            }}
          >
            {it.icon ? <UiIcon name={it.icon} /> : <span className="menu-icon-gap" aria-hidden="true" />}
            <span className="menu-label">{it.label}</span>
            {it.hint && <span className="menu-hint" aria-hidden="true">{it.hint}</span>}
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Botão que abre um menu (padrão menu button da WAI-ARIA). */
export function MenuButton({ items, children, label, className = '', title, align = 'start', testId }: {
  items: MenuItem[];
  /** Conteúdo visível do botão. */
  children: ReactNode;
  /** Nome acessível do botão, quando o conteúdo é só um ícone. */
  label?: string;
  className?: string;
  title?: string;
  align?: 'start' | 'end';
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();

  const close = useCallback((focusButton = true) => {
    setOpen(false);
    if (focusButton) btn.current?.focus();
  }, []);

  // Posicionado junto do botão, abrindo para cima se não couber embaixo.
  useLayoutEffect(() => {
    if (!open) { setPos({ visibility: 'hidden' }); return; }
    const b = btn.current?.getBoundingClientRect();
    const m = menu.current;
    if (!b || !m) return;
    const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
    const h = m.getBoundingClientRect().height;
    const below = window.innerHeight - b.bottom;
    const up = below < h + 8 && b.top > below;
    const next: CSSProperties = { visibility: 'visible' };
    if (up) next.bottom = (window.innerHeight - b.top + 4) / z; else next.top = (b.bottom + 4) / z;
    if (align === 'end') next.right = Math.max(4, window.innerWidth - b.right) / z;
    else next.left = Math.max(4, Math.min(b.left, window.innerWidth - m.getBoundingClientRect().width - 4)) / z;
    next.maxHeight = `calc(${(up ? b.top : below) / z}px - 12px)`;
    setPos(next);
  }, [open, align]);

  return (
    <div className={`menu-wrap${open ? ' open' : ''}`}>
      <button
        ref={btn}
        id={`${id}-btn`}
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={label}
        title={title}
        data-testid={testId}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); }
        }}
      >
        {children}
      </button>
      {open && (
        <MenuPopup
          id={id}
          items={items}
          menuRef={menu}
          labelledBy={`${id}-btn`}
          className={align}
          style={pos}
          isAnchor={(t) => !!btn.current?.contains(t)}
          onClose={close}
        />
      )}
    </div>
  );
}
