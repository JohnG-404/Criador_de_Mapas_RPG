import type { Layout } from '../layout';

/** Tela em que o dedo é o ponteiro principal (tablet), e não mouse ou touchpad. */
export const COARSE_POINTER = '(pointer: coarse)';

/**
 * Modo tablet do mestre. `choice` é o que ele escolheu (null: decide o app, pelo
 * tipo de tela). No celular não existe: o layout de celular já tem barra embaixo.
 */
export function tabletModeOn(choice: boolean | null, coarse: boolean, layout: Layout): boolean {
  return layout !== 'phone' && (choice ?? coarse);
}

export function subscribePointer(fn: () => void) {
  const q = window.matchMedia(COARSE_POINTER);
  q.addEventListener('change', fn);
  return () => q.removeEventListener('change', fn);
}

export const coarsePointer = () => window.matchMedia(COARSE_POINTER).matches;
