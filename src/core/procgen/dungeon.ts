import { EMPTY } from '../doc/terrain';
import type { Cell, Point } from '../grid/GridSystem';
import { HexGrid } from '../grid/HexGrid';
import { createRng, type Rng } from './rng';
import type { GenObject, GenParams, GenResult } from './types';

const FLOOR = 4; // piso de pedra
const DOOR_CHANCE = 0.65;

interface Room { x: number; y: number; w: number; h: number }

/**
 * Masmorra: salas retangulares sem sobreposição ligadas por corredores em L
 * (cada sala à mais próxima já conectada, formando uma árvore, mais alguns
 * atalhos). Paredes contornam todo o piso; onde um corredor entra numa sala,
 * às vezes há uma porta. No grid hexagonal as salas são as mesmas (os lados
 * ficam em zigue-zague) e as paredes seguem as arestas dos hexágonos.
 */
export function generateDungeon(p: GenParams): GenResult {
  const rng = createRng(p.seed);
  const { cols, rows } = p;
  const floor = new Uint8Array(cols * rows); // 0 = rocha, 1 = sala, 2 = corredor
  const roomId = new Int32Array(cols * rows).fill(-1);
  const rooms = placeRooms(rng, cols, rows);
  rooms.forEach((r, id) => {
    for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
      floor[y * cols + x] = 1;
      roomId[y * cols + x] = id;
    }
  });

  const hex = p.hex ? hexLayout(p) : null;

  // Árvore de corredores (tipo Prim) e alguns atalhos para ter ciclos.
  const center = (r: Room) => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) });
  const connected = [0];
  const pending = rooms.map((_, i) => i).slice(1);
  const links: [number, number][] = [];
  while (pending.length) {
    let best: [number, number, number] | null = null;
    for (const a of connected) for (const b of pending) {
      const ca = center(rooms[a]), cb = center(rooms[b]);
      const d = Math.abs(ca.x - cb.x) + Math.abs(ca.y - cb.y);
      if (!best || d < best[2]) best = [a, b, d];
    }
    const [a, b] = best!;
    links.push([a, b]);
    connected.push(b);
    pending.splice(pending.indexOf(b), 1);
  }
  const extra = Math.floor(rooms.length / 4);
  for (let i = 0; i < extra && rooms.length > 2; i++) {
    const a = rng.int(0, rooms.length - 1);
    const b = rng.int(0, rooms.length - 1);
    if (a !== b) links.push([a, b]);
  }
  const carve = (x: number, y: number) => { if (!floor[y * cols + x]) floor[y * cols + x] = 2; };
  for (const [a, b] of links) {
    const ca = center(rooms[a]), cb = center(rooms[b]);
    const horizontalFirst = rng.chance(0.5);
    const corner = horizontalFirst ? { x: cb.x, y: ca.y } : { x: ca.x, y: cb.y };
    const draw = hex ? hex.line : line;
    draw(ca, corner, carve);
    draw(corner, cb, carve);
  }

  const terrain = new Uint8Array(cols * rows);
  for (let i = 0; i < floor.length; i++) terrain[i] = floor[i] ? FLOOR : EMPTY;

  const walls = hex ? hex.walls(floor, roomId, rng) : buildWalls(floor, roomId, cols, rows, p.cellSize, rng);
  const s = p.cellSize;
  const objects = furnish(rooms, rng, hex ? hex.pos : (x, y) => ({ x: x * s, y: y * s }));
  return { terrain, walls, objects };
}

function placeRooms(rng: Rng, cols: number, rows: number): Room[] {
  const rooms: Room[] = [];
  const target = Math.max(3, Math.min(30, Math.round((cols * rows) / 160)));
  const maxW = Math.max(4, Math.min(12, Math.floor(cols / 3)));
  const maxH = Math.max(4, Math.min(10, Math.floor(rows / 3)));
  for (let tries = 0; tries < target * 30 && rooms.length < target; tries++) {
    const w = rng.int(4, maxW);
    const h = rng.int(4, maxH);
    if (w > cols - 2 || h > rows - 2) continue;
    const x = rng.int(1, cols - w - 1);
    const y = rng.int(1, rows - h - 1);
    // Duas células de folga entre salas, para os corredores terem paredes dos dois lados.
    const clash = rooms.some((r) => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y);
    if (!clash) rooms.push({ x, y, w, h });
  }
  if (!rooms.length) rooms.push({ x: 1, y: 1, w: Math.max(1, cols - 2), h: Math.max(1, rows - 2) });
  return rooms;
}

