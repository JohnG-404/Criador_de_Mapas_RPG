import type { Point } from '../core/grid/GridSystem';
import { isAreaShape, snapAreaOrigin, type AreaShape } from '../core/tools/effectArea';
import type { Editor, MapMark, Ruler } from '../editor/Editor';
import { cleanName } from '../table/rolls';
import type { RoomMessage } from './protocol';
import { Store } from './store';

/** O que o dedo ou o botão esquerdo faz no mapa do jogador. */
export type MarkMode = 'mover' | 'apontar' | 'medir';
export type MarkMessage = Extract<RoomMessage, { type: 'mark' | 'unmark' }>;
export const isMarkMessage = (m: { type: string }): m is MarkMessage => m?.type === 'mark' || m?.type === 'unmark';

/** Quanto tempo um ponto e uma régua ficam no mapa depois da última notícia. */
export const PING_MS = 4000;
export const RULER_MS = 10_000;
/** Arrastando a régua: intervalo mínimo entre mensagens, e aviso de que ela continua na mão. */
const SEND_EVERY_MS = 100;
const KEEP_EVERY_MS = 3000;

/** Id das marcas do mestre (os lugares dos jogadores têm ids sorteados). */
export const GM_MARK = 'mestredamesa';

const validId = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9]{8,32}$/.test(v);

/** Pontos e réguas dos jogadores que estão no mapa agora. Não entram no arquivo nem no desfazer. */
export class MarkBoard extends Store {
  private list: MapMark[] = [];
  private senders = new Set<(m: MarkMessage) => void>();
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** `own` é o id deste jogador: as marcas dele já aparecem na hora, sem esperar o mestre repassar. */
  constructor(private editor: Editor, private own: string | null = null) { super(); }

  get marks(): readonly MapMark[] { return this.list; }
  measure(m: MapMark): Ruler { return this.editor.measure(m.a, m.b, m.shape); }

  addSender(fn: (m: MarkMessage) => void) {
    this.senders.add(fn);
    return () => { this.senders.delete(fn); };
  }

  /** Mestre: confere a marca de um jogador, põe o nome dele e repassa a todos. */
  pass(m: MarkMessage, name: string) {
    const clean = this.put(m, name);
    if (clean) this.senders.forEach((fn) => fn(clean));
  }

  /** Mestre: manda uma marca dele para as telas dos jogadores. */
  relay(m: MarkMessage) { this.senders.forEach((fn) => fn(m)); }

  /** Marca que chegou do mestre. */
  show(m: MarkMessage) {
    if (m?.id !== this.own) this.put(m, m?.type === 'mark' ? cleanName(m.name) : '');
  }

  /** Põe ou tira uma marca desta tela. Devolve a mensagem limpa, ou null se ela não vale. */
  put(m: MarkMessage, name = ''): MarkMessage | null {
    if (!validId(m?.id)) return null;
    if (m.type === 'unmark') {
      this.set(this.list.filter((k) => k.author !== m.id || k.kind !== 'ruler'));
      return { type: 'unmark', id: m.id };
    }
    const doc = this.editor.playerDoc;
    if (m.type !== 'mark' || (m.kind !== 'ping' && m.kind !== 'ruler') || m.map !== doc.id) return null;
    const inside = (p: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.y) && !!doc.grid.worldToCell(p);
    if (!inside(m.a) || !inside(m.b)) return null;
    const { id, kind, map } = m;
    const a = { x: m.a.x, y: m.a.y }, b = { x: m.b.x, y: m.b.y };
    const shape = kind === 'ruler' && isAreaShape(m.shape) ? { shape: m.shape } : {};
    const at = Date.now();
    const mark: MapMark = { author: id, name, mine: id === this.own, kind, map, a, b, ...shape, at, until: at + (kind === 'ping' ? PING_MS : RULER_MS) };
    this.set([...this.list.filter((k) => k.author !== id || k.kind !== kind), mark]);
    return { type: 'mark', id, kind, map, a, b, ...shape, name };
  }

  stop() { clearTimeout(this.timer); this.set([]); }

  private set(list: MapMark[]) {
    clearTimeout(this.timer);
    if (!list.length && !this.list.length) return;
    this.list = list;
    if (list.length) {
      const next = Math.min(...list.map((m) => m.until));
      this.timer = setTimeout(() => this.set(this.list.filter((m) => m.until > Date.now())), Math.max(0, next - Date.now()));
    }
    this.editor.setMarks(list);
    this.emit();
  }
}

