/*
 * Layout responsivo.
 * A barra, o painel e os diálogos usam `zoom: var(--ui-scale)`, então o espaço
 * que a interface realmente tem é a largura da janela dividida pela escala
 * escolhida em Acessibilidade. Media queries não enxergam essa escala, por isso
 * o tamanho efetivo vira um atributo em <html> (data-layout) que o CSS usa.
 */

export type Layout = 'phone' | 'compact' | 'medium' | 'wide';

/** Limites em px de interface (já divididos pela escala). */
export const LAYOUT_BREAKPOINTS = { phone: 760, compact: 1100, medium: 1480 } as const;

export function layoutFor(windowWidth: number, uiScale = 1): Layout {
  const scale = Number.isFinite(uiScale) && uiScale > 0 ? uiScale : 1;
  const w = windowWidth / scale;
  if (w < LAYOUT_BREAKPOINTS.phone) return 'phone';
  if (w < LAYOUT_BREAKPOINTS.compact) return 'compact';
  if (w < LAYOUT_BREAKPOINTS.medium) return 'medium';
  return 'wide';
}

export function applyLayout(root: HTMLElement = document.documentElement) {
  const scale = parseFloat(getComputedStyle(root).getPropertyValue('--ui-scale')) || 1;
  const next = layoutFor(window.innerWidth, scale);
  if (root.dataset.layout !== next) root.dataset.layout = next;
}

/** Recalcula ao redimensionar a janela (e na troca de orientação). */
export function installResponsiveLayout() {
  applyLayout();
  let frame = 0;
  window.addEventListener('resize', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => applyLayout());
  });
}

/** Layout atual (lido de data-layout em <html>), atualizado quando a janela muda. */
export function currentLayout(root: HTMLElement = document.documentElement): Layout {
  const v = root.dataset.layout;
  return v === 'phone' || v === 'compact' || v === 'medium' || v === 'wide' ? v : layoutFor(window.innerWidth);
}

export function subscribeLayout(fn: () => void, root: HTMLElement = document.documentElement) {
  const obs = new MutationObserver(fn);
  obs.observe(root, { attributes: true, attributeFilter: ['data-layout'] });
  return () => obs.disconnect();
}

/**
 * Regiões da tela na ordem do F6: barra de cima, ferramentas, opções, mapa,
 * painel lateral e barra de status (as que estiverem visíveis).
 */
export const REGION_ORDER = ['banner', 'tools', 'options', 'map', 'side', 'status', 'bottom'] as const;

export function nextRegion(current: string | null, visible: readonly string[], back = false): string | null {
  const list = REGION_ORDER.filter((r) => visible.includes(r));
  if (!list.length) return null;
  const i = current ? list.indexOf(current as (typeof REGION_ORDER)[number]) : -1;
  if (i < 0) return back ? list[list.length - 1] : list[0];
  return list[(i + (back ? -1 : 1) + list.length) % list.length];
}
