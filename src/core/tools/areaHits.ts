import type { MapDocument } from '../doc/MapDocument';
import type { Token } from '../doc/objects';
import type { Point } from '../grid/GridSystem';
import { areaLabel, effectArea, tokensInArea, type AreaShape, type EffectArea } from './effectArea';

export interface AreaHits { area: EffectArea; tokens: Token[]; text: string }

/**
 * Área de efeito de `a` até `b`, os tokens atingidos e o texto da etiqueta: o
 * mesmo para o mapa 2D e a vista 3D. `shown` diz quais tokens podem ser
 * destacados nesta tela. Null enquanto a área não tem tamanho.
 */
export function describeArea(doc: MapDocument, shape: AreaShape, a: Point, b: Point, shown: (t: Token) => boolean): AreaHits | null {
  const area = effectArea(doc.grid, shape, a, b);
  if (!area) return null;
  const tokens = tokensInArea(doc.grid, area, doc.tokens.all()).filter(shown);
  const n = tokens.length;
  return { area, tokens, text: `${areaLabel(area, doc.options.cellMeters)}${n ? ` · ${n.toLocaleString('pt-BR')} ${n === 1 ? 'token' : 'tokens'}` : ''}` };
}
