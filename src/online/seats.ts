import type { Point } from '../core/grid/GridSystem';
import { checkWalk, stepTowards, type WalkBlock } from '../core/doc/movement';
import type { MapDocument } from '../core/doc/MapDocument';
import { shownToPlayers } from '../core/doc/playerSight';
import type { Token } from '../core/doc/objects';
import type { AttackRequest } from '../editor/combat';
import type { Editor } from '../editor/Editor';
import { cleanName } from '../table/rolls';
import { newRoomCode, type RoomMessage } from './protocol';
import { Store } from './store';

/** Como os jogadores movem o próprio token: direto, com o mestre aprovando, ou de jeito nenhum. */
export type MoveMode = 'livre' | 'aprovar' | 'travado';
export const MOVE_MODES: readonly { id: MoveMode; name: string; help: string }[] = [
  { id: 'livre', name: 'Livre', help: 'Cada jogador move o próprio personagem na hora.' },
  { id: 'aprovar', name: 'Com aprovação', help: 'Cada movimento espera você permitir.' },
  { id: 'travado', name: 'Bloqueado', help: 'Só você move os personagens.' },
];

/** Lugar de um jogador na sala: quem é e qual personagem é o dele. */
export interface Seat {
  id: string;
  name: string;
  token: string | null;
  online: boolean;
}

export type MoveRefusal = WalkBlock | 'travado' | 'mapa' | 'dono' | 'mestre' | 'ocupado';
export const REFUSAL_TEXT: Record<MoveRefusal, string> = {
  fora: 'Esse lugar fica fora do mapa.',
  parede: 'Não há caminho até lá: tem parede ou porta fechada.',
  nevoa: 'Você ainda não enxerga esse lugar.',
  travado: 'O mestre bloqueou o movimento.',
  mapa: 'O mestre mudou de mapa.',
  dono: 'Esse personagem não é mais seu.',
  mestre: 'O mestre não permitiu esse movimento.',
  ocupado: 'O mestre está movendo o seu personagem.',
};

export interface MoveRequest {
  seat: string;
  n: number;
  token: string;
  map: string;
  x: number;
  y: number;
}

/** Resolve um ataque no app do mestre: o erro, ou as rolagens que os jogadores podem ver. */
export type Fight = (r: AttackRequest) => { error: string | null; rolls: string[]; wait: boolean };

const KEY_MODE = 'atlas-board:sala-movimento';
const MAX_SEATS = 40;
const MAX_TARGETS = 40;
const isMode = (v: unknown): v is MoveMode => MOVE_MODES.some((m) => m.id === v);
const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{8,32}$/.test(v);
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))].slice(0, MAX_TARGETS) : []);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Lado do mestre: quem está na sala, de quem é cada personagem e os pedidos de
 * movimento. O mapa do mestre é o que vale, então todo movimento é conferido aqui.
 */
export class SeatTable extends Store {
  private seatList: Seat[] = [];
  private requestList: MoveRequest[] = [];
  private modeNow: MoveMode = 'livre';

  constructor(private editor: Editor, private send: (m: RoomMessage) => void, private fight?: Fight) {
    super();
    try {
      const saved = localStorage.getItem(KEY_MODE);
      if (isMode(saved)) this.modeNow = saved;
    } catch { /* sem armazenamento: começa no padrão */ }
  }

  get seats(): readonly Seat[] { return this.seatList; }
  get requests(): readonly MoveRequest[] { return this.requestList; }
  get mode() { return this.modeNow; }

  /** Personagens que podem ser de um jogador, no mapa que eles estão vendo. */
  characters(): Token[] { return this.editor.playerDoc.tokens.all().filter((t) => t.pc); }

  setMode(mode: MoveMode) {
    if (mode === this.modeNow) return;
    this.modeNow = mode;
    try { localStorage.setItem(KEY_MODE, mode); } catch { /* só não lembra */ }
    if (mode === 'travado') this.dropRequests(() => true, 'travado');
    this.publish();
  }

