/**
 * "Meus tokens": os tokens criados pelo usuário, guardados fora dos mapas para
 * usar em qualquer um. Aqui ficam o formato, a validação e o arquivo .rpgtoken.
 * Só funções puras; o banco fica em store.ts.
 */
import { DEFAULT_VISION, TOKEN_COLORS, type Token } from '../doc/objects';
import { cleanSheet, tokenTemplate, type TokenSheet, type TokenSystem } from '../doc/tokenTemplates';
import { readImageInfo } from '../import/imageInfo';
import { sheetDefaults } from '../sheets/systems';

export type TokenKind = 'pc' | 'npc' | 'enemy';

export const KIND_LABELS: Record<TokenKind, string> = { pc: 'Personagem de jogador', npc: 'Aliado ou NPC', enemy: 'Inimigo' };

export const TOKEN_SIZES: readonly { value: number; label: string }[] = [
  { value: 0.5, label: 'Minúsculo (½ célula)' },
  { value: 1, label: 'Médio (1 célula)' },
  { value: 2, label: 'Grande (2 células)' },
  { value: 3, label: 'Enorme (3 células)' },
  { value: 4, label: 'Imenso (4 células)' },
];

export interface CustomToken {
  id: string;
  name: string;
  kind: TokenKind;
  system: TokenSystem;
  size: number;
  color: string;
  /** Imagem própria (data URL quadrada). Sem ela, vale a arte do modelo, ou letra e cor. */
  art?: string;
  /** Modelo pronto de origem (arte e miniatura 3D). */
  template?: string;
  /** Alcance da visão e visão no escuro, em células (só personagens de jogador). */
  vision?: number;
  darkvision?: number;
  sheet: TokenSheet;
  updatedAt: number;
}

export const TOKEN_FILE_FORMAT = 'atlas-board-token';
export const TOKEN_FILE_EXTENSION = '.rpgtoken';
export const MAX_LIBRARY_TOKENS = 200;
/** Arquivo maior que isto nem é lido. */
export const MAX_TOKEN_FILE_BYTES = 20 * 1024 * 1024;
const MAX_ART_CHARS = 600_000;
const MAX_ART_SIDE = 1024;
const DATA_URL = /^data:image\/(png|webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

export function newTokenId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(9));
  return `tk-${Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('')}`;
}

export const byName = (a: CustomToken, b: CustomToken) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id);

/** O mesmo conteúdo, sem ligar para a ordem dos campos. */
export function sameToken(a: CustomToken | null, b: CustomToken | null): boolean {
  const flat = (v: unknown): unknown => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.entries(v).filter(([, x]) => x !== undefined).sort(([x], [y]) => (x < y ? -1 : 1)).map(([k, x]) => [k, flat(x)])
    : Array.isArray(v) ? v.map(flat) : v);
  return !!a && !!b && JSON.stringify(flat(a)) === JSON.stringify(flat(b));
}

