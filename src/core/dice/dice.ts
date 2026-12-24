/**
 * Interpreta e rola expressões de dados: "d20", "2d6+3", "d%" e também
 *  - manter ou descartar: "4d6kh3", "2d20kl1", "4d6dl1" (sem número, vale 1);
 *  - dados que explodem: "3d6!" (no máximo) ou "1d10!>=9" (a partir de um valor);
 *  - "d20+5 vantagem" e "desvantagem+3", que viram 2d20kh1 e 2d20kl1.
 * Portado do rolador de dados do projeto (rolador-dados/dados.js), com o mesmo
 * formato de resultado, para o dado 3D (dice3d/dados3d.js) funcionar igual.
 * O sorteio usa o gerador criptográfico do navegador.
 */

export interface DieTerm {
  tipo: 'dado';
  sinal: 1 | -1;
  /** Dados pedidos. Com explosão, `valores` pode ter mais do que isso. */
  qtd: number;
  lados: number;
  /** "kh3" / "kl1" (mantém), "dh1" / "dl1" (descarta) ou null. */
  manter: string | null;
  /** O dado explode (rola mais um) a partir deste valor. */
  explode?: number;
  valores: number[];
  mantidos: boolean[];
  /** Quais valores explodiram: o seguinte é o dado extra que eles geraram. */
  explodiu?: boolean[];
  subtotal: number;
}
export interface ModTerm { tipo: 'mod'; sinal: 1 | -1; valor: number }
export type RolledTerm = DieTerm | ModTerm;

export interface RollResult {
  expressao: string;
  termos: RolledTerm[];
  total: number;
  /** Um único d20 mantido que deu 20 (crítico) ou 1 (falha). */
  destaque: 'critico' | 'falha' | null;
}

export const MAX_DADOS_POR_TERMO = 100;
export const MAX_DADOS_TOTAL = 200;
/** Dados por termo que explode: com a chance limitada a metade, os extras cabem em MAX_DADOS_POR_TERMO. */
export const MAX_DADOS_EXPLOSIVOS = 30;
export const MAX_LADOS = 1000;
export const MAX_TERMOS = 10;
export const MAX_MODIFICADOR = 1000;

export class DiceError extends Error {}

/** Inteiro uniforme em [1, lados]. */
export function secureRandom(lados: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / lados) * lados;
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) return (buf[0] % lados) + 1;
  }
}

const TERMO_DADO = /^(\d*)d(\d+|%)(!(?:>=(\d+))?)?(?:(kh|kl|k|dh|dl)(\d*))?(!(?:>=(\d+))?)?$/;
const VANTAGEM = /^(.*?)(\+?)(?:com)?(desvantagem|desv|dis|vantagem|vant|adv)(.*)$/;

/** Troca "vantagem" / "desvantagem" pelos dois d20: "d20+5vantagem" → "2d20kh1+5". */
function expandAdvantage(expr: string): string {
  const m = expr.match(VANTAGEM);
  if (!m) return expr;
  const [, antes, mais, palavra, depois] = m;
  const dois = palavra.startsWith('d') ? '2d20kl1' : '2d20kh1';
  const resto = antes + depois;
  // Sem isto, "d20 vantagem 5" colaria os números e viraria um d205.
  const separado = depois === '' || /^[+-]/.test(depois) || (antes === '' && depois.startsWith('d'));
  if (!separado || /[+-]$/.test(antes)) throw new DiceError('Escreva a vantagem no fim, ex.: d20+5 vantagem.');
  if (!resto.includes('d')) return `${antes}${mais}${dois}${depois}`;
  const d20 = /(^|[+-])1?d20(?=$|[+-])/g;
  if (resto.match(d20)?.length !== 1) throw new DiceError('Vantagem e desvantagem valem para um d20 só, ex.: d20+5 vantagem.');
  return resto.replace(d20, `$1${dois}`);
}

type ParsedDie = Pick<DieTerm, 'tipo' | 'sinal' | 'qtd' | 'lados' | 'manter' | 'explode'>;

