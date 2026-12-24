import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMap } from '../core/doc/serialize';
import { Editor } from '../editor/Editor';
import { GM_MARK, MarkBoard, PING_MS, PlayerMarker, RULER_MS, shareGmAreas } from './marks';
import { forPlayers, type RoomMessage } from './protocol';

/** Mestre, dois jogadores e a janela da TV. O mestre repassa as marcas, com o nome do lugar. */
function room() {
  const gm = new Editor({ name: 'm', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
  const board = new MarkBoard(gm);
  const at = (col: number, row: number) => gm.playerDoc.grid.cellToWorld({ col, row });
  const boards: MarkBoard[] = [];
  const sent: RoomMessage[] = [];
  board.addSender((m) => boards.forEach((b) => b.show(structuredClone(m))));
  const enter = (id: string, name: string) => {
    const ed = new Editor();
    const load = () => ed.loadDocument(parseMap(structuredClone(forPlayers(gm.playerDoc))));
    load();
    const own = new MarkBoard(ed, id);
    boards.push(own);
    const marker = new PlayerMarker(ed, own, (m) => { sent.push(m); board.pass(structuredClone(m), name); }, id, () => name);
    return { ed, board: own, marker, load };
  };
  return { gm, board, at, enter, sent };
}
const seen = (b: MarkBoard) => b.marks.map((m) => [m.kind, m.name]);

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

describe('apontar', () => {
  it('todos veem o ponto com o nome de quem apontou, e ele some sozinho', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana'), bia = r.enter('jogadora2', 'Bia');
    ana.marker.ping({ x: 50, y: 60 });
    for (const b of [r.board, bia.board]) expect(b.marks).toMatchObject([{ kind: 'ping', name: 'Ana', a: { x: 50, y: 60 } }]);
    // Na própria tela, a mesma cor (que vem do nome), marcada como minha.
    expect(ana.board.marks).toMatchObject([{ name: 'Ana', mine: true }]);
    expect(bia.board.marks[0].mine).toBe(false);
    vi.advanceTimersByTime(PING_MS + 10);
    for (const b of [r.board, ana.board, bia.board]) expect(b.marks).toEqual([]);
  });

  it('cada jogador tem um ponto só: o novo vale no lugar do antigo', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana'), bia = r.enter('jogadora2', 'Bia');
    ana.marker.ping(r.at(1, 1));
    bia.marker.ping(r.at(2, 2));
    vi.advanceTimersByTime(PING_MS - 100);
    ana.marker.ping(r.at(3, 3));
    vi.advanceTimersByTime(200);
    expect(r.board.marks).toMatchObject([{ name: 'Ana', a: r.at(3, 3) }]);
  });

  it('fora do mapa não aponta', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana');
    ana.marker.ping({ x: -50, y: 60 });
    expect(r.sent).toEqual([]);
  });
});

describe('medir', () => {
  it('mede de centro a centro e os outros acompanham; continua um tempo depois de soltar', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana'), bia = r.enter('jogadora2', 'Bia');
    const a = r.at(1, 1), b = r.at(5, 3);
    expect(ana.marker.start({ x: a.x + 5, y: a.y - 4 })).toBe(true);
    ana.marker.dragTo({ x: b.x - 6, y: b.y + 3 });
    ana.marker.drop();
    for (const x of [r.board, ana.board, bia.board]) {
      expect(x.marks).toMatchObject([{ kind: 'ruler', a, b }]);
      expect(x.measure(x.marks[0])).toMatchObject({ cells: 4, meters: 6 });
    }
    expect(seen(bia.board)).toEqual([['ruler', 'Ana']]);
    vi.advanceTimersByTime(RULER_MS + 10);
    expect(bia.board.marks).toEqual([]);
  });

  it('manda no máximo uma posição a cada 100 ms, e a última sempre chega', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana');
    ana.marker.start(r.at(0, 0));
    for (let i = 1; i < 10; i++) ana.marker.dragTo(r.at(i, 0));
    expect(r.sent).toHaveLength(1);
    vi.advanceTimersByTime(100);
    expect(r.sent).toHaveLength(2);
    expect(r.board.marks[0].b).toEqual(r.at(9, 0));
    ana.marker.dragTo(r.at(9, 9));
    ana.marker.drop();
    expect(r.board.marks[0].b).toEqual(r.at(9, 9));
  });

  it('a régua não some enquanto o jogador segura', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana');
    ana.marker.start(r.at(0, 0));
    ana.marker.dragTo(r.at(4, 0));
    vi.advanceTimersByTime(RULER_MS * 2);
    expect(r.board.marks).toHaveLength(1);
    expect(ana.board.marks).toHaveLength(1);
    ana.marker.drop();
    vi.advanceTimersByTime(RULER_MS + 10);
    expect(r.board.marks).toEqual([]);
  });

  it('apagar, cancelar e clicar sem arrastar tiram a régua de todos', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana'), bia = r.enter('jogadora2', 'Bia');
    const draw = () => { ana.marker.start(r.at(0, 0)); ana.marker.dragTo(r.at(4, 0)); };
    draw(); ana.marker.drop();
    expect(ana.marker.clear()).toBe(true);
    expect([r.board.marks, ana.board.marks, bia.board.marks]).toEqual([[], [], []]);
    expect(ana.marker.clear()).toBe(false);
    draw(); vi.advanceTimersByTime(200); ana.marker.cancel();
    expect(bia.board.marks).toEqual([]);
    ana.marker.start(r.at(2, 2)); ana.marker.drop();
    vi.advanceTimersByTime(200);
    expect(bia.board.marks).toEqual([]);
  });

  it('sobrevive a uma edição do mestre no meio do arraste, mas não à troca de mapa', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana');
    ana.marker.start(r.at(0, 0));
    ana.load();
    ana.marker.dragTo(r.at(4, 0));
    expect(ana.board.marks).toMatchObject([{ b: r.at(4, 0) }]);
    ana.ed.loadDocument(new Editor().doc);
    ana.marker.dragTo(r.at(5, 0));
    expect(ana.board.marks).toEqual([]);
    ana.marker.drop();
    expect(ana.board.marks).toEqual([]);
  });
});