/** A imagem é mesmo PNG, WebP ou JPEG e de um tamanho razoável? */
function validArt(v: unknown): v is string {
  if (typeof v !== 'string' || v.length > MAX_ART_CHARS || !DATA_URL.test(v)) return false;
  try {
    const bin = atob(v.slice(v.indexOf(',') + 1));
    const info = readImageInfo(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    return !!info && info.width <= MAX_ART_SIDE && info.height <= MAX_ART_SIDE;
  } catch {
    return false;
  }
}

const cells = (v: unknown, min: number) => (typeof v === 'number' && Number.isFinite(v) && v > min ? Math.min(60, Math.round(v)) : undefined);

/** Token vindo do banco ou de um arquivo: só o que é válido, com limites. */
export function cleanCustomToken(raw: unknown): CustomToken | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === 'string' ? r.name.trim().slice(0, 24) : '';
  const sheet = cleanSheet(r.sheet);
  if (!name || !sheet) return null;
  const system: TokenSystem = r.system === 'horror' ? 'horror' : 'dnd';
  const kind: TokenKind = r.kind === 'pc' || r.kind === 'enemy' ? r.kind : 'npc';
  const vision = kind === 'pc' ? cells(r.vision, 0) ?? DEFAULT_VISION : undefined;
  const darkvision = kind === 'pc' ? cells(r.darkvision, 0) : undefined;
  return {
    id: typeof r.id === 'string' && /^tk-[\w-]{1,40}$/.test(r.id) ? r.id : newTokenId(),
    name,
    kind,
    system,
    size: TOKEN_SIZES.some((s) => s.value === r.size) ? (r.size as number) : 1,
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : TOKEN_COLORS[0],
    ...(validArt(r.art) ? { art: r.art } : {}),
    ...(typeof r.template === 'string' && tokenTemplate(r.template) ? { template: r.template } : {}),
    ...(vision ? { vision } : {}),
    ...(darkvision ? { darkvision } : {}),
    sheet: { ...sheet, sys: system },
    updatedAt: typeof r.updatedAt === 'number' && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
  };
}

/** Ficha como deve ficar guardada: descansado, sem as condições do combate em que estava. */
export function librarySheet(sheet: TokenSheet): TokenSheet {
  const out: TokenSheet = structuredClone(sheet);
  out.hp = out.hpMax;
  if (out.sanMax !== undefined) out.san = out.sanMax;
  if (out.energyMax !== undefined) out.energy = out.energyMax;
  // As regras criadas pelo mestre (customConds) ficam: os ataques podem usá-las.
  delete out.conds;
  delete out.condInfo;
  return out;
}

/** Ficha em branco de um sistema. */
export function blankSheet(system: TokenSystem): TokenSheet {
  return { hp: 10, hpMax: 10, def: 10, move: 9, ...sheetDefaults(system) };
}

/** Um token do mapa virando modelo em "Meus tokens". `art` é a imagem própria dele, se tiver. */
export function fromMapToken(t: Token, art: string | undefined, id = newTokenId(), now = Date.now()): CustomToken {
  const tpl = tokenTemplate(t.template);
  const system = t.sheet?.sys ?? tpl?.system ?? 'dnd';
  return {
    id,
    // "Goblin 3" volta a ser "Goblin": o número é dado de novo ao pôr no mapa.
    name: t.name.replace(/ \d+$/, '') || t.name,
    kind: t.pc ? 'pc' : tpl?.kind === 'enemy' ? 'enemy' : 'npc',
    system,
    size: t.size,
    color: t.color,
    ...(art ? { art } : {}),
    ...(tpl ? { template: tpl.key } : {}),
    ...(t.pc ? { vision: t.vision ?? DEFAULT_VISION, ...(t.darkvision ? { darkvision: t.darkvision } : {}) } : {}),
    sheet: { ...librarySheet(t.sheet ?? blankSheet(system)), sys: system },
    updatedAt: now,
  };
}

export function tokenToFile(t: CustomToken): string {
  const { id: _id, updatedAt: _at, ...token } = t;
  return JSON.stringify({ format: TOKEN_FILE_FORMAT, version: 1, token });
}

/** Lê um .rpgtoken. O token entra como novo, para não substituir um que já exista. */
export function parseTokenFile(text: string, now = Date.now()): CustomToken {
  const invalid = () => new Error('Este arquivo não é um token do Atlas Board.');
  let f: unknown;
  try { f = JSON.parse(text); } catch { throw invalid(); }
  const file = f as { format?: unknown; version?: unknown; token?: unknown } | null;
  if (file?.format !== TOKEN_FILE_FORMAT || typeof file.token !== 'object' || !file.token) throw invalid();
  if (file.version !== 1) throw new Error('Este token foi salvo numa versão mais nova do Atlas Board.');
  const token = cleanCustomToken({ ...file.token, id: newTokenId(), updatedAt: now });
  if (!token) throw invalid();
  return token;
}