function line(a: { x: number; y: number }, b: { x: number; y: number }, fn: (x: number, y: number) => void) {
  const dx = Math.sign(b.x - a.x), dy = Math.sign(b.y - a.y);
  let x = a.x, y = a.y;
  fn(x, y);
  while (x !== b.x || y !== b.y) {
    if (x !== b.x) x += dx; else y += dy;
    fn(x, y);
  }
}

/**
 * O que muda no grid hexagonal. As contas de vizinhança usam um grid local
 * (a caixa pode começar numa linha ímpar, que é deslocada meia célula); as
 * posições no mundo vêm de `p.center`.
 */
function hexLayout(p: GenParams) {
  const { cols, rows, cellSize: s } = p;
  const odd = p.center(0, 0).x > p.center(0, 1).x ? 1 : 0;
  const grid = new HexGrid(cols, rows + odd, s);
  const local = (x: number, y: number) => grid.cellToWorld({ col: x, row: y + odd });
  const cellAt = (pt: Point): Cell | null => {
    const c = grid.worldToCell(pt);
    return c && c.row >= odd ? { col: c.col, row: c.row - odd } : null;
  };

  /** Células sob o segmento entre os centros; cada uma é vizinha da anterior. */
  const hexLine = (a: { x: number; y: number }, b: { x: number; y: number }, fn: (x: number, y: number) => void) => {
    const from = local(a.x, a.y), to = local(b.x, b.y);
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (s / 8)));
    for (let i = 0; i <= steps; i++) {
      // O empurrãozinho desempata quando a linha corre em cima de uma aresta.
      const c = cellAt({ x: from.x + ((to.x - from.x) * i) / steps + s * 0.01, y: from.y + ((to.y - from.y) * i) / steps });
      if (c && c.col < cols && c.row < rows) fn(c.col, c.row);
    }
  };

  /**
   * Uma parede em cada aresta entre piso e rocha. Porta: na passagem de uma só
   * célula (rocha dos dois lados da aresta) onde o corredor encosta numa sala.
   */
  const walls = (floor: Uint8Array, roomId: Int32Array, rng: Rng) => {
    const id = (c: Cell | null) => (c && c.col < cols && c.row < rows && floor[c.row * cols + c.col] ? c.row * cols + c.col : -1);
    /** Vizinha do outro lado da aresta i (entre os vértices i e i+1), ou -1 se é rocha. */
    const across = (i: number, c: Point) => id(cellAt({ x: c.x + s * Math.cos((Math.PI / 3) * (i + 1)), y: c.y + s * Math.sin((Math.PI / 3) * (i + 1)) }));
    const center = (i: number) => local(i % cols, (i / cols) | 0);
    const inRoom = (i: number) => roomId[i] >= 0;
    const byRoom = (i: number) => inRoom(i) || [0, 1, 2, 3, 4, 5].some((k) => { const n = across(k, center(i)); return n >= 0 && inRoom(n); });
    const out: GenResult['walls'] = [];
    const doors: GenResult['walls'] = [];
    const hasDoor = new Set<number>();
    const radius = s / Math.sqrt(3);
    const round = (v: number) => Math.round(v * 1000) / 1000;
    for (let i = 0; i < floor.length; i++) {
      if (!floor[i]) continue;
      const here = center(i);
      const world = p.center(i % cols, (i / cols) | 0);
      const vertex = (k: number) => {
        const angle = (Math.PI / 180) * (30 + 60 * k);
        return { x: round(world.x + radius * Math.cos(angle)), y: round(world.y + radius * Math.sin(angle)) };
      };
      for (let e = 0; e < 6; e++) {
        const n = across(e, here);
        const edge = { a: vertex(e), b: vertex(e + 1) };
        if (n < 0) out.push({ ...edge, kind: 'wall' });
        // Cada aresta entre pisos é vista duas vezes; decide na primeira.
        else if (n > i && across((e + 5) % 6, here) < 0 && across((e + 1) % 6, here) < 0
          && (inRoom(i) !== inRoom(n) || byRoom(i) !== byRoom(n))
          && !hasDoor.has(i) && !hasDoor.has(n) && rng.chance(DOOR_CHANCE)) {
          doors.push({ ...edge, kind: 'door' });
          hasDoor.add(i).add(n);
        }
      }
    }
    return [...out, ...doors];
  };

  /** Posição da mobília: (x, y) em células, como no quadrado, dentro do hexágono da célula. */
  const pos = (x: number, y: number) => {
    const col = Math.floor(x), row = Math.floor(y);
    const c = p.center(col, row);
    return { x: c.x + (x - col - 0.5) * s, y: c.y + (y - row - 0.5) * grid.rowStep };
  };

  return { line: hexLine, walls, pos };
}