  /** Dá um personagem a um jogador (ou tira, com null). O mestre pode passar por cima de quem já tem. */
  assign(seatId: string, token: string | null) {
    const seat = this.seatList.find((s) => s.id === seatId);
    if (!seat || seat.token === token) return;
    for (const s of this.seatList) if (token && s.token === token) s.token = null;
    seat.token = token;
    this.dropRequests((r) => this.seatList.find((s) => s.id === r.seat)?.token !== r.token, 'dono');
    this.publish();
  }

  receive(m: RoomMessage) {
    if (m?.type !== 'join' && m?.type !== 'claim' && m?.type !== 'move' && m?.type !== 'attack') return;
    if (!validId(m.id)) return;
    let seat = this.seatList.find((s) => s.id === m.id);
    if (m.type === 'join') {
      const name = cleanName(m.name) || 'Jogador';
      if (!seat) {
        if (this.seatList.length >= MAX_SEATS) return;
        seat = { id: m.id, name, token: null, online: true };
        this.seatList.push(seat);
      }
      seat.name = name;
      seat.online = true;
      this.publish();
    } else if (!seat) return;
    else if (m.type === 'claim') this.claim(seat, m.token);
    else if (m.type === 'attack') this.attack(seat, m);
    else this.move(seat, m);
  }

  /** Presença do canal: ids dos jogadores conectados agora. Quem sai guarda o personagem para quando voltar. */
  setOnline(ids: string[]) {
    let changed = false;
    for (const s of this.seatList) {
      const online = ids.includes(s.id);
      if (s.online !== online) { s.online = online; changed = true; }
    }
    const kept = this.seatList.filter((s) => s.online || s.token);
    if (!changed && kept.length === this.seatList.length) return;
    this.seatList = kept;
    this.publish();
  }

  /** O mestre tirou o jogador da sala: o personagem dele fica livre. */
  remove(id: string) {
    this.requestList = this.requestList.filter((r) => r.seat !== id);
    this.seatList = this.seatList.filter((s) => s.id !== id);
    this.publish();
  }

  /** O mapa mudou: pedidos que não fazem mais sentido são recusados. */
  refresh() {
    const doc = this.editor.playerDoc;
    this.dropRequests((r) => r.map !== doc.id || !doc.tokens.get(r.token)?.pc, 'mapa');
    this.changed();
  }

  answer(seatId: string, allow: boolean) {
    const r = this.requestList.find((q) => q.seat === seatId);
    if (!r) return;
    this.requestList = this.requestList.filter((q) => q !== r);
    if (allow) this.apply(r); else this.refuse(r, 'mestre');
    this.changed();
  }

  /** Manda a lista de lugares para a sala. */
  publish() {
    this.send({ type: 'seats', mode: this.modeNow, list: this.seatList.map((s) => ({ ...s })), marks: true, ...(this.fight ? { attacks: true } : {}) });
    this.changed();
  }

  private claim(seat: Seat, token: unknown) {
    if (token === null) return this.assign(seat.id, null);
    const free = typeof token === 'string' && this.characters().some((t) => t.id === token)
      // Quem caiu e voltou em outro aparelho pode retomar o personagem.
      && !this.seatList.some((s) => s.token === token && s.online && s !== seat);
    if (free) this.assign(seat.id, token);
    else this.publish();
  }

