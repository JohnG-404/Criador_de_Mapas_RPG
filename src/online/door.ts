import { cleanName } from '../table/rolls';
import type { RoomMessage } from './protocol';
import { counter, idOf, keyFromBase32, newRoomKey, open, pairKeys, ReplayGuard, seal, toBase32, type Keys } from './seal';
import { Store } from './store';

/**
 * A porta da sala: só entra quem o mestre aceita.
 *
 * O link leva a chave pública do mestre. Quem abre bate na porta com o próprio nome;
 * se o mestre aceita, recebe a chave da sala, que abre o mapa e tudo mais. Quem foi
 * recusado (ou só tem o link) escuta o canal, mas não consegue ler nada. Ao remover
 * alguém, a chave da sala é trocada.
 */
export type Wire =
  /** Jogador → mestre, fechada entre os dois. `from` é a chave pública do jogador. */
  | { type: 'up'; from: string; box: string }
  /** Mestre → um jogador, fechada entre os dois. */
  | { type: 'down'; to: string; box: string }
  /** Mestre → todos os aceitos, fechada com a chave da sala número `e`. */
  | { type: 'all'; e: number; box: string };

/** `s` muda a cada vez que o jogador abre a página: uma resposta gravada antes não vale. */
type Knock = { type: 'knock'; name: string; s: string; again?: boolean };
type Answer =
  | { type: 'answer'; s: string; status: 'wait' | 'no' | 'out' }
  | { type: 'answer'; s: string; status: 'in'; e: number; key: string; after: number };
interface Sealed<T> { c: number; m: T }

const MAX_WAITING = 20;
const MAX_IN = 40;
const MAX_PEOPLE = 200;

interface Person {
  id: string;
  name: string;
  status: 'wait' | 'in' | 'no' | 'out';
  s: string;
  key: { up: Uint8Array; down: Uint8Array };
  guard: ReplayGuard;
  /** Já apareceu na presença do canal (a primeira lista pode chegar antes dele). */
  seen: boolean;
}

/** Lado do mestre. */
export class HostDoor extends Store {
  private people = new Map<string, Person>();
  private roomKey = newRoomKey();
  private epoch = 1;
  private count = counter();
  private waitingList: { id: string; name: string }[] = [];

  constructor(private keys: Keys, private send: (m: Wire) => void, private on: {
    /** Mensagem de um jogador aceito. */
    message: (id: string, m: RoomMessage) => void;
    /** O mestre tirou este jogador da sala. */
    removed: (id: string) => void;
  }) { super(); }

  /** Quem espera o mestre, na ordem em que chegou. */
  get waiting(): readonly { id: string; name: string }[] { return this.waitingList; }
  isIn(id: string) { return this.people.get(id)?.status === 'in'; }

  /** Manda para todos os aceitos. */
  broadcast(m: RoomMessage) {
    if (![...this.people.values()].some((p) => p.status === 'in')) return;
    this.send({ type: 'all', e: this.epoch, box: seal(this.roomKey, { c: this.count.next(), m } satisfies Sealed<RoomMessage>) });
  }

  accept(id: string) {
    const p = this.people.get(id);
    if (p?.status !== 'wait' || [...this.people.values()].filter((q) => q.status === 'in').length >= MAX_IN) return;
    p.status = 'in';
    this.answer(p);
    this.changed();
  }

  refuse(id: string) {
    const p = this.people.get(id);
    if (p?.status !== 'wait') return;
    p.status = 'no';
    this.answer(p);
    this.changed();
  }

  /** Tira um jogador e troca a chave: o que vier depois ele não consegue mais ler. */
  remove(id: string) {
    const p = this.people.get(id);
    if (p?.status !== 'in') return;
    p.status = 'out';
    this.roomKey = newRoomKey();
    this.epoch++;
    this.answer(p);
    for (const q of this.people.values()) if (q.status === 'in') this.answer(q);
    this.on.removed(id);
    this.changed();
  }

  /** Presença do canal: quem desistiu de esperar sai da lista. */
  setOnline(ids: string[]) {
    let gone = false;
    for (const p of this.people.values()) {
      if (ids.includes(p.id)) p.seen = true;
      else if (p.seen && p.status === 'wait') { this.people.delete(p.id); gone = true; }
    }
    if (gone) this.changed();
  }

  receive(w: Wire) {
    if (w?.type !== 'up') return;
    const pub = keyFromBase32(w.from);
    if (!pub) return;
    const id = idOf(pub);
    let p = this.people.get(id);
    let key = p?.key;
    try { key ??= pairKeys(this.keys.secret, pub, this.keys.pub, pub); } catch { return; }
    const got = open(key.up, w.box) as Sealed<Knock | RoomMessage> | null;
    if (!got?.m || typeof got.m !== 'object') return;
    if (p && !p.guard.accept(got.c)) return;
    const m = got.m;
    if (m.type !== 'knock') {
      if (p?.status === 'in') this.on.message(id, m);
      return;
    }
    if (typeof m.s !== 'string' || m.s.length > 64) return;
    const wants = !p || (m.again === true && p.status !== 'in');
    if (wants && p?.status !== 'wait' && this.waitingList.length >= MAX_WAITING) return;
    if (!p) {
      const guard = new ReplayGuard();
      if (!guard.accept(got.c)) return;
      this.makeRoom();
      p = { id, name: '', status: 'wait', s: m.s, key, guard, seen: false };
      this.people.set(id, p);
    } else if (wants && p.status !== 'wait') {
      // Volta para o fim da fila.
      this.people.delete(id);
      this.people.set(id, p);
      p.status = 'wait';
    }
    p.s = m.s;
    p.name = cleanName(m.name) || 'Jogador';
    this.answer(p);
    if (p.status === 'wait') this.changed();
  }

