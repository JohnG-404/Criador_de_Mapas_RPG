import type { MapFile } from '../core/doc/serialize';
import { serializeDoc } from '../core/doc/serialize';
import { labelsForPlayers } from '../core/doc/labels';
import { shownToPlayers } from '../core/doc/playerSight';
import type { TokenSheet } from '../core/doc/tokenTemplates';
import type { AreaShape } from '../core/tools/effectArea';
import type { Point } from '../core/grid/GridSystem';
import type { MapDocument } from '../core/doc/MapDocument';
import type { ViewRect } from '../editor/playerSync';
import type { MoveMode, Seat } from './seats';
import { keyFromBase32 } from './seal';

/** Mensagens da sala online (Supabase Realtime, canal broadcast). */
export type RoomMessage =
  /**
   * Jogador chegou, voltou ou perdeu alguma coisa: diz o que já tem e o mestre manda o que falta.
   * `patch`: este app entende a mensagem `patch` (os de até a versão 0.14.0 não). `v`: versão do
   * mapa que ele tem. `view`: último enquadramento que recebeu.
   */
  | { type: 'hello'; patch?: true; v?: number; view?: ViewRect }
  /** Pedaço do mapa inteiro. */
  | { type: 'chunk'; v: number; i: number; n: number; data: string }
  /** Pedaço do que mudou da versão `v - 1` para a `v` do mapa (ver mapDiff.ts). */
  | { type: 'patch'; v: number; i: number; n: number; data: string }
  | { type: 'view'; rect: ViewRect }
  /** Pedaço de uma imagem grande do mapa, mandada à parte (ver images.ts). */
  | { type: 'image'; id: string; i: number; n: number; data: string }
  /** Pedaço do cartão de revelação que o mestre está mostrando (ver cards.ts). */
  | { type: 'card'; v: number; i: number; n: number; data: string }
  /** Mestre: se há um cartão na mesa, e de que versão. */
  | { type: 'card-state'; v: number; on: boolean }
  /** Jogador pede o cartão que ainda não tem. */
  | { type: 'card-need' }
  /** Jogador pede as imagens que faltam para mostrar o mapa. */
  | { type: 'need'; ids: unknown }
  /** Rolagem de dados pública (as ocultas do mestre nunca são enviadas). */
  | { type: 'roll'; roll: unknown }
  /** Crônica recente, para quem acabou de entrar. */
  | { type: 'rolls'; list: unknown }
  /** Jogador se apresenta (ao entrar e quando troca de nome). */
  | { type: 'join'; id: string; name: string }
  /** Jogador escolhe o personagem (null = larga o que tem). */
  | { type: 'claim'; id: string; token: string | null }
  /** Jogador pede para mover o próprio personagem. `n` cresce a cada pedido. */
  | { type: 'move'; id: string; n: number; token: string; map: string; x: number; y: number }
  /**
   * Jogador aponta um lugar, mede uma distância ou desenha uma área de efeito (`shape`). O mestre
   * confere, põe o nome e repassa a todos; as áreas dele vão com o id GM_MARK. Versões antigas
   * do app não conhecem `shape` e mostram só a régua.
   */
  | { type: 'mark'; id: string; kind: 'ping' | 'ruler'; map: string; a: Point; b: Point; shape?: AreaShape; name?: string }
  /** Jogador apaga a própria régua. */
  | { type: 'unmark'; id: string }
  /**
   * Mestre: quem está na sala, de quem é cada personagem e como o movimento funciona.
   * `marks`: este app do mestre repassa pontos e réguas (versões antigas do app de desktop não).
   * `attacks`: ele também resolve os ataques pedidos pelos jogadores.
   */
  | { type: 'seats'; mode: MoveMode; list: Seat[]; marks?: boolean; attacks?: boolean }
  /**
   * Jogador ataca com o próprio personagem. `attack`: posição do ataque na ficha; `half`: alvos que
   * passaram na salvaguarda. O app do mestre confere, rola e aplica.
   */
  | { type: 'attack'; id: string; n: number; token: string; map: string; attack: number; targets: string[]; half?: string[] }
  /** Mestre responde ao ataque: as rolagens públicas dele (já mandadas em `roll`) ou por que não saiu. `wait`: o mestre ainda vai confirmar o dano. */
  | { type: 'attacked'; id: string; n: number; rolls: string[]; wait?: boolean; error?: string }
  /** Mestre responde a um pedido: feito, esperando aprovação ou recusado (com a posição que vale). */
  | { type: 'moved'; id: string; n: number; token: string; map: string; x: number; y: number; status: 'ok' | 'wait' | 'no'; reason?: string };