  private move(seat: Seat, m: Extract<RoomMessage, { type: 'move' }>) {
    if (!finite(m.x) || !finite(m.y) || !finite(m.n) || typeof m.token !== 'string' || typeof m.map !== 'string') return;
    const r: MoveRequest = { seat: seat.id, n: m.n, token: m.token, map: m.map, x: m.x, y: m.y };
    const doc = this.editor.playerDoc;
    const t = doc.tokens.get(r.token);
    // Um pedido novo vale no lugar do anterior.
    this.requestList = this.requestList.filter((q) => q.seat !== seat.id);
    if (seat.token !== r.token) this.refuse(r, 'dono');
    else if (r.map !== doc.id || !t?.pc) this.refuse(r, 'mapa');
    else if (this.modeNow === 'travado') this.refuse(r, 'travado');
    else if (this.modeNow === 'livre') this.apply(r);
    else {
      const walk = checkWalk(doc, t, r);
      if (!walk.ok) this.refuse(r, walk.reason);
      else {
        const req = { ...r, x: walk.x, y: walk.y };
        this.requestList = [...this.requestList, req];
        this.reply(req, 'wait');
      }
    }
    this.changed();
  }

  /** Só vale com o personagem do próprio jogador, contra quem ele pode ver no mapa que está vendo. */
  private attack(seat: Seat, m: Extract<RoomMessage, { type: 'attack' }>) {
    if (!this.fight || !finite(m.n)) return;
    const doc = this.editor.playerDoc;
    const me = typeof m.token === 'string' && m.token === seat.token ? doc.tokens.get(m.token) : undefined;
    const attack = Number.isInteger(m.attack) ? me?.sheet?.attacks?.[m.attack] : undefined;
    const targets = ids(m.targets);
    const seen = shownToPlayers(doc);
    // Alvo que sumiu e alvo escondido dão a mesma resposta: ela não pode revelar quem está na névoa.
    const visible = targets.every((id) => { const t = doc.tokens.get(id); return !!t?.sheet && id !== seat.token && seen(t); });
    const error = m.map !== doc.id ? REFUSAL_TEXT.mapa
      : !me?.pc ? REFUSAL_TEXT.dono
      : !attack ? 'Esse ataque não está mais na ficha.'
      : !targets.length ? 'Escolha um alvo.'
      : !visible ? 'Esse alvo não está mais à vista.'
      : attack.roll && targets.length > 1 ? 'Esse ataque é contra um alvo só.' : null;
    const res = error || !me ? { error, rolls: [], wait: false }
      : this.fight({ attackerId: me.id, attack: m.attack, targetIds: targets, halfIds: ids(m.half), by: seat.name });
    this.send({ type: 'attacked', id: seat.id, n: m.n, rolls: res.rolls, ...(res.wait ? { wait: true } : {}), ...(res.error ? { error: res.error } : {}) });
  }

  private apply(r: MoveRequest) {
    const doc = this.editor.playerDoc;
    if (r.map !== doc.id) return this.refuse(r, 'mapa');
    const who = this.seatList.find((s) => s.id === r.seat)?.name ?? 'Jogador';
    const res = this.editor.movePlayerToken(r.token, r, who);
    if (res.ok) this.reply({ ...r, x: res.x, y: res.y }, 'ok');
    else this.refuse(r, res.reason);
  }

  /** A recusa leva a posição verdadeira, para a tela do jogador voltar a ela. */
  private refuse(r: MoveRequest, reason: MoveRefusal) {
    const t = this.editor.playerDoc.tokens.get(r.token);
    this.reply(t && this.editor.playerDoc.id === r.map ? { ...r, x: t.x, y: t.y } : r, 'no', reason);
  }

  private reply(r: MoveRequest, status: 'ok' | 'wait' | 'no', reason?: MoveRefusal) {
    this.send({ type: 'moved', id: r.seat, n: r.n, token: r.token, map: r.map, x: r.x, y: r.y, status, ...(reason ? { reason } : {}) });
  }

  private dropRequests(drop: (r: MoveRequest) => boolean, reason: MoveRefusal) {
    const out = this.requestList.filter(drop);
    if (!out.length) return;
    this.requestList = this.requestList.filter((r) => !out.includes(r));
    for (const r of out) this.refuse(r, reason);
  }