/** Lado do jogador: aponta com um toque e mede arrastando. */
export class PlayerMarker extends Store {
  mode: MarkMode = 'mover';
  /** O que Medir desenha: uma área de efeito, ou null para a distância. */
  shape: AreaShape | null = null;
  private drag: { map: string; a: Point; b: Point } | null = null;
  private lastSent = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private editor: Editor, private board: MarkBoard, private send: (m: MarkMessage) => void, private id: string, private name: () => string) { super(); }

  setMode(mode: MarkMode) {
    if (mode === this.mode) return;
    this.cancel();
    this.mode = mode;
    this.emit();
  }

  setShape(shape: AreaShape | null) {
    if (shape === this.shape) return;
    this.clear();
    this.shape = shape;
    this.emit();
  }

  ping(p: Point) { this.mark('ping', p, p); }

  /** Começa a régua no centro da célula (o círculo, também num canto). Devolve false fora do mapa. */
  start(p: Point): boolean {
    const a = this.shape ? snapAreaOrigin(this.editor.doc.grid, this.shape, p) : this.center(p);
    if (!a) return false;
    this.drag = { map: this.editor.doc.id, a, b: a };
    this.flush();
    return true;
  }

  dragTo(p: Point) {
    const d = this.drag;
    if (!d) return;
    // O mestre levou o grupo para outro mapa no meio da medida.
    if (d.map !== this.editor.doc.id) { this.cancel(); return; }
    const b = this.center(p);
    if (!b || (b.x === d.b.x && b.y === d.b.y)) return;
    d.b = b;
    this.board.put(this.message('ruler', d.a, d.b), this.name());
    const wait = this.lastSent + SEND_EVERY_MS - Date.now();
    clearTimeout(this.timer);
    if (wait <= 0) this.flush(); else this.timer = setTimeout(() => this.flush(), wait);
  }

  /** Solta: a régua fica mais um pouco no mapa. Um clique sem arrastar não mede nada. */
  drop() {
    const d = this.drag;
    if (!d) return;
    if (d.map !== this.editor.doc.id || (d.a.x === d.b.x && d.a.y === d.b.y)) { this.cancel(); return; }
    this.flush();
    clearTimeout(this.timer);
    this.drag = null;
  }

  cancel() { if (this.drag) this.clear(); }

  /** Apaga a régua deste jogador em todas as telas. Devolve false se não havia. */
  clear(): boolean {
    clearTimeout(this.timer);
    const had = !!this.drag || this.board.marks.some((m) => m.author === this.id && m.kind === 'ruler');
    this.drag = null;
    if (!had) return false;
    const m: MarkMessage = { type: 'unmark', id: this.id };
    this.board.put(m);
    this.send(m);
    return true;
  }

  stop() { clearTimeout(this.timer); this.drag = null; }

  private center(p: Point): Point | null {
    const cell = this.editor.doc.grid.worldToCell(p);
    return cell && this.editor.doc.grid.cellToWorld(cell);
  }

  private flush() {
    const d = this.drag;
    if (!d) return;
    if (d.map !== this.editor.doc.id) { this.cancel(); return; }
    this.lastSent = Date.now();
    this.mark('ruler', d.a, d.b);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), KEEP_EVERY_MS);
  }

  private mark(kind: 'ping' | 'ruler', a: Point, b: Point) {
    const m = this.message(kind, a, b);
    if (this.board.put(m, this.name())) this.send(m);
  }

  private message(kind: 'ping' | 'ruler', a: Point, b: Point): MarkMessage {
    return { type: 'mark', id: this.id, kind, map: this.editor.doc.id, a, b, ...(kind === 'ruler' && this.shape ? { shape: this.shape } : {}) };
  }
}

/** Lado do mestre: enquanto a área de efeito dele está no mapa, os jogadores a veem. */
export function shareGmAreas(editor: Editor, board: MarkBoard): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastSent = 0;
  let key = '';
  let shown = false;
  const current = (): MarkMessage | null => {
    const r = editor.overlay.ruler;
    if (!r?.shape || !editor.getState().shareAreas || editor.doc !== editor.playerDoc || (r.a.x === r.b.x && r.a.y === r.b.y)) return null;
    return { type: 'mark', id: GM_MARK, kind: 'ruler', map: editor.doc.id, a: r.a, b: r.b, shape: r.shape, name: 'Mestre' };
  };
  const flush = () => {
    clearTimeout(timer);
    const m = current();
    if (!m) return;
    lastSent = Date.now();
    shown = true;
    board.relay(m);
    // Mantém a área viva e a mostra a quem entrar depois.
    timer = setTimeout(flush, KEEP_EVERY_MS);
  };
  const hide = () => {
    clearTimeout(timer);
    if (shown) board.relay({ type: 'unmark', id: GM_MARK });
    shown = false;
  };
  const sync = () => {
    const m = current();
    const next = m ? JSON.stringify(m) : '';
    if (next === key) return;
    key = next;
    if (!m) { hide(); return; }
    clearTimeout(timer);
    timer = setTimeout(flush, Math.max(0, lastSent + SEND_EVERY_MS - Date.now()));
  };
  const offOverlay = editor.onOverlay(sync), offState = editor.subscribe(sync);
  return () => { offOverlay(); offState(); hide(); };
}
