import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { OBJECT_ASSETS } from '../../core/doc/objects';
import { TERRAINS } from '../../core/doc/terrain';
import { picksStore, shelve, type CatalogKind, type ShelfView } from './favorites';

const VIEWS: [ShelfView, string][] = [['all', 'Todos'], ['favorites', 'Favoritos'], ['recent', 'Recentes']];
const EMPTY: Record<Exclude<ShelfView, 'all'>, string> = {
  favorites: 'Nenhum favorito aqui. Em Todos, toque na estrela de um item para guardar.',
  recent: 'Nada usado ainda. O que você escolher aparece aqui.',
};

/** Recorte escolhido de um catálogo: todos, favoritos ou recentes. */
export function useShelf(kind: CatalogKind) {
  const picks = useSyncExternalStore(picksStore.subscribe, picksStore.get);
  const [view, setView] = useState<ShelfView>('all');
  const pick = <T extends { key: string }>(items: readonly T[]) => shelve(items, picks, kind, view);
  return { kind, view, setView, pick };
}

type Shelf = ReturnType<typeof useShelf>;

export function ShelfTabs({ shelf, label }: { shelf: Shelf; label: string }) {
  return (
    <div className="segmented three" role="group" aria-label={label}>
      {VIEWS.map(([v, name]) => (
        <button key={v} aria-pressed={shelf.view === v} className={shelf.view === v ? 'active' : ''} onClick={() => shelf.setView(v)}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** Aviso do recorte vazio; com busca digitada, quem avisa é a busca. */
export function ShelfEmpty({ shelf, items }: { shelf: Shelf; items: readonly { key: string }[] }) {
  if (shelf.view === 'all' || shelf.pick(items).length) return null;
  return <p className="help">{EMPTY[shelf.view]}</p>;
}

/** Um item do catálogo com a estrela de favorito por cima. */
export function FavCell({ kind, itemKey, name, children }: { kind: CatalogKind; itemKey: string; name: string; children: ReactNode }) {
  const picks = useSyncExternalStore(picksStore.subscribe, picksStore.get);
  const on = picks.favorites[kind].includes(itemKey);
  return (
    <div className="fav-cell" onClick={(e) => { if (!(e.target as HTMLElement).closest('.fav-star')) picksStore.use(kind, itemKey); }}>
      {children}
      <button
        type="button"
        className="fav-star"
        aria-label={`Favoritar ${name}`}
        aria-pressed={on}
        title={on ? `Tirar ${name} dos favoritos` : `Favoritar ${name}`}
        onClick={() => picksStore.toggle(kind, itemKey)}
      >
        <svg viewBox="0 0 24 24" width={14} height={14} aria-hidden="true" focusable="false">
          <path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      </button>
    </div>
  );
}

/**
 * Anota como recente o que for escolhido fora do painel (teclas 1–9, busca de ações).
 * Só conta mudança: o que já vem escolhido ao abrir o app não entra.
 */
export function useRecentPicks({ terrain, objectAsset, tokenTemplate }: { terrain: number; objectAsset: string; tokenTemplate: string | null }) {
  const prev = useRef({ terrain, objectAsset, tokenTemplate });
  useEffect(() => {
    const was = prev.current;
    prev.current = { terrain, objectAsset, tokenTemplate };
    const t = TERRAINS.find((x) => x.id === terrain);
    if (was.terrain !== terrain && t) picksStore.use('terrain', t.key);
    // Imagens próprias ficam no mapa, não no catálogo.
    if (was.objectAsset !== objectAsset && OBJECT_ASSETS.some((a) => a.key === objectAsset)) picksStore.use('object', objectAsset);
    if (was.tokenTemplate !== tokenTemplate && tokenTemplate) picksStore.use('token', tokenTemplate);
  }, [terrain, objectAsset, tokenTemplate]);
}
