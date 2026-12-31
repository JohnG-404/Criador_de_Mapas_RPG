/**
 * Relatório de erro para copiar e colar numa conversa. Nada é enviado sozinho: os
 * erros ficam só na memória desta aba, até a pessoa pedir o texto.
 *
 * O texto não pode levar dados pessoais nem chaves: tudo passa por `clean`, a
 * pilha de chamadas fica só com função, arquivo e linha, e objetos soltos não
 * são transformados em texto.
 */

export interface ErrorEntry {
  at: Date;
  /** De onde veio: 'erro', 'promessa', 'console', 'aviso' (mensagem na tela) ou 'tela'. */
  source: string;
  message: string;
  stack: string[];
  times: number;
}

const MAX_ENTRIES = 20;
const MAX_MESSAGE = 300;
const MAX_FRAMES = 6;

const entries: ErrorEntry[] = [];

/** Nomes que a pessoa escreveu (mapas, tokens, jogadores, e-mail) e não vão para o texto. */
let privateWords: () => string[] = () => [];
export function setPrivateWords(provider: () => string[]) { privateWords = provider; }

const SCRIPT = /\.(?:m?[jt]sx?|css|wasm)$/;

/** A última lista que deu certo: com o app travado, ler os nomes pode falhar. */
let lastWords: string[] = [];

function words(): string[] {
  try { lastWords = privateWords(); } catch { /* fica a anterior */ }
  return lastWords;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Tira de um texto o que pode identificar alguém ou abrir alguma coisa. */
export function clean(text: string, hidden: string[] = words()): string {
  // O erro de leitura de JSON cita um pedaço do arquivo, com aspas dentro de aspas.
  let out = /is not valid JSON|JSON\.parse|in JSON at/.test(text) ? 'Texto JSON inválido' : text;
  // Os maiores primeiro, para um nome dentro de outro não deixar sobra.
  for (const word of [...new Set(hidden.map((w) => w.trim()))].filter((w) => w.length >= 3).sort((a, b) => b.length - a.length)) {
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(word)}(?![\\p{L}\\p{N}])`, 'gu'), '[nome]');
  }
  return out
    .replace(/(?:blob:|data:)\S+/g, '[endereço]')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`)]+/gi, (url) => {
      const file = url.split(/[?#]/)[0].split('/').pop() ?? '';
      const [name, ...position] = file.split(':');
      return SCRIPT.test(name) ? [name, ...position].join(':') : '[endereço]';
    })
    .replace(/[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu, '[e-mail]')
    .replace(/\b[A-Za-z]:\\[^\n"'`]*/g, '[caminho]')
    .replace(/\/(?:home|Users)\/[^\n"'`]*/g, '[caminho]')
    .replace(/\bsb_[a-z]+_[\w-]+/g, '[chave]')
    .replace(/\beyJ[\w-]+(?:\.[\w-]+)*/g, '[chave]')
    // Chaves, códigos e ids: sequências longas com algum número.
    .replace(/[\w+=-]{20,}/g, (run) => (/\d/.test(run) ? '[chave]' : run))
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[ip]')
    .replace(/[?#&][\w-]+=[^\s&#"')]+/g, '')
    // Entre aspas costuma ir um nome. Fica só o da propriedade em "reading 'x'".
    .replace(/(?<!(?:reading|setting) )(["'`“])(?:(?!\1|”).)*(?:\1|”)/g, '"…"')
    .slice(0, MAX_MESSAGE);
}

/** Só "função (arquivo:linha:coluna)": o resto da pilha repete a mensagem. */
export function frames(stack: unknown): string[] {
  if (typeof stack !== 'string') return [];
  const out: string[] = [];
  for (const line of stack.split('\n')) {
    // Chrome: "at nome (url:1:2)". Firefox e Safari: "nome@url:1:2".
    const m = /^\s*at (?:(.+?) \()?(.*?):(\d+):(\d+)\)?\s*$/.exec(line) ?? /^([^@]*)@(.*?):(\d+):(\d+)\s*$/.exec(line);
    if (!m) continue;
    const file = m[2].split(/[?#]/)[0].split(/[/\\]/).pop() ?? '';
    if (!SCRIPT.test(file)) continue;
    const name = m[1] && /^[\w$.<> [\]]{1,60}$/.test(m[1]) ? m[1] : '?';
    out.push(`${name} (${file}:${m[3]}:${m[4]})`);
    if (out.length === MAX_FRAMES) break;
  }
  return out;
}

function describe(value: unknown): { message: string; stack: string[] } {
  if (typeof value === 'string') return { message: value, stack: [] };
  if (typeof value === 'number' || typeof value === 'boolean' || value == null) return { message: String(value), stack: [] };
  // Erros e parecidos (DOMException, erros do Supabase): só nome, código e mensagem.
  const v = value as { name?: unknown; code?: unknown; message?: unknown; stack?: unknown };
  const head = [v.name, v.code].filter((p) => typeof p === 'string' && p).join(' ');
  const text = typeof v.message === 'string' ? v.message : '';
  return { message: [head, text].filter(Boolean).join(': ') || '[objeto]', stack: frames(v.stack) };
}

export function recordError(source: string, ...values: unknown[]) {
  const parts = values.map(describe);
  const message = clean(parts.map((p) => p.message).join(' '));
  const stack = parts.find((p) => p.stack.length)?.stack ?? [];
  const last = entries[entries.length - 1];
  if (last && last.source === source && last.message === message) {
    last.times++;
    last.at = new Date();
    return;
  }
  entries.push({ at: new Date(), source, message, stack, times: 1 });
  if (entries.length > MAX_ENTRIES) entries.shift();
}

export const recordedErrors = (): readonly ErrorEntry[] => entries;
export const clearErrors = () => { entries.length = 0; };

let installed = false;

/** Passa a guardar os erros que o app não tratou e o que ele escreve no console. */
export function installErrorCapture() {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (e) => recordError('erro', e.error ?? e.message));
  window.addEventListener('unhandledrejection', (e) => recordError('promessa', e.reason));
  for (const level of ['error', 'warn'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      original(...args);
      // Um relatório nunca pode causar outro erro.
      try { recordError(`console.${level}`, ...args); } catch { /* segue */ }
    };
  }
}

/** Monta o texto. `details` são linhas "nome: valor" sobre o estado do app, só com números e opções. */
export function buildReport(details: [string, string | number][] = [], now = new Date()): string {
  const hidden = words();
  const env: [string, string | number][] = typeof window === 'undefined' ? [] : [
    ['Onde', '__TAURI_INTERNALS__' in window ? 'app de desktop' : 'navegador'],
    ['Sistema', navigator.userAgent],
    ['Janela', `${window.innerWidth}×${window.innerHeight} (escala ${window.devicePixelRatio})`],
    ['Internet', navigator.onLine === false ? 'sem conexão' : 'conectado'],
  ];
  const list = entries.map((e) => [
    `- ${time(e.at)} [${e.source}]${e.times > 1 ? ` (${e.times}×)` : ''} ${clean(e.message, hidden)}`,
    ...e.stack.map((f) => `    em ${f}`),
  ].join('\n'));
  return [
    'Relatório de erro · Atlas Board',
    `Versão: ${__APP_VERSION__}`,
    `Gerado em: ${now.toISOString()}`,
    ...[...env, ...details].map(([name, value]) => `${name}: ${value}`),
    '',
    list.length ? `Erros desde que o app abriu (${list.length}):` : 'Nenhum erro registrado desde que o app abriu.',
    ...list,
    '',
    'O que eu estava fazendo: ',
  ].join('\n');
}

/** Hora local, "14:03:09". */
const time = (d: Date) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
