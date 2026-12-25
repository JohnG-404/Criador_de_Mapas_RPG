import { TOOLS, type ToolId } from '../editor/Editor';

/** O que o app lembra do primeiro uso neste navegador. */
export interface FirstUse {
  /** A pessoa já passou pela tela de início. */
  welcomed: boolean;
  /** Mostrar uma dica na primeira vez que usar cada ferramenta. */
  tips: boolean;
  /** Ferramentas cuja dica já apareceu. */
  seen: ToolId[];
}

const KEY = 'atlas-board:primeiro-uso';

/** Quem já tinha um mapa salvo antes desta tela existir não é iniciante: nem tela, nem dicas. */
export function defaultFirstUse(hasMap: boolean): FirstUse {
  return { welcomed: hasMap, tips: !hasMap, seen: [] };
}

export function parseFirstUse(raw: string | null, hasMap: boolean): FirstUse {
  const base = defaultFirstUse(hasMap);
  try {
    const v = raw ? JSON.parse(raw) : null;
    if (!v || typeof v !== 'object') return base;
    return {
      welcomed: typeof v.welcomed === 'boolean' ? v.welcomed : base.welcomed,
      tips: typeof v.tips === 'boolean' ? v.tips : base.tips,
      seen: Array.isArray(v.seen) ? TOOLS.map((t) => t.id).filter((id) => v.seen.includes(id)) : [],
    };
  } catch {
    return base;
  }
}

export function loadFirstUse(hasMap: boolean): FirstUse {
  try { return parseFirstUse(localStorage.getItem(KEY), hasMap); } catch { return defaultFirstUse(hasMap); }
}

export function saveFirstUse(f: FirstUse) {
  try { localStorage.setItem(KEY, JSON.stringify(f)); } catch { /* armazenamento bloqueado: só não lembra */ }
}

/** Uma dica curta por ferramenta. Precisa valer para mouse e para toque. */
export const TOOL_TIPS: Record<ToolId, string> = {
  pan: 'Arraste para andar pelo mapa. Com as outras ferramentas, use o botão direito do mouse ou dois dedos na tela.',
  select: 'Clique num token, objeto ou texto para escolher e arraste para mover. Clicar numa porta abre ou fecha.',
  brush: 'Escolha um terreno nas opções e arraste no mapa para pintar. O tamanho e a forma do pincel também ficam ali.',
  eraser: 'Arraste para apagar o terreno. Objetos, paredes e tokens não são apagados.',
  bucket: 'Clique numa área para trocar de uma vez todo o terreno igual que está ligado a ela.',
  elevation: 'Arraste para subir ou baixar o chão. No 2D aparece como sombra; o botão 3D mostra a altura de verdade.',
  path: 'Escolha Estrada ou Rio nas opções e arraste. O traço fica suave sozinho e não segue as células.',
  wall: 'Arraste de um canto de célula a outro para levantar uma parede. Com Sala, um arraste só faz as quatro.',
  door: 'Clique na borda de uma célula para pôr uma porta. Clique de novo e ela volta a ser parede.',
  object: 'Escolha um objeto nas opções e clique no mapa para colocar. Para mover ou girar depois, use Selecionar.',
  token: 'Escolha um personagem ou inimigo nas opções e clique numa célula para colocar.',
  fog: 'Os jogadores não veem o que está coberto. Escolha Cobrir ou Revelar nas opções e arraste no mapa.',
  light: 'Escolha Claro, Penumbra ou Escuro para o mapa todo e clique no mapa para pôr tochas.',
  effects: 'Ligue chuva, névoa e som ambiente nas opções. Clique no chão para pôr um círculo mágico.',
  ruler: 'Arraste de uma célula a outra para medir. Nas opções há também cone, círculo, linha e quadrado, para magias.',
  note: 'Clique no mapa para prender um lembrete. Só você vê as notas, nunca os jogadores.',
  link: 'Clique numa célula para criar uma escada ou um portal até outro mapa da campanha. Só você vê o marcador.',
  label: 'Clique no mapa e escreva o nome de uma sala, rua ou região. Os jogadores também veem.',
};
