import { getA11y } from '../ui/a11y/settings';

/** Aparência dos rótulos, igual no mapa 2D e na vista 3D: texto claro com contorno escuro. */
export const LABEL_WEIGHT = '700';
export const LABEL_FILL = '#fff6dc';
/** Largura do contorno em relação à altura da letra. */
export const LABEL_STROKE = { color: '#1b130a', width: 0.18 };

/** Fonte do tema, ou a mais legível se a pessoa escolheu outra em Acessibilidade. */
export function labelFont() {
  const { font } = getA11y();
  return font === 'legivel' ? '"Atkinson Hyperlegible", sans-serif' : font === 'simples' ? 'system-ui, sans-serif' : 'Cinzel, Georgia, serif';
}
