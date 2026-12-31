/** Tempos (ms) de uma passada pelo mapa enorme. */
export interface Medidas { abrir: number; mover: number; pintar: number; tresD: number }

/** Quanto pode piorar em relação à base. */
export const PIORA_MAXIMA = 0.2;

/**
 * `folga`: diferença em ms abaixo da qual não se acusa piora (ruído).
 * `teto`: limite absoluto, bem acima do normal, que vale mesmo sem base.
 */
const REGRAS: Record<keyof Medidas, { nome: string; folga: number; teto: number }> = {
  abrir: { nome: 'Abrir o mapa', folga: 500, teto: 30_000 },
  mover: { nome: 'Redesenhar ao mexer a câmera', folga: 50, teto: 2000 },
  pintar: { nome: 'Pintar terreno', folga: 50, teto: 2000 },
  tresD: { nome: 'Abrir a vista 3D', folga: 1000, teto: 120_000 },
};

export const MEDIDAS = Object.keys(REGRAS) as (keyof Medidas)[];
export const nomeDe = (m: keyof Medidas) => REGRAS[m].nome;

/** O menor tempo de cada medida: máquina ocupada só atrasa, nunca adianta. */
export function melhor(rodadas: Medidas[]): Medidas {
  return Object.fromEntries(MEDIDAS.map((m) => [m, Math.min(...rodadas.map((r) => r[m]))])) as unknown as Medidas;
}

/** Devolve uma frase por medida reprovada; lista vazia quer dizer que passou. */
export function avaliar(agora: Medidas, base?: Medidas): string[] {
  return MEDIDAS.flatMap((m) => {
    const { nome, folga, teto } = REGRAS[m];
    const t = agora[m];
    if (t > teto) return [`${nome}: ${Math.round(t)} ms, acima do teto de ${teto} ms.`];
    const b = base?.[m];
    if (b !== undefined && t > b * (1 + PIORA_MAXIMA) && t - b > folga) {
      return [`${nome}: ${Math.round(t)} ms contra ${Math.round(b)} ms na base (${Math.round((t / b - 1) * 100)}% mais lento).`];
    }
    return [];
  });
}