  /** Atualiza a interface e os traços dos pedidos no mapa do mestre. */
  private changed() {
    const doc = this.editor.playerDoc;
    this.editor.setGuides(this.requestList.flatMap((r) => {
      const t = doc.tokens.get(r.token);
      return t ? [{ map: r.map, token: r.token, from: { x: t.x, y: t.y }, to: { x: r.x, y: r.y } }] : [];
    }));
    this.emit();
  }
}

const REPLY_TIMEOUT_MS = 8000;
const STEP_MS = 120;

/** Um ataque pedido por este jogador e o que o mestre respondeu. */
export interface Strike {
  n: number;
  token: string;
  /** Nome do ataque. */
  what: string;
  at: number;
  status: 'sent' | 'done' | 'error';
  /** Ids das rolagens, na crônica da mesa. */
  rolls: string[];
  /** O mestre ainda vai confirmar o dano. */
  wait?: boolean;
  error?: string;
}

interface Pending { n: number; token: string; map: string; x: number; y: number; status: 'sent' | 'wait' }

/**
 * Lado do jogador: escolhe o personagem e o move. O token anda na hora na tela
 * e volta se o mestre recusar ou não responder.
 */
export class PlayerSeat extends Store {
  seats: Seat[] = [];
  mode: MoveMode = 'livre';
  /** O app do mestre repassa pontos e réguas. */
  canMark = false;
  /** O app do mestre resolve os ataques dos jogadores. */
  canAttack = false;
  strike: Strike | null = null;
  /** Recado para o jogador (movimento recusado, sem resposta...). `at` muda a cada recado. */
  notice: { text: string; at: number } | null = null;
  private pending: Pending | null = null;
  private drag: { from: Point; dx: number; dy: number; to: Point } | null = null;
  /** Posição confirmada pelo mestre. */
  private base: Point | null = null;
  private n = Date.now();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastStep = 0;
  private strikeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Alvos marcados na ficha: ganham um traço no mapa. */
  private aims: string[] = [];
  private held: MapDocument | null = null;

  constructor(private editor: Editor, private send: (m: RoomMessage) => void, readonly id = newRoomCode()) { super(); }

  get me() { return this.seats.find((s) => s.id === this.id) ?? null; }
  /** O personagem deste jogador, se estiver no mapa atual. */
  get token(): Token | null {
    const id = this.me?.token;
    const t = id ? this.editor.doc.tokens.get(id) : undefined;
    return t?.pc ? t : null;
  }
  get waiting() { return this.pending?.status === 'wait'; }
  get canMove() { return !!this.token && this.mode !== 'travado'; }

  characters(): { token: Token; owner: Seat | null }[] {
    return this.editor.doc.tokens.all().filter((t) => t.pc)
      .map((token) => ({ token, owner: this.seats.find((s) => s.token === token.id && s.online) ?? null }));
  }

  join(name: string) { this.send({ type: 'join', id: this.id, name }); }
  claim(token: string | null) { this.send({ type: 'claim', id: this.id, token }); }

  /** Mapa novo do mestre. Durante um arraste ele espera, para o token não fugir da mão. */
  loadMap(doc: MapDocument) {
    if (this.drag && doc.id === this.editor.doc.id) { this.held = doc; return; }
    this.drag = null;
    this.held = null;
    const p = this.pending;
    const t = p ? doc.tokens.get(p.token) : undefined;
    if (p && (p.map !== doc.id || !t)) this.clearPending();
    this.base = null;
    if (p && t && this.pending) {
      this.base = { x: t.x, y: t.y };
      // Este mapa saiu antes de o mestre receber o movimento: mantém o token onde o jogador o pôs.
      if (p.status === 'sent') doc.tokens.put(t.id, { ...t, x: p.x, y: p.y });
    }
    this.editor.loadDocument(doc);
    this.changed();
  }

