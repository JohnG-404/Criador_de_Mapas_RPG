/** Favoritos e usados há pouco nos catálogos do mestre, lembrados neste navegador. */
export type CatalogKind = 'terrain' | 'object' | 'token';
export type ShelfView = 'all' | 'favorites' | 'recent';

type Lists = Record<CatalogKind, string[]>;
export interface Picks { favorites: Lists; recent: Lists }

const KEY = 'atlas-board:favoritos';
export const MAX_RECENT = 8;
const lists = (): Lists => ({ terrain: [], object: [], token: [] });
export const EMPTY_PICKS: Picks = { favorites: lists(), recent: lists() };

export function toggleFavorite(p: Picks, kind: CatalogKind, key: string): Picks {
  const cur = p.favorites[kind];
  const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
  return { ...p, favorites: { ...p.favorites, [kind]: next } };
}

export function addRecent(p: Picks, kind: CatalogKind, key: string): Picks {
  const cur = p.recent[kind];
  if (cur[0] === key) return p;
  const next = [key, ...cur.filter((k) => k !== key)].slice(0, MAX_RECENT);
  return { ...p, recent: { ...p.recent, [kind]: next } };
}

function parseLists(v: unknown, max = Infinity): Lists {
  const out = lists();
  for (const kind of Object.keys(out) as CatalogKind[]) {
    const a = (v as Partial<Lists> | null | undefined)?.[kind];
    if (Array.isArray(a)) out[kind] = [...new Set(a.filter((k): k is string => typeof k === 'string'))].slice(0, max);
  }
  return out;
}

export function parsePicks(raw: string | null): Picks {
  try {
    const v = raw ? JSON.parse(raw) : null;
    return { favorites: parseLists(v?.favorites), recent: parseLists(v?.recent, MAX_RECENT) };
  } catch {
    return { favorites: lists(), recent: lists() };
  }
}

/** O recorte do catálogo: favoritos na ordem do catálogo, recentes do mais novo ao mais antigo. */
export function shelve<T extends { key: string }>(items: readonly T[], p: Picks, kind: CatalogKind, view: ShelfView): readonly T[] {
  if (view === 'all') return items;
  if (view === 'favorites') return items.filter((i) => p.favorites[kind].includes(i.key));
  return p.recent[kind].flatMap((k) => items.filter((i) => i.key === k));
}

let current: Picks | null = null;
const listeners = new Set<() => void>();
function commit(next: Picks) {
  if (next === current) return;
  current = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* armazenamento bloqueado: só não lembra */ }
  listeners.forEach((fn) => fn());
}

export const picksStore = {
  subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  get(): Picks {
    if (!current) {
      try { current = parsePicks(localStorage.getItem(KEY)); } catch { current = parsePicks(null); }
    }
    return current;
  },
  toggle(kind: CatalogKind, key: string) { commit(toggleFavorite(picksStore.get(), kind, key)); },
  use(kind: CatalogKind, key: string) { commit(addRecent(picksStore.get(), kind, key)); },
};