function parseDie(m: RegExpMatchArray, sinal: 1 | -1): ParsedDie {
  const qtd = m[1] === '' ? 1 : parseInt(m[1], 10);
  const lados = m[2] === '%' ? 100 : parseInt(m[2], 10);
  if (qtd < 1 || qtd > MAX_DADOS_POR_TERMO) throw new DiceError(`Quantidade de dados deve ser de 1 a ${MAX_DADOS_POR_TERMO}.`);
  if (lados < 2 || lados > MAX_LADOS) throw new DiceError(`O dado deve ter de 2 a ${MAX_LADOS} lados.`);

  let manter: string | null = null;
  if (m[5]) {
    const n = m[6] === '' ? 1 : parseInt(m[6], 10);
    const descarta = m[5].startsWith('d');
    if (n < 1 || n > (descarta ? qtd - 1 : qtd)) throw new DiceError(`Quantidade a ${descarta ? 'descartar (dh/dl)' : 'manter (kh/kl)'} inválida.`);
    manter = `${m[5] === 'k' ? 'kh' : m[5]}${n}`;
  }

  if (m[3] && m[7]) throw new DiceError('Use "!" uma vez só em cada dado.');
  if (!m[3] && !m[7]) return { tipo: 'dado', sinal, qtd, lados, manter };
  const limiar = m[4] ?? m[8];
  const explode = limiar ? parseInt(limiar, 10) : lados;
  if (explode > lados) throw new DiceError(`Um d${lados} nunca chega a ${explode} para explodir.`);
  if ((lados - explode + 1) * 2 > lados) throw new DiceError('O dado pode explodir em no máximo metade dos resultados.');
  if (qtd > MAX_DADOS_EXPLOSIVOS) throw new DiceError(`Use no máximo ${MAX_DADOS_EXPLOSIVOS} dados que explodem.`);
  return { tipo: 'dado', sinal, qtd, lados, manter, explode };
}

/** Quais valores contam no total, segundo "kh3", "kl1", "dh1" ou "dl1". */
function keptValues(valores: number[], manter: string | null): boolean[] {
  if (!manter) return valores.map(() => true);
  const n = parseInt(manter.slice(2), 10);
  const descarta = manter[0] === 'd';
  const maioresPrimeiro = manter[1] === 'h';
  const ordem = valores.map((_, i) => i).sort((a, b) => (maioresPrimeiro ? valores[b] - valores[a] : valores[a] - valores[b]));
  const escolhidos = new Set(ordem.slice(0, n));
  return valores.map((_, i) => escolhidos.has(i) !== descarta);
}