describe('o que o mestre aceita', () => {
  it('recusa posições inválidas, fora do mapa ou de outro mapa', () => {
    const r = room();
    const map = r.gm.playerDoc.id;
    const ok = { type: 'mark', id: 'jogadora1', kind: 'ping', map, a: { x: 5, y: 5 }, b: { x: 5, y: 5 } } as const;
    const bad = [
      { ...ok, map: 'outro' }, { ...ok, kind: 'x' }, { ...ok, a: null }, { ...ok, a: { x: '1', y: 2 } },
      { ...ok, b: { x: Infinity, y: 0 } }, { ...ok, a: { x: 1e9, y: 5 } }, { ...ok, id: 'a b' },
    ];
    for (const m of bad) r.board.pass(m as never, 'Ana');
    expect(r.board.marks).toEqual([]);
    r.board.pass({ ...ok, name: 'Mestre' }, 'Ana');
    expect(seen(r.board)).toEqual([['ping', 'Ana']]);
  });

  it('entrega as marcas para a visualização do mapa', () => {
    const r = room();
    const drawn = vi.fn();
    r.gm.onOverlay(drawn);
    r.enter('jogadora1', 'Ana').marker.ping(r.at(1, 1));
    expect(drawn).toHaveBeenCalled();
    expect(r.gm.marks).toHaveLength(1);
  });
});

describe('áreas de efeito', () => {
  it('a área do jogador chega aos outros com o formato; formato inválido vira régua', () => {
    const r = room();
    const ana = r.enter('jogadora1', 'Ana'), bia = r.enter('jogadora2', 'Bia');
    ana.marker.setShape('cone');
    ana.marker.start(r.at(1, 1)); ana.marker.dragTo(r.at(4, 1)); ana.marker.drop();
    for (const b of [r.board, bia.board]) expect(b.marks).toMatchObject([{ name: 'Ana', shape: 'cone' }]);
    // Trocar o formato apaga a área antiga de todos.
    ana.marker.setShape(null);
    expect(bia.board.marks).toEqual([]);
    r.board.pass({ type: 'mark', id: 'jogadora1', kind: 'ruler', map: r.gm.playerDoc.id, a: r.at(0, 0), b: r.at(1, 0), shape: 'x' as never }, 'Ana');
    expect(r.board.marks[0].shape).toBeUndefined();
  });

  it('a do mestre aparece enquanto está no mapa e some com Esc', () => {
    const r = room();
    const stop = shareGmAreas(r.gm, r.board);
    const bia = r.enter('jogadora2', 'Bia');
    r.gm.setRulerShape('circle');
    r.gm.pointerDown(r.at(2, 2)); r.gm.pointerMove(r.at(5, 2));
    vi.advanceTimersByTime(150);
    expect(bia.board.marks).toMatchObject([{ author: GM_MARK, name: 'Mestre', shape: 'circle', b: r.at(5, 2) }]);
    r.gm.pointerUp();
    vi.advanceTimersByTime(RULER_MS * 3);
    expect(bia.board.marks).toHaveLength(1);
    r.gm.clearRuler();
    expect(bia.board.marks).toEqual([]);
    stop();
  });

  it('não mostra a régua comum, a área desligada nem a de um mapa que os jogadores não veem', () => {
    const r = room();
    const stop = shareGmAreas(r.gm, r.board);
    const bia = r.enter('jogadora2', 'Bia');
    const draw = () => { r.gm.pointerDown(r.at(2, 2)); r.gm.pointerMove(r.at(5, 2)); r.gm.pointerUp(); vi.advanceTimersByTime(150); };
    r.gm.setTool('ruler'); draw();
    expect(bia.board.marks).toEqual([]);
    r.gm.setRulerShape('line'); draw();
    expect(bia.board.marks).toHaveLength(1);
    r.gm.setShareAreas(false);
    expect(bia.board.marks).toEqual([]);
    r.gm.setShareAreas(true); vi.advanceTimersByTime(150);
    expect(bia.board.marks).toHaveLength(1);
    r.gm.addMap({ name: 'Outro', gridKind: 'square', cols: 10, rows: 10, fill: 1, cellMeters: 1.5 });
    expect(r.gm.doc).not.toBe(r.gm.playerDoc);
    expect(bia.board.marks).toEqual([]);
    r.gm.setTool('ruler'); draw();
    expect(bia.board.marks).toEqual([]);
    stop();
  });
});
