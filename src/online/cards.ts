/**
 * Cartões de revelação: o mestre mostra uma imagem ou um texto em tela cheia para os
 * jogadores (carta, pista, retrato). O cartão não faz parte do mapa e não é salvo nele.
 *
 * Na sala online ele vai à parte do mapa: em pedaços, uma vez só. Quando alguém entra,
 * o mestre avisa qual cartão está na mesa, e só quem não o tem pede os pedaços.
 */
import { ChunkAssembler, CHUNK_CHARS, type RoomMessage } from './protocol';
import { Store } from './store';

export const TITLE_MAX = 80;
export const TEXT_MAX = 2000;
/** Maior imagem aceita, já reduzida e embutida (data URL). */
export const IMAGE_MAX_CHARS = 900_000;

/** Pausa entre os pedaços, para não estourar o limite de mensagens do Realtime. */
const GAP_MS = 120;
/** Sem pedaço novo por este tempo, o jogador pede de novo. */
const RETRY_MS = 4_000;

export interface RevealCard {
  title: string;
  text: string;
  /** Data URL de imagem PNG, JPEG ou WebP. */
  image?: string;
}

/** Lê o que veio de fora. Null se não sobra nada para mostrar. */
export function cleanCard(raw: unknown): RevealCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === 'string' ? r.title.trim().slice(0, TITLE_MAX) : '';
  const text = typeof r.text === 'string' ? r.text.trim().slice(0, TEXT_MAX) : '';
  const image = typeof r.image === 'string' && r.image.length <= IMAGE_MAX_CHARS && /^data:image\/(png|jpeg|webp);base64,/.test(r.image) ? r.image : undefined;
  if (!title && !text && !image) return null;
  return { title, text, ...(image ? { image } : {}) };
}

/** Lado do mestre: o cartão que está na tela dos jogadores. `v` cresce a cada mudança. */
export class RevealStage extends Store {
  v = 0;
  card: RevealCard | null = null;

  show(card: RevealCard) {
    const clean = cleanCard(card);
    if (clean) this.set(clean);
  }

  hide() {
    if (this.card) this.set(null);
  }

  private set(card: RevealCard | null) {
    this.card = card;
    this.v = Math.max(Date.now(), this.v + 1);
    this.emit();
  }
}

/** Lado do jogador: o cartão recebido, da sala online ou da janela no mesmo navegador. */
export class CardInbox extends Store {
  v = 0;
  card: RevealCard | null = null;

  apply(v: number, raw: unknown) {
    if (!Number.isFinite(v) || v <= this.v) return;
    this.v = v;
    this.card = cleanCard(raw);
    this.emit();
  }

  /** Saiu da sala: esquece tudo, inclusive a versão. */
  reset() {
    this.v = 0;
    if (!this.card) return;
    this.card = null;
    this.emit();
  }
}

type Chunk = Extract<RoomMessage, { type: 'card' }>;

/** Mestre, na sala online. */
export class CardSender {
  private queue: Chunk[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private off: () => void;

  constructor(private stage: RevealStage, private send: (m: RoomMessage) => void) {
    this.off = stage.subscribe(() => this.changed());
    // Cartão que já estava na mesa quando a sala abriu.
    if (stage.card) this.changed();
  }

  /** Alguém entrou ou voltou: diz qual cartão vale. */
  hello() {
    if (this.stage.v) this.send({ type: 'card-state', v: this.stage.v, on: !!this.stage.card });
  }

  /** Um jogador não tem o cartão. */
  need() {
    // Já está indo: quem perdeu pedaços pede de novo quando a fila acabar.
    if (this.stage.card && !this.queue.length) this.enqueue();
  }

  stop() {
    this.off();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.queue = [];
  }

  private changed() {
    this.queue = [];
    if (this.stage.card) this.enqueue();
    else this.send({ type: 'card-state', v: this.stage.v, on: false });
  }

  private enqueue() {
    const json = JSON.stringify(this.stage.card);
    const n = Math.ceil(json.length / CHUNK_CHARS);
    this.queue = Array.from({ length: n }, (_, i) => ({ type: 'card' as const, v: this.stage.v, i, n, data: json.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS) }));
    if (this.timer === undefined) this.next();
  }

  private next() {
    this.timer = undefined;
    const m = this.queue.shift();
    if (!m) return;
    this.timer = setTimeout(() => this.next(), GAP_MS);
    this.send(m);
  }
}

/** Jogador, na sala online. */
export class CardReceiver {
  private asm = new ChunkAssembler();
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Versão mais nova de que se ouviu falar. */
  private wanted = 0;

  constructor(private send: (m: RoomMessage) => void, readonly inbox = new CardInbox()) {}

  get card() { return this.inbox.card; }

  /** Mensagens que não são do cartão são ignoradas. */
  receive(m: RoomMessage) {
    if (m.type !== 'card' && m.type !== 'card-state') return;
    if (!Number.isFinite(m.v) || m.v < this.wanted || m.v <= this.inbox.v) return;
    this.wanted = m.v;
    clearTimeout(this.timer);
    if (m.type === 'card-state') {
      if (m.on) this.ask();
      else this.inbox.apply(m.v, null);
      return;
    }
    const json = this.asm.push({ ...m, type: 'chunk' });
    if (json === null) { this.retryLater(); return; }
    try { this.inbox.apply(m.v, JSON.parse(json)); } catch { /* cartão inválido: ignora */ }
  }

  reset() {
    this.stop();
    this.asm = new ChunkAssembler();
    this.wanted = 0;
    this.inbox.reset();
  }

  stop() {
    clearTimeout(this.timer);
  }

  private ask() {
    this.send({ type: 'card-need' });
    this.retryLater();
  }

  private retryLater() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask(), RETRY_MS);
  }
}