  private answer(p: Person) {
    const m: Answer = p.status === 'in'
      ? { type: 'answer', s: p.s, status: 'in', e: this.epoch, key: toBase32(this.roomKey), after: this.count.last }
      : { type: 'answer', s: p.s, status: p.status };
    this.send({ type: 'down', to: p.id, box: seal(p.key.down, { c: this.count.next(), m } satisfies Sealed<Answer>) });
  }

  /** Esquece recusados antigos para a lista não crescer sem fim. */
  private makeRoom() {
    if (this.people.size < MAX_PEOPLE) return;
    for (const p of this.people.values()) if (p.status === 'no' || p.status === 'out') { this.people.delete(p.id); return; }
  }

  private changed() {
    this.waitingList = [...this.people.values()].filter((p) => p.status === 'wait').map(({ id, name }) => ({ id, name }));
    this.emit();
  }
}

/**
 * Em que ponto o jogador está: ainda não pediu, pediu e o mestre não respondeu nada,
 * está na lista do mestre, entrou, foi recusado ou foi removido.
 */
export type GuestStatus = 'ask' | 'sent' | 'wait' | 'in' | 'no' | 'out';

/** Lado do jogador. */
export class GuestDoor extends Store {
  readonly id: string;
  private key: { up: Uint8Array; down: Uint8Array };
  private room: { e: number; key: Uint8Array; guard: ReplayGuard } | null = null;
  private down = new ReplayGuard();
  private count = counter();
  private s = toBase32(crypto.getRandomValues(new Uint8Array(16)));
  private statusNow: GuestStatus = 'ask';
  private name = '';

  constructor(private keys: Keys, roomPub: Uint8Array, private send: (m: Wire) => void, private on: {
    /** Aceito agora, ou de volta depois de cair. */
    enter: () => void;
    message: (m: RoomMessage) => void;
  }) {
    super();
    this.id = idOf(keys.pub);
    this.key = pairKeys(keys.secret, roomPub, roomPub, keys.pub);
  }

  get status() { return this.statusNow; }

  /** Pede para entrar. Depois de uma recusa, é um pedido novo. */
  knock(name: string) {
    this.name = name;
    const again = this.statusNow === 'no' || this.statusNow === 'out';
    if (this.statusNow !== 'in' && this.statusNow !== 'wait') this.set('sent');
    this.up({ type: 'knock', name, s: this.s, ...(again ? { again } : {}) });
  }

  /** O canal conectou de novo ou o mestre chegou: repete o pedido que estiver valendo. */
  retry() {
    if (this.statusNow === 'sent' || this.statusNow === 'wait' || this.statusNow === 'in') this.knock(this.name);
  }

  /** Mensagem para o mestre; só quem já entrou manda. */
  message(m: RoomMessage) { if (this.statusNow === 'in') this.up(m); }

  receive(w: Wire) {
    if (w?.type === 'all') {
      if (this.statusNow !== 'in' || !this.room) return;
      // A sala trocou de chave enquanto este jogador estava sem conexão.
      if (w.e !== this.room.e) { if (w.e > this.room.e) this.missedKey(); return; }
      const got = open(this.room.key, w.box) as Sealed<RoomMessage> | null;
      if (got?.m && this.room.guard.accept(got.c)) this.on.message(got.m);
      return;
    }
    if (w?.type !== 'down' || w.to !== this.id) return;
    const got = open(this.key.down, w.box) as Sealed<Answer> | null;
    const m = got?.m;
    if (!got || m?.type !== 'answer' || m.s !== this.s || !this.down.accept(got.c)) return;
    if (m.status !== 'in') {
      this.room = null;
      this.set(m.status);
      return;
    }
    const key = keyFromBase32(m.key);
    if (!key) return;
    if (this.room?.e !== m.e) this.room = { e: m.e, key, guard: new ReplayGuard(m.after) };
    this.set('in');
    this.on.enter();
  }

  private lastMissed = 0;
  /** `e` vai aberto e pode ser forjado: no máximo um pedido por segundo. */
  private missedKey() {
    const now = Date.now();
    if (now - this.lastMissed < 1000) return;
    this.lastMissed = now;
    this.retry();
  }

  private up(m: Knock | RoomMessage) {
    this.send({ type: 'up', from: toBase32(this.keys.pub), box: seal(this.key.up, { c: this.count.next(), m }) });
  }

  private set(status: GuestStatus) {
    if (this.statusNow === status) return;
    this.statusNow = status;
    this.emit();
  }
}
