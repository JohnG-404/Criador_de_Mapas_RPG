import type { MapFile } from '../core/doc/serialize';
import { applyPatch, canDiff, diffMap, type MapPatch } from './mapDiff';
import { CHUNK_CHARS, ChunkAssembler, toChunks, type RoomMessage } from './protocol';

/**
 * O mapa na sala online: inteiro para quem chega e, depois, só o que mudou. Cada mudança
 * sobe a versão em 1. O Realtime não garante a entrega: quem percebe que pulou uma versão
 * pede o mapa inteiro de novo.
 */

/** Mestre: guarda o último mapa enviado e decide o que mandar. */
export class MapOutbox {
  /** Começa no relógio: reabrir a sala nunca repete uma versão. */
  private v = Date.now();
  private last: { map: MapFile; json: string } | null = null;

  constructor(private send: (m: RoomMessage) => void) {}

  /** A versão que os jogadores em dia têm. */
  get version() { return this.v; }

  /** `whole`: alguém precisa do mapa inteiro. Sem isso, um mapa igual ao último não é mandado. */
  push(map: MapFile, whole: boolean) {
    const json = JSON.stringify(map);
    const { last } = this;
    const changed = json !== last?.json;
    if (!changed && !whole) return;
    // Cópia: o documento do mestre continua mudando.
    if (changed) { this.v += 1; this.last = { map: JSON.parse(json), json }; }
    if (!whole && last && canDiff(last.map, this.last!.map)) {
      const patch = JSON.stringify(diffMap(last.map, this.last!.map));
      if (patch.length < json.length) {
        for (const m of toChunks(patch, this.v, CHUNK_CHARS, 'patch')) this.send(m);
        return;
      }
    }
    for (const m of toChunks(json, this.v)) this.send(m);
  }
}

/** Espera pelo que falta antes de pedir: pode só ter chegado fora de ordem. */
const GAP_MS = 600;
/**
 * O mapa inteiro parou no meio do caminho. Folgado: numa conexão lenta, um pedaço pode levar
 * segundos, e pedir de novo cedo demais só aumentaria a fila.
 */
const STALL_MS = 10_000;
/** O pedido também pode se perder. */
const RETRY_MS = 8_000;
const MAX_AHEAD = 200;

/** Jogador: monta o mapa mais novo a partir do inteiro e das mudanças. */
export class MapInbox {
  private now: { v: number; map: MapFile } | null = null;
  private whole = new ChunkAssembler();
  /** Um mapa inteiro está chegando. */
  private arriving = false;
  /** Mudanças que ainda não dá para aplicar, por versão. */
  private ahead = new Map<number, { n: number; got: string[]; count: number }>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private onMap: (map: MapFile) => void, private ask: () => void) {}

  /** A versão que este jogador tem. */
  get version() { return this.now?.v; }

  receive(m: Extract<RoomMessage, { type: 'chunk' | 'patch' }>) {
    if (!Number.isSafeInteger(m.v) || m.v <= (this.now?.v ?? 0)) return;
    if (m.type === 'chunk') {
      const json = this.whole.push(m);
      this.arriving = json === null;
      if (json !== null) {
        try { this.now = { v: m.v, map: JSON.parse(json) }; } catch { return; }
        this.catchUp(true);
      } else this.wait(STALL_MS, true);
      return;
    }
    if (!Number.isInteger(m.n) || m.n < 1 || m.n > 500 || !Number.isInteger(m.i) || m.i < 0 || m.i >= m.n || typeof m.data !== 'string') return;
    let p = this.ahead.get(m.v);
    if (!p || p.n !== m.n) {
      if (this.ahead.size >= MAX_AHEAD) return;
      this.ahead.set(m.v, p = { n: m.n, got: new Array(m.n), count: 0 });
    }
    if (p.got[m.i] === undefined) { p.got[m.i] = m.data; p.count++; }
    this.catchUp(false);
  }

  /** Esquece tudo: o próximo mapa tem que vir inteiro. */
  reset() {
    this.stop();
    this.now = null;
    this.whole = new ChunkAssembler();
    this.arriving = false;
    this.ahead.clear();
  }

  stop() { clearTimeout(this.timer); this.timer = undefined; }

  /** Aplica em ordem as mudanças que já dá e avisa uma vez só. */
  private catchUp(changed: boolean) {
    while (this.now) {
      const v: number = this.now.v + 1;
      const p = this.ahead.get(v);
      if (!p || p.count < p.n) break;
      this.ahead.delete(v);
      try {
        this.now = { v, map: applyPatch(this.now.map, JSON.parse(p.got.join('')) as MapPatch) };
        changed = true;
      } catch {
        // Não serviu: fica na versão anterior, e a próxima mudança mostra que falta esta.
        this.ask();
        break;
      }
    }
    for (const v of this.ahead.keys()) if (v <= (this.now?.v ?? 0)) this.ahead.delete(v);
    if (this.ahead.size) this.wait(this.now && !this.arriving ? GAP_MS : STALL_MS, false);
    else if (!this.arriving) this.stop();
    if (changed) this.onMap(this.now!.map);
  }

  private wait(ms: number, restart: boolean) {
    if (this.timer !== undefined && !restart) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.ask();
      this.wait(RETRY_MS, false);
    }, ms);
  }
}
