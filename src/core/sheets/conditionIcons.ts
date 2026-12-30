/**
 * Ícones das condições das fichas, desenhados no token (mapa) e ao lado do nome
 * (ficha, painéis). Cada um tem um desenho próprio: dá para saber qual é pela
 * forma, sem depender de cor.
 *
 * São traços (sem preenchimento) numa caixa de 24×24, em comandos de caminho SVG.
 */
import type { Token } from '../doc/objects';

export const CONDITION_ICONS: Record<string, string> = {
  // D&D 5e
  Agarrado: 'M9 4 C3 6 3 18 9 20 M15 4 C21 6 21 18 15 20 M8 12 L16 12', // duas garras segurando
  Amedrontado: 'M5 21 L5 11 C5 1 19 1 19 11 L19 21 L15.5 18 L12 21 L8.5 18 Z M9 10 L9.5 10 M14.5 10 L15 10', // fantasma
  Atordoado: 'M12 2 L15 9 L22 9 L16.5 13.5 L18.5 21 L12 16.5 L5.5 21 L7.5 13.5 L2 9 L9 9 Z', // estrela
  Caído: 'M12 3 L12 14 M7 10 L12 15 L17 10 M4 20 L20 20', // seta para o chão
  Cego: 'M2 12 C7 4 17 4 22 12 C17 20 7 20 2 12 Z M4 21 L20 3', // olho riscado
  Contido: 'M8 3 L8 21 M16 3 L16 21 M3 8 L21 8 M3 16 L21 16', // rede
  Enfeitiçado: 'M12 21 C-4 11 5 -2 12 7 C19 -2 28 11 12 21 Z', // coração
  Envenenado: 'M9 3 L15 3 M10 3 L10 9 L4 19 Q3 21 6 21 L18 21 Q21 21 20 19 L14 9 L14 3 M7 15 L17 15', // frasco
  Exausto: 'M5 3 L19 3 M5 21 L19 21 M7 3 C7 9 17 15 17 21 M17 3 C17 9 7 15 7 21', // ampulheta
  Incapacitado: 'M12 3 C24 3 24 21 12 21 C0 21 0 3 12 3 Z M6 6 L18 18', // proibido
  Inconsciente: 'M3 10 L11 10 L3 20 L11 20 M13 3 L21 3 L13 12 L21 12', // Zz
  Invisível: 'M10 3 L14 3 M18 5 L20 8 M21 11 L21 14 M19 18 L16 20 M13 21 L10 21 M6 19 L4 16 M3 13 L3 10 M5 6 L8 4', // contorno tracejado
  Paralisado: 'M14 2 L5 13 L11 13 L9 22 L19 10 L13 10 Z', // raio
  Petrificado: 'M3 20 L5 11 L10 5 L16 7 L21 14 L20 20 Z M10 5 L12 12 L21 14', // pedra
  Surdo: 'M7 9 C7 1 18 1 18 9 C18 14 13 14 13 18 C13 22 8 22 8 19 M4 21 L21 3', // orelha riscada
  Vantagem: 'M5 12 L12 5 L19 12 M5 20 L12 13 L19 20', // duas setas para cima
  Desvantagem: 'M5 4 L12 11 L19 4 M5 12 L12 19 L19 12', // duas setas para baixo
  // Horror investigativo (as que não repetem o D&D)
  Abalado: 'M3 8 L7 5 L11 8 L15 5 L21 8 M3 17 L7 14 L11 17 L15 14 L21 17', // tremor
  Apavorado: 'M8 3 L8 14 M16 3 L16 14 M8 19 L8 21 M16 19 L16 21', // !!
  Enlouquecendo: 'M12 12 C14 10 16 13 14 15 C10 18 6 13 9 9 C13 4 21 8 20 14 C18 23 3 22 3 12', // espiral
  Fraco: 'M3 7 L18 7 L18 17 L3 17 Z M21 10 L21 14 M7 10 L7 14', // bateria quase vazia
  Lento: 'M12 3 C24 3 24 21 12 21 C0 21 0 3 12 3 Z M12 7 L12 12 L16 14', // relógio
  Machucado: 'M9 3 L15 3 L15 9 L21 9 L21 15 L15 15 L15 21 L9 21 L9 15 L3 15 L3 9 L9 9 Z', // cruz de curativo
  Morrendo: 'M6 16 C0 10 4 2 12 2 C20 2 24 10 18 16 L18 21 L6 21 Z M8 10 L10 10 M14 10 L16 10 M10 17 L10 21 M14 17 L14 21', // caveira
  Sangrando: 'M12 2 C16 9 19 12 19 15 C19 24 5 24 5 15 C5 12 8 9 12 2 Z', // gota
};

/** Para uma condição que não está nas listas (arquivo editado à mão): um "?". */
export const UNKNOWN_CONDITION_ICON = 'M7 8 C7 1 17 1 17 8 C17 12 12 12 12 16 M12 20 L12 21';

export const conditionIcon = (name: string): string =>
  Object.hasOwn(CONDITION_ICONS, name) ? CONDITION_ICONS[name] : UNKNOWN_CONDITION_ICON;

/**
 * Condições que aparecem no token. Para os jogadores, só as dos personagens deles
 * (a mesma regra da barra de PV): o que o mestre marcou num inimigo não aparece.
 */
export function shownConditions(t: Pick<Token, 'sheet' | 'pc'>, playerView: boolean): string[] {
  return playerView && !t.pc ? [] : (t.sheet?.conds ?? []);
}

export interface ConditionBadge {
  /** Condição do selo; sem ela, é o selo "+N" das que não couberam. */
  name?: string;
  more?: number;
  /** Centro do selo, a partir do centro do token. */
  x: number;
  y: number;
  /** Raio do selo. */
  r: number;
}

/**
 * Onde ficam os selos: na borda de baixo do token, abrindo para os lados (o
 * retrato continua visível e a barra de PV fica livre em cima).
 */
export function conditionBadges(conds: string[], tokenRadius: number, cell: number): ConditionBadge[] {
  if (!conds.length) return [];
  const r = cell * 0.21;
  // Ângulo que um selo ocupa na borda, para não encavalar no vizinho.
  const step = 2 * Math.asin(Math.min(1, r / tokenRadius));
  // Os selos vão até pouco acima do meio do token, sem chegar na barra de PV.
  const max = Math.max(1, Math.floor((Math.PI * 1.3) / step) + 1);
  const items: Pick<ConditionBadge, 'name' | 'more'>[] = conds.length <= max
    ? conds.map((name) => ({ name }))
    : [...conds.slice(0, max - 1).map((name) => ({ name })), { more: conds.length - max + 1 }];
  return items.map((item, i) => {
    // Primeiro à esquerda, último à direita, centrados embaixo.
    const a = Math.PI / 2 + ((items.length - 1) / 2 - i) * step;
    return { ...item, x: Math.cos(a) * tokenRadius, y: Math.sin(a) * tokenRadius, r };
  });
}