/**
 * Uma aresta de parede entre cada célula de piso e uma de rocha (ou a borda);
 * arestas alinhadas viram um segmento só. Entre sala e corredor, porta.
 */
function buildWalls(floor: Uint8Array, roomId: Int32Array, cols: number, rows: number, s: number, rng: Rng) {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? 0 : floor[y * cols + x]);
  const room = (x: number, y: number) => (x < 0 || y < 0 || x >= cols || y >= rows ? -1 : roomId[y * cols + x]);
  const walls: GenResult['walls'] = [];
  const doorEdges: GenResult['walls'] = [];
  // Arestas horizontais: entre (x, y-1) e (x, y), para y = 0..rows
  for (let y = 0; y <= rows; y++) {
    let start = -1;
    for (let x = 0; x <= cols; x++) {
      const up = at(x, y - 1), down = at(x, y);
      const wall = x < cols && (up ? 1 : 0) !== (down ? 1 : 0);
      if (wall && start < 0) start = x;
      if (!wall && start >= 0) {
        walls.push({ a: { x: start * s, y: y * s }, b: { x: x * s, y: y * s }, kind: 'wall' });
        start = -1;
      }
      // Porta: corredor de largura 1 entrando numa sala por cima/baixo.
      if (x < cols && up && down && (room(x, y - 1) >= 0) !== (room(x, y) >= 0) && !at(x - 1, room(x, y - 1) >= 0 ? y : y - 1) && !at(x + 1, room(x, y - 1) >= 0 ? y : y - 1) && rng.chance(DOOR_CHANCE)) {
        doorEdges.push({ a: { x: x * s, y: y * s }, b: { x: (x + 1) * s, y: y * s }, kind: 'door' });
      }
    }
  }
  // Arestas verticais: entre (x-1, y) e (x, y)
  for (let x = 0; x <= cols; x++) {
    let start = -1;
    for (let y = 0; y <= rows; y++) {
      const left = at(x - 1, y), right = at(x, y);
      const wall = y < rows && (left ? 1 : 0) !== (right ? 1 : 0);
      if (wall && start < 0) start = y;
      if (!wall && start >= 0) {
        walls.push({ a: { x: x * s, y: start * s }, b: { x: x * s, y: y * s }, kind: 'wall' });
        start = -1;
      }
      if (y < rows && left && right && (room(x - 1, y) >= 0) !== (room(x, y) >= 0)) {
        const corridorX = room(x - 1, y) >= 0 ? x : x - 1;
        if (!at(corridorX, y - 1) && !at(corridorX, y + 1) && rng.chance(DOOR_CHANCE)) {
          doorEdges.push({ a: { x: x * s, y: y * s }, b: { x: x * s, y: (y + 1) * s }, kind: 'door' });
        }
      }
    }
  }
  return [...walls, ...doorEdges];
}

function furnish(rooms: Room[], rng: Rng, pos: (x: number, y: number) => Point): GenObject[] {
  const out: GenObject[] = [];
  const put = (asset: string, x: number, y: number, rot = 0) => out.push({ asset, ...pos(x, y), rot, scale: 1 });
  rooms.forEach((r, i) => {
    // Tochas nas paredes de cima.
    if (r.w >= 5) { put('tocha', r.x + 0.5, r.y + 0.6); put('tocha', r.x + r.w - 0.5, r.y + 0.6); }
    const big = r.w >= 7 && r.h >= 5;
    if (big && rng.chance(0.6)) {
      put('tapete', r.x + r.w / 2, r.y + r.h / 2);
      put('mesa', r.x + r.w / 2, r.y + r.h / 2);
    }
    if (rng.chance(0.5)) {
      const n = rng.int(1, 3);
      for (let k = 0; k < n; k++) put('barril', r.x + 0.6 + k * 0.95, r.y + r.h - 0.6);
    }
    // Um baú no canto de algumas salas, garantido na última (o "tesouro").
    if (i === rooms.length - 1 || rng.chance(0.25)) put('bau', r.x + r.w - 1, r.y + r.h - 0.7);
    if (!big && rng.chance(0.3)) put('rochas', r.x + rng.int(1, Math.max(1, r.w - 2)) + 0.5, r.y + rng.int(1, Math.max(1, r.h - 2)) + 0.5, rng.int(0, 3) * 90);
  });
  return out;
}