/**
 * O Realtime aceita até 256 KB por mensagem; o mapa vai em pedaços. Fechado, cada pedaço
 * cresce uns 70% (aspas escapadas e base 64).
 */
export const CHUNK_CHARS = 110_000;

export function toChunks(json: string, v: number, size = CHUNK_CHARS, type: 'chunk' | 'patch' = 'chunk'): RoomMessage[] {
  const n = Math.max(1, Math.ceil(json.length / size));
  return Array.from({ length: n }, (_, i) => ({ type, v, i, n, data: json.slice(i * size, (i + 1) * size) }));
}

/** Junta os pedaços de cada versão; devolve o texto quando a versão chega completa. */
export class ChunkAssembler {
  private parts = new Map<number, { n: number; got: string[]; count: number }>();
  private done = -1;

  push(m: Extract<RoomMessage, { type: 'chunk' }>): string | null {
    if (m.v <= this.done || m.n < 1 || m.n > 500 || m.i < 0 || m.i >= m.n || typeof m.data !== 'string') return null;
    let p = this.parts.get(m.v);
    if (!p || p.n !== m.n) {
      p = { n: m.n, got: new Array(m.n), count: 0 };
      this.parts.set(m.v, p);
    }
    if (p.got[m.i] === undefined) { p.got[m.i] = m.data; p.count++; }
    if (p.count < p.n) return null;
    this.done = m.v;
    for (const k of this.parts.keys()) if (k <= m.v) this.parts.delete(k);
    return p.got.join('');
  }
}

/** Código aleatório: id de lugar e salas abertas por versões antigas do app. */
export function newRoomCode(): string {
  const abc = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
}

/**
 * O código do link: a chave pública do mestre (sala fechada) ou o código curto das salas
 * abertas pelo app de desktop até a versão 0.6.0, em que entra qualquer um com o link.
 */
export function validRoomCode(code: string | null): code is string {
  return isOldRoomCode(code) || !!keyFromBase32(code);
}
export const isOldRoomCode = (code: string | null): code is string => !!code && /^[a-z0-9]{8,32}$/.test(code);

/**
 * A ficha que vai para os jogadores. A de um personagem vai sem as notas e os efeitos ainda não
 * aplicados, que podem ter segredos do mestre; a dos outros tokens leva só o que aparece no mapa: as condições e se está caído.
 */
function publicSheet(s: TokenSheet, pc: boolean): TokenSheet {
  if (pc) {
    const out = { ...s };
    delete out.notes;
    // Efeito que o mestre criou e ainda não aplicou é surpresa.
    const custom = s.customConds?.filter((c) => s.conds?.includes(c.name));
    if (custom?.length) out.customConds = custom; else delete out.customConds;
    return out;
  }
  return { hp: s.hp > 0 ? 1 : 0, hpMax: 1, def: 0, move: 0, ...(s.sys ? { sys: s.sys } : {}), ...(s.conds ? { conds: s.conds } : {}) };
}

/**
 * O que os jogadores recebem: sem as notas do mestre, sem as passagens, sem a ficha dos inimigos
 * e sem os rótulos e os tokens que não são de jogador escondidos pela névoa ou pela escuridão.
 */
export function forPlayers(doc: MapDocument): MapFile {
  const map = serializeDoc(doc);
  const tokens = map.tokens.filter(shownToPlayers(doc)).map((t) => (t.sheet ? { ...t, sheet: publicSheet(t.sheet, !!t.pc) } : t));
  // Retratos próprios só dos tokens que continuam visíveis (não revela inimigo escondido pela imagem).
  const used = new Set([...map.objects.map((o) => o.asset), ...tokens.flatMap((t) => (t.art ? [t.art] : [])), ...(map.background ? [map.background] : [])]);
  const assets = map.assets?.filter((a) => used.has(a.key));
  const out: MapFile = { ...map, notes: [], links: [], tokens, ...(map.assets ? { assets } : {}) };
  // O nome de uma camada ("Emboscada") é só do mestre.
  if (map.sheets) out.sheets = map.sheets.map((s) => ({ ...s, name: '' }));
  if (map.labels) out.labels = labelsForPlayers(doc);
  if (map.initiative) {
    const visible = new Set(tokens.map((t) => t.id));
    const current = map.initiative.entries[map.initiative.turn]?.id;
    const entries = map.initiative.entries.filter((e) => visible.has(e.id));
    out.initiative = { ...map.initiative, entries, turn: current && visible.has(current) ? entries.findIndex((e) => e.id === current) : -1 };
  }
  return out;
}
