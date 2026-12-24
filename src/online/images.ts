import type { MapFile } from '../core/doc/serialize';
import { imageId } from '../editor/autosave';
import { CHUNK_CHARS, type RoomMessage } from './protocol';

/**
 * Imagens grandes (fundo de mapa importado) na sala online. O mapa é mandado
 * de novo a cada edição, e a imagem não muda: ela vai separada, uma vez só, e
 * o mapa leva uma referência ("ref:<id>"). O jogador pede as que faltam.
 */

/** Imagens menores que isto continuam dentro do mapa. */
const MIN_CHARS = 20_000;
/** Pausa entre os pedaços, para não estourar o limite de mensagens do Realtime. */
const GAP_MS = 120;
/** Sem pedaço novo por este tempo, o jogador pede de novo. */
const RETRY_MS = 4_000;
const MAX_CHUNKS = 40;
/** Imagens guardadas pelo jogador (ir e voltar entre mapas não baixa de novo). */
const MAX_KEPT = 12;
const REF = 'ref:';

type ImageChunk = Extract<RoomMessage, { type: 'image' }>;

/** Troca as imagens grandes do mapa por referências. */
export function splitImages(map: MapFile): { map: MapFile; images: Map<string, string> } {
  const images = new Map<string, string>();
  const assets = map.assets?.map((a) => {
    if (a.data.length < MIN_CHARS) return a;
    const id = imageId(a);
    images.set(id, a.data);
    return { ...a, data: REF + id };
  });
  return { map: images.size ? { ...map, assets } : map, images };
}

/** Mestre: manda, um pedaço por vez, as imagens que os jogadores pedirem. */
export class ImageSender {
  private images = new Map<string, string>();
  private queue: ImageChunk[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private send: (m: RoomMessage) => void) {}

  /** As imagens do mapa que os jogadores veem agora: só elas podem ser pedidas. */
  offer(images: Map<string, string>) {
    this.images = images;
    this.queue = this.queue.filter((m) => images.has(m.id));
  }

  request(ids: unknown) {
    for (const id of Array.isArray(ids) ? ids.slice(0, 50) : []) {
      const data = this.images.get(id);
      // Já está indo: quem entrou no meio pede de novo os pedaços que perdeu.
      if (!data || this.queue.some((m) => m.id === id)) continue;
      const n = Math.ceil(data.length / CHUNK_CHARS);
      for (let i = 0; i < n; i++) this.queue.push({ type: 'image', id, i, n, data: data.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS) });
    }
    if (this.timer === undefined) this.next();
  }

  stop() {
    clearTimeout(this.timer);
    this.queue = [];
  }

  private next() {
    this.timer = undefined;
    const m = this.queue.shift();
    if (!m) return;
    this.timer = setTimeout(() => this.next(), GAP_MS);
    this.send(m);
  }
}

/** Jogador: guarda as imagens e só entrega o mapa quando ele está completo. */
export class ImageInbox {
  private images = new Map<string, string>();
  private parts = new Map<string, { n: number; got: string[]; count: number }>();
  /** Mapa mais novo, esperando imagem. */
  private waiting: MapFile | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private send: (m: RoomMessage) => void, private onMap: (map: MapFile) => void) {}

  map(file: MapFile) {
    const wasWaiting = this.missing(this.waiting);
    this.waiting = file;
    const missing = this.missing(file);
    for (const id of this.parts.keys()) if (!missing.includes(id)) this.parts.delete(id);
    if (this.deliver()) return;
    // Outra edição enquanto a mesma imagem chega: não precisa pedir de novo.
    if (missing.some((id) => !wasWaiting.includes(id))) this.ask();
  }

  receive(m: ImageChunk) {
    if (!this.missing(this.waiting).includes(m.id)) return;
    if (!Number.isInteger(m.n) || m.n < 1 || m.n > MAX_CHUNKS || !Number.isInteger(m.i) || m.i < 0 || m.i >= m.n) return;
    if (typeof m.data !== 'string' || m.data.length > CHUNK_CHARS) return;
    let p = this.parts.get(m.id);
    if (!p || p.n !== m.n) this.parts.set(m.id, p = { n: m.n, got: new Array(m.n), count: 0 });
    if (p.got[m.i] === undefined) { p.got[m.i] = m.data; p.count++; }
    if (p.count === p.n) {
      this.parts.delete(m.id);
      this.images.set(m.id, p.got.join(''));
      if (this.deliver()) return;
    }
    this.retryLater();
  }

  stop() {
    clearTimeout(this.timer);
    this.waiting = null;
  }

  private deliver(): boolean {
    const file = this.waiting;
    if (!file || this.missing(file).length) return false;
    this.waiting = null;
    clearTimeout(this.timer);
    this.onMap({
      ...file,
      ...(Array.isArray(file.assets) ? {
        assets: file.assets.map((a) => {
          const id = refOf(a);
          if (id === null) return a;
          const data = this.images.get(id)!;
          // Vai para o fim da fila: as usadas há mais tempo saem primeiro.
          this.images.delete(id);
          this.images.set(id, data);
          return { ...a, data };
        }),
      } : {}),
    });
    for (const id of this.images.keys()) {
      if (this.images.size <= MAX_KEPT) break;
      this.images.delete(id);
    }
    return true;
  }

  private missing(file: MapFile | null): string[] {
    if (!Array.isArray(file?.assets)) return [];
    return file.assets.map(refOf).filter((id): id is string => id !== null && !this.images.has(id));
  }

  private ask() {
    const ids = this.missing(this.waiting);
    if (!ids.length) return;
    this.send({ type: 'need', ids });
    this.retryLater();
  }

  private retryLater() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ask(), RETRY_MS);
  }
}

function refOf(a: { data?: unknown } | null): string | null {
  return typeof a?.data === 'string' && a.data.startsWith(REF) ? a.data.slice(REF.length) : null;
}