export function rollExpression(texto: string, rand: (lados: number) => number = secureRandom): RollResult {
  if (typeof texto !== 'string') throw new DiceError('Expressão inválida.');
  const limpo = texto.toLowerCase().replace(/\s+/g, '');
  if (!limpo) throw new DiceError('Digite uma expressão, ex.: 2d6+3.');
  const expr = expandAdvantage(limpo);
  if (expr.length > 60) throw new DiceError('Expressão longa demais.');

  // Divide em termos mantendo o sinal: "2d6+3-1d4" -> ["2d6", "+3", "-1d4"]
  const pedacos = expr.match(/[+-]?[^+-]+/g);
  if (!pedacos || pedacos.join('') !== expr) throw new DiceError('Expressão inválida.');
  if (pedacos.length > MAX_TERMOS) throw new DiceError(`Use no máximo ${MAX_TERMOS} termos.`);

  // Confere tudo antes de sortear: o limite de dados não pode depender da sorte.
  let reservados = 0;
  let pedidos = 0;
  const lidos = pedacos.map((pedaco): ParsedDie | ModTerm => {
    const sinal = pedaco.startsWith('-') ? -1 : 1;
    const corpo = pedaco.replace(/^[+-]/, '');
    const dado = corpo.match(TERMO_DADO);
    if (dado) {
      const t = parseDie(dado, sinal);
      pedidos += t.qtd;
      // Quem explode reserva o triplo, para sobrar lugar para os extras.
      reservados += t.explode ? t.qtd * 3 : t.qtd;
      if (reservados > MAX_DADOS_TOTAL) throw new DiceError(`Máximo de ${MAX_DADOS_TOTAL} dados por rolagem${t.explode ? ' (os que explodem contam por 3)' : ''}.`);
      return t;
    }
    if (/^\d+$/.test(corpo)) {
      const valor = parseInt(corpo, 10);
      if (valor > MAX_MODIFICADOR) throw new DiceError(`Modificador máximo é ${MAX_MODIFICADOR}.`);
      return { tipo: 'mod', sinal, valor };
    }
    if (/!(>?\d|=)/.test(corpo)) throw new DiceError('Para escolher quando explode, use "!>=5", ex.: 3d6!>=5.');
    throw new DiceError(`Não entendi "${pedaco}". Use algo como 2d6+3.`);
  });
  if (!lidos.some((t) => t.tipo === 'dado')) throw new DiceError('A expressão precisa de pelo menos um dado.');

  let extras = MAX_DADOS_TOTAL - pedidos;
  const termos = lidos.map((t): RolledTerm => {
    if (t.tipo === 'mod') return t;
    const valores: number[] = [];
    const explodiu: boolean[] = [];
    let extrasDoTermo = Math.min(extras, MAX_DADOS_POR_TERMO - t.qtd);
    for (let i = 0; i < t.qtd; i++) {
      for (;;) {
        const v = rand(t.lados);
        const mais = t.explode !== undefined && v >= t.explode && extrasDoTermo > 0;
        valores.push(v);
        explodiu.push(mais);
        if (!mais) break;
        extrasDoTermo--;
        extras--;
      }
    }
    const mantidos = keptValues(valores, t.manter);
    const subtotal = valores.reduce((s, v, i) => s + (mantidos[i] ? v : 0), 0);
    return { ...t, valores, mantidos, subtotal, ...(t.explode ? { explodiu } : {}) };
  });
  const total = termos.reduce((s, t) => s + t.sinal * (t.tipo === 'mod' ? t.valor : t.subtotal), 0);
  return { expressao: expr, termos, total, destaque: highlight(termos) };
}

/** Crítico/falha: só quando a rolagem é de um único d20 mantido (inclui vantagem/desvantagem). */
export function highlight(termos: RolledTerm[]): RollResult['destaque'] {
  const dados = termos.filter((t): t is DieTerm => t.tipo === 'dado');
  if (dados.length !== 1 || dados[0].lados !== 20) return null;
  const t = dados[0];
  const mantidos = t.valores.filter((_, i) => t.mantidos[i]);
  if (mantidos.length !== 1) return null;
  return mantidos[0] === 20 ? 'critico' : mantidos[0] === 1 ? 'falha' : null;
}

/** Valida sem rolar (para campos de ficha). */
export function isValidExpression(texto: string): boolean {
  try { rollExpression(texto, () => 1); return true; } catch { return false; }
}

/** O termo como foi pedido: "4d6kh3", "3d6!", "2d10!>=9". */
export function termLabel(t: Pick<DieTerm, 'qtd' | 'lados' | 'manter' | 'explode'>): string {
  const explode = t.explode === undefined ? '' : t.explode === t.lados ? '!' : `!>=${t.explode}`;
  return `${t.qtd}d${t.lados}${explode}${t.manter ?? ''}`;
}

/** O valor de um dado na tela: "6!" quando ele explodiu. */
export function dieText(t: DieTerm, i: number): string {
  return `${t.valores[i]}${t.explodiu?.[i] ? '!' : ''}`;
}

/** "[4, (17), 6!] + 3": descartados entre parênteses, explodidos com "!". */
export function describeRoll(r: Pick<RollResult, 'termos'>): string {
  return r.termos.map((t, i) => {
    const sign = t.sinal < 0 ? '− ' : i > 0 ? '+ ' : '';
    if (t.tipo === 'mod') return `${sign}${t.valor}`;
    return `${sign}[${t.valores.map((_, j) => (t.mantidos[j] ? dieText(t, j) : `(${dieText(t, j)})`)).join(', ')}]`;
  }).join(' ');
}

/** Bônus com sinal: 3 → "+3", -1 → "-1", 0 → "". */
export function bonus(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `${n}` : '';
}
