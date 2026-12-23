import { tokenArtKey } from '../render/tokenArt';
import type { Token } from '../core/doc/objects';

/**
 * Miniaturas com corpo, uma por modelo de token (assets/miniaturas/<modelo>.glb),
 * geradas por tools/miniaturas-3d.mjs: pés em y = 0, viradas para +z e na altura
 * de um token de 1 célula. Cada uma só é baixada quando aparece na vista 3D.
 */
export const MINI_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../assets/miniaturas/*.glb', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.glb'.length), url]),
);

/** Como os tokens aparecem no 3D: personagem inteiro ou o peão (disco com o retrato). */
export type MiniStyle = 'corpo' | 'peao';

/** Miniatura do token. Quem tem imagem própria fica no peão, que mostra essa imagem. */
export function tokenBodyKey(t: Pick<Token, 'art' | 'template'>): string | undefined {
  if (!t.template || !Object.hasOwn(MINI_URLS, t.template)) return undefined;
  const art = tokenArtKey(t);
  return art === undefined || art === t.template ? t.template : undefined;
}

const KEY = 'atlas-board:miniaturas-3d';

export function loadMiniStyle(): MiniStyle {
  try { return localStorage.getItem(KEY) === 'peao' ? 'peao' : 'corpo'; } catch { return 'corpo'; }
}

export function saveMiniStyle(s: MiniStyle) {
  try { localStorage.setItem(KEY, s); } catch { /* armazenamento bloqueado: só não lembra */ }
}