  receive(m: RoomMessage) {
    if (m?.type === 'seats') {
      if (!Array.isArray(m.list) || !isMode(m.mode)) return;
      this.seats = m.list.filter((s) => validId(s?.id)).slice(0, MAX_SEATS)
        .map((s) => ({ id: s.id, name: cleanName(s.name) || 'Jogador', token: typeof s.token === 'string' ? s.token : null, online: !!s.online }));
      this.mode = m.mode;
      this.canMark = m.marks === true;
      this.canAttack = m.attacks === true;
      if (this.drag && !this.canMove) this.cancelDrag();
      this.changed();
    } else if (m?.type === 'moved') this.moved(m);
    else if (m?.type === 'attacked') this.attacked(m);
  }

  // ---- gestos (chamados pela visualização, em coordenadas do mundo)
  /** O ponto está em cima do meu token? `slack` aumenta o alvo para o dedo. */
  hit(p: Point, slack = 0) {
    const t = this.canMove ? this.token : null;
    return !!t && Math.hypot(p.x - t.x, p.y - t.y) <= Math.max((t.size * this.editor.doc.grid.cellSize) / 2, slack);
  }

  grab(p: Point, slack = 0): boolean {
    if (!this.hit(p, slack)) return false;
    const t = this.token!;
    this.drag = { from: { x: t.x, y: t.y }, dx: t.x - p.x, dy: t.y - p.y, to: { x: t.x, y: t.y } };
    return true;
  }

  dragTo(p: Point) {
    const d = this.drag;
    const grid = this.editor.doc.grid;
    const cell = d && grid.worldToCell({ x: p.x + d.dx, y: p.y + d.dy });
    if (!d || !cell) return;
    const to = grid.cellToWorld(cell);
    if (to.x === d.to.x && to.y === d.to.y) return;
    d.to = to;
    this.place(this.me?.token, to);
    this.changed();
  }

