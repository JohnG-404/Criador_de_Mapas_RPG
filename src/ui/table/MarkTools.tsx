import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import type { MarkMode, PlayerMarker } from '../../online/marks';
import type { PlayerSeat } from '../../online/seats';
import type { MapView } from '../../render/MapView';
import { getA11y } from '../a11y/settings';
import { RULER_SHAPES } from '../RulerPanel';
import { TOOL_ICONS, ToolIcon } from '../toolIcons';

const MODES: readonly { id: MarkMode; name: string; key: string; icon: string; help: string }[] = [
  { id: 'mover', name: 'Mover', key: 'h', icon: TOOL_ICONS.pan, help: 'Arrastar o mapa e o seu personagem' },
  { id: 'apontar', name: 'Apontar', key: 'p', icon: 'M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11zM12 7.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z', help: 'Clique ou toque num lugar: todos veem' },
  { id: 'medir', name: 'Medir', key: 'm', icon: TOOL_ICONS.ruler, help: 'Arraste de uma célula a outra: todos veem a distância ou a área de efeito. Esc apaga' },
];

/** Sala online, tela do jogador: mover, apontar e medir no mapa. */
export function MarkTools({ seat, marker, view }: { seat: PlayerSeat; marker: PlayerMarker; view: RefObject<MapView | null> }) {
  useSyncExternalStore(seat.subscribe, seat.getVersion);
  useSyncExternalStore(marker.subscribe, marker.getVersion);
  const { canMark } = seat;
  const { mode } = marker;

  useEffect(() => { view.current?.refreshCursor(); }, [mode, view]);
  // Saiu da sala, ou o app do mestre não conhece as marcas: volta a mover.
  useEffect(() => {
    if (!canMark) marker.setMode('mover');
    return () => marker.setMode('mover');
  }, [canMark, marker]);
  useEffect(() => {
    if (!canMark) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (e.key === 'Escape') { if (!marker.clear()) marker.setMode('mover'); return; }
      const m = getA11y().letterShortcuts && MODES.find((x) => x.key === e.key.toLowerCase());
      if (m) { marker.setMode(m.id); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canMark, marker]);

  if (!canMark) return null;
  return (
    <div className="mark-dock">
    {mode === 'medir' && (
      <div className="mark-tools mark-shapes" role="group" aria-label="Formato da medida">
        {RULER_SHAPES.map((s) => (
          <button key={s.name} type="button" className={s.id === marker.shape ? 'active' : ''} aria-pressed={s.id === marker.shape}
            title={s.name} onClick={() => marker.setShape(s.id)}>
            <ToolIcon d={s.icon} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
    )}
    <div className="mark-tools" role="group" aria-label="Ferramentas do mapa">
      {MODES.map((m) => (
        <button key={m.id} type="button" className={m.id === mode ? 'active' : ''} aria-pressed={m.id === mode}
          title={`${m.help} (${m.key.toUpperCase()})`} onClick={() => marker.setMode(m.id)}>
          <ToolIcon d={m.icon} />
          <span>{m.name}</span>
        </button>
      ))}
    </div>
    </div>
  );
}