  drop() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.place(this.me?.token, d.from);
    const held = this.held;
    if (held) this.loadMap(held);
    if (d.to.x !== d.from.x || d.to.y !== d.from.y) this.tryMove(d.to);
    this.changed();
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    this.place(this.me?.token, d.from);
    if (this.held) this.loadMap(this.held);
    this.changed();
  }

  /** Um passo pelo teclado. Devolve false se não há personagem para mover. */
  step(dir: Point): boolean {
    const t = this.canMove ? this.token : null;
    if (!t) return false;
    const now = Date.now();
    if (this.drag || now - this.lastStep < STEP_MS) return true;
    this.lastStep = now;
    const to = stepTowards(this.editor.doc, t, dir);
    if (to) this.tryMove(to);
    return true;
  }

  stop() { clearTimeout(this.timer); clearTimeout(this.strikeTimer); }

  // ---- ataques (chamados pela ficha)
  aim(targets: string[]) { this.aims = targets; this.changed(); }

  /** Pede ao mestre o ataque nº `attack` da ficha. Um de cada vez. */
  attack(attack: number, targets: string[], half: string[] = []) {
    const t = this.token;
    const a = t?.sheet?.attacks?.[attack];
    if (!t || !a || !this.canAttack || !targets.length || this.strike?.status === 'sent') return;
    const s: Strike = { n: ++this.n, token: t.id, what: a.name || 'Ataque', at: Date.now(), status: 'sent', rolls: [] };
    this.strike = s;
    clearTimeout(this.strikeTimer);
    this.strikeTimer = setTimeout(() => {
      if (this.strike !== s) return;
      // A resposta também pode ter se perdido: repetir sem olhar poderia tirar o dano duas vezes.
      this.strike = { ...s, status: 'error', error: 'O mestre não respondeu. Veja nos Dados se o ataque saiu antes de repetir.' };
      this.emit();
    }, REPLY_TIMEOUT_MS);
    this.send({ type: 'attack', id: this.id, n: s.n, token: t.id, map: this.editor.doc.id, attack, targets, ...(half.length ? { half } : {}) });
    this.emit();
  }

  private attacked(m: Extract<RoomMessage, { type: 'attacked' }>) {
    const s = this.strike;
    if (m.id !== this.id || !s || m.n !== s.n) return;
    clearTimeout(this.strikeTimer);
    const error = typeof m.error === 'string' ? m.error.slice(0, 200) : undefined;
    this.strike = { ...s, status: error ? 'error' : 'done', rolls: ids(m.rolls), wait: m.wait === true, error };
    this.emit();
  }

  private tryMove(to: Point) {
    const t = this.canMove ? this.token : null;
    if (!t) return;
    // A mesma conferência do mestre, para responder na hora.
    const walk = checkWalk(this.editor.doc, t, to);
    if (!walk.ok) { this.say(REFUSAL_TEXT[walk.reason]); return; }
    if (this.pending?.status !== 'sent') this.base = { x: t.x, y: t.y };
    const p: Pending = { n: ++this.n, token: t.id, map: this.editor.doc.id, x: walk.x, y: walk.y, status: 'sent' };
    this.pending = p;
    this.notice = null;
    this.place(t.id, walk);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.pending !== p) return;
      this.rollback();
      this.say('O mestre não respondeu. Confira se a sala continua aberta.');
    }, REPLY_TIMEOUT_MS);
    this.send({ type: 'move', id: this.id, n: p.n, token: p.token, map: p.map, x: p.x, y: p.y });
    this.changed();
  }

  private moved(m: Extract<RoomMessage, { type: 'moved' }>) {
    if (m.map !== this.editor.doc.id || !finite(m.x) || !finite(m.y)) return;
    if (m.id !== this.id) {
      // Outro jogador andou: mostra antes de o mapa completo chegar.
      if (m.status === 'ok' && m.token !== this.me?.token) this.place(m.token, m);
      return;
    }
    const p = this.pending;
    if (m.status !== 'wait' && m.token === p?.token) this.base = { x: m.x, y: m.y };
    // Resposta de um passo anterior: o mais novo ainda está a caminho.
    if (!p || m.n !== p.n) return;
    clearTimeout(this.timer);
    if (m.status === 'wait') {
      p.status = 'wait';
      if (!this.drag) this.place(p.token, this.base);
    } else {
      this.rollback();
      if (m.status === 'no') this.say(REFUSAL_TEXT[m.reason as MoveRefusal] ?? REFUSAL_TEXT.mestre);
    }
    this.changed();
  }

  /** Encerra o pedido e põe o token na última posição confirmada. */
  private rollback() {
    const p = this.pending;
    const base = this.base;
    this.clearPending();
    if (!p || !base) return;
    if (this.drag) this.drag.from = base; else this.place(p.token, base);
    this.changed();
  }

  private clearPending() { clearTimeout(this.timer); this.pending = null; }

  private place(id: string | null | undefined, p: Point | null) {
    const tokens = this.editor.doc.tokens;
    const t = id ? tokens.get(id) : undefined;
    if (!t || !p || (t.x === p.x && t.y === p.y)) return;
    tokens.put(t.id, { ...t, x: p.x, y: p.y });
    tokens.emit();
  }

  private say(text: string) { this.notice = { text, at: Date.now() }; this.emit(); }

  private changed() {
    const map = this.editor.doc.id;
    const t = this.token;
    const d = this.drag;
    const p = this.pending;
    const guides = d && t ? [{ map, token: t.id, from: d.from, to: d.to, bad: !checkWalk(this.editor.doc, d.from, d.to).ok }]
      : p?.status === 'wait' && this.base ? [{ map, token: p.token, from: this.base, to: { x: p.x, y: p.y } }] : [];
    const aims = t ? this.aims.flatMap((id) => {
      const to = id !== t.id && this.editor.doc.tokens.get(id);
      return to ? [{ map, token: id, from: { x: t.x, y: t.y }, to: { x: to.x, y: to.y } }] : [];
    }) : [];
    this.editor.setGuides([...guides, ...aims], this.canMove ? t?.id ?? null : null);
    this.emit();
  }
}
