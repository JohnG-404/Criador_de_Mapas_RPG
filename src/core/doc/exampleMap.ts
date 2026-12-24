import { ELEV_ZERO } from './elevation';
import { FOG_CLEAR, FOG_HIDDEN, MapDocument } from './MapDocument';
import { TORCH_LIGHT, type LightSpec } from './lighting';
import type { Campaign } from './serialize';
import { tokenTemplate } from './tokenTemplates';
import { visibleCells } from './vision';

/** Terrenos usados no exemplo (ids de terrain.ts). */
const T = { grama: 1, terra: 2, agua: 3, pedra: 4, areia: 5, floresta: 9, madeira: 12, caverna: 13, seixos: 16, folhas: 18, trilha: 21 } as const;

/** Alcance da visão dos personagens do exemplo, em células. */
const VISION = 9;

/** Atalhos para montar um mapa contando em células (podem ser fracionadas), com ids previsíveis. */
function builder(doc: MapDocument) {
  const px = doc.grid.cellSize;
  let n = 0;
  const id = (prefix: string) => `${prefix}-ex${++n}`;
  const at = (col: number, row: number) => ({ x: col * px, y: row * px });
  /** Centro da célula. */
  const mid = (col: number, row: number) => at(col + 0.5, row + 0.5);
  return {
    /** Pinta as células (inclusive as duas pontas) que passam no filtro. */
    paint(c0: number, r0: number, c1: number, r1: number, terrain: number, when: (c: number, r: number) => boolean = () => true) {
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) if (when(c, r)) doc.terrain.set(c, r, terrain);
    },
    wall(c0: number, r0: number, c1: number, r1: number, style?: string) {
      const w = id('w');
      doc.walls.put(w, { id: w, kind: 'wall', a: at(c0, r0), b: at(c1, r1), ...(style ? { style } : {}) });
    },
    door(c0: number, r0: number, c1: number, r1: number, open = false) {
      const d = id('d');
      doc.walls.put(d, { id: d, kind: 'door', a: at(c0, r0), b: at(c1, r1), ...(open ? { open } : {}) });
    },
    /** Objeto com o centro num ponto qualquer (em células). */
    object(asset: string, col: number, row: number, rot = 0, scale = 1) {
      const o = id('o');
      doc.objects.put(o, { id: o, asset, ...at(col, row), rot, scale });
    },
    token(template: string, name: string, col: number, row: number, light?: LightSpec) {
      const tpl = tokenTemplate(template)!;
      const t = id('t');
      doc.tokens.put(t, {
        id: t, name, ...mid(col, row), size: tpl.size, color: tpl.color, template: tpl.key, sheet: structuredClone(tpl.sheet),
        ...(tpl.kind === 'pc' ? { pc: true, vision: VISION } : {}),
        ...(light ? { light } : {}),
      });
      return t;
    },
    note(col: number, row: number, text: string) {
      const k = id('n');
      doc.notes.put(k, { id: k, ...mid(col, row), text });
    },
    link(col: number, row: number, target: MapDocument) {
      const p = id('p');
      doc.links.put(p, { id: p, ...mid(col, row), target: target.id, label: target.options.name });
    },
    /** Cobre o mapa e revela só o que os personagens de jogador enxergam. */
    fogFromPlayers() {
      const { cols, rows } = doc.options;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) doc.fog.set(c, r, FOG_HIDDEN);
      for (const t of doc.tokens.all()) {
        if (t.pc) for (const c of visibleCells(doc.grid, t, t.vision ?? VISION, doc.walls.all())) doc.fog.set(c.col, c.row, FOG_CLEAR);
      }
    },
  };
}

/** Coluna onde o rio passa em cada linha. */
const riverAt = (row: number) => 30 + Math.round(1.6 * Math.sin(row / 3.4));

function buildInn(inn: MapDocument, cellar: MapDocument) {
  const { cols, rows } = inn.options;
  const b = builder(inn);

  // Bosque, rio com margem de seixos e a estrada, que cruza o rio por uma ponte.
  b.paint(0, 0, cols - 1, rows - 1, T.floresta, (c, r) => Math.hypot(c - 1, (r - 2) * 1.2) < 6.2 || Math.hypot(c - 3, r - 24) < 4.6);
  b.paint(0, 0, cols - 1, rows - 1, T.seixos, (c, r) => Math.abs(c - riverAt(r)) === 2);
  b.paint(0, 0, cols - 1, rows - 1, T.agua, (c, r) => Math.abs(c - riverAt(r)) <= 1);
  b.paint(0, 17, cols - 1, 18, T.trilha);
  b.paint(riverAt(17) - 2, 17, riverAt(17) + 2, 18, T.madeira);
  b.paint(13, 14, 14, 16, T.trilha);

  // Estalagem: salão, cozinha e quarto.
  b.paint(8, 5, 23, 13, T.madeira);
  b.paint(18, 5, 23, 8, T.pedra);
  b.wall(8, 5, 24, 5);
  b.wall(8, 5, 8, 14);
  b.wall(24, 5, 24, 14);
  b.wall(8, 14, 13, 14);
  b.door(13, 14, 15, 14, true);
  b.wall(15, 14, 24, 14);
  b.wall(18, 5, 18, 7);
  b.door(18, 7, 18, 8);
  b.wall(18, 8, 18, 11);
  b.door(18, 11, 18, 12);
  b.wall(18, 12, 18, 14);
  b.wall(18, 9, 24, 9);

  b.object('tapete', 13, 9.5);
  b.object('mesa', 13, 9.5);
  b.object('mesa-redonda', 10, 7.2);
  b.object('banquinho', 9.1, 7.9);
  b.object('banquinho', 10.9, 6.5);
  b.object('mesa-redonda', 10, 12);
  b.object('banquinho', 11, 12.4);
  b.object('comoda', 15.6, 5.5);
  b.object('tocha', 8.5, 9.6);
  b.object('tocha', 17.5, 9.6);
  b.object('barril', 19, 5.7);
  b.object('barril', 20, 5.7);
  b.object('mesa-pequena', 22.6, 5.8);
  b.object('cesto', 23.4, 7);
  b.object('caixote', 23, 8.4);
  b.object('comoda', 20, 9.5);
  b.object('bau', 22.9, 9.8);
  b.object('banco', 22.6, 13.4);
  b.object('vaso', 19, 13.4);

  // Lado de fora.
  for (const [c, r, rot, s] of [
    [2, 2.2, 0, 1.1], [5, 1.6, 60, 1], [1.6, 5.4, 130, 1], [4.6, 4.6, 200, 0.9], [2.4, 8.6, 20, 0.85],
    [2, 22.6, 80, 1.1], [5.4, 23.8, 10, 0.95], [9.6, 22.8, 240, 0.8], [37.4, 3, 40, 1.05], [36.8, 22.6, 150, 1], [26.4, 2, 300, 0.85],
  ]) b.object('arvore', c, r, rot, s);
  b.object('arbusto', 7, 3);
  b.object('arbusto', 7.2, 21.6);
  b.object('arbusto', 25.4, 15.2);
  b.object('samambaia', 6.2, 7);
  b.object('samambaia', 26.6, 11.4);
  b.object('tronco', 6.2, 20.4, 15);
  b.object('rocha-grande', 35.6, 13);
  b.object('rochas', 33.6, 22.4);
  b.object('pedregulho', 26.6, 23.4);
  b.object('mesa-piquenique', 19.6, 15.6);
  b.object('fogueira', 17, 22);
  b.object('banco', 17, 20.6);
  b.object('banco', 15, 22, 90);

  // Um morro do outro lado do rio, para a vista 3D mostrar relevo.
  for (let r = 0; r < rows; r++) for (let c = 32; c < cols; c++) {
    const level = Math.round(7 - Math.hypot(c - 37, (r - 8) * 0.9) * 1.25);
    if (level > 0 && Math.abs(c - riverAt(r)) > 2) inn.elevation.set(c, r, ELEV_ZERO + level);
  }

  const party = [
    { id: b.token('guerreiro', 'Guerreiro', 13, 15, TORCH_LIGHT), value: 14 },
    { id: b.token('mago', 'Mago', 14, 16), value: 17 },
    { id: b.token('ladino', 'Ladino', 12, 17), value: 21 },
    { id: b.token('clerigo', 'Clérigo', 15, 17), value: 8 },
  ];
  const foes = [
    { id: b.token('goblin', 'Goblin 1', 15, 7), value: 16 },
    { id: b.token('goblin', 'Goblin 2', 11, 10), value: 12 },
    { id: b.token('orc', 'Orc', 21, 7), value: 10 },
  ];
  inn.initiative.set({ entries: [...party, ...foes].sort((x, y) => y.value - x.value), turn: 0, round: 1 });

  b.link(22, 11, cellar);
  b.note(16, 12, 'Só o mestre vê esta nota. O alçapão no quarto leva à adega, que é escura (o Guerreiro leva uma tocha): selecione a passagem e use Atravessar.');
  b.fogFromPlayers();
}

function buildCellar(cellar: MapDocument, inn: MapDocument) {
  const b = builder(cellar);

  // Adega de pedra, corredor e uma caverna com água no fundo.
  b.paint(2, 3, 10, 11, T.pedra);
  b.paint(11, 7, 14, 8, T.pedra);
  const inCave = (c: number, r: number) => Math.hypot((c - 19.5) / 5.2, (r - 7.5) / 5.4) <= 1;
  b.paint(14, 1, 25, 14, T.caverna, inCave);
  b.paint(14, 1, 25, 14, T.agua, (c, r) => Math.hypot(c - 21, (r - 10) * 1.3) < 2.2);

  const old = 'pedra-antiga';
  b.wall(2, 3, 11, 3, old);
  b.wall(2, 3, 2, 12, old);
  b.wall(2, 12, 11, 12, old);
  b.wall(11, 3, 11, 7, old);
  b.door(11, 7, 11, 9);
  b.wall(11, 9, 11, 12, old);

  // Contorno de rocha: toda borda entre a caverna (ou o corredor) e o vazio.
  const solid = (c: number, r: number) => cellar.terrain.get(c, r) === 0;
  for (let r = 0; r < cellar.options.rows; r++) for (let c = 11; c < cellar.options.cols; c++) {
    if (solid(c, r)) continue;
    if (solid(c, r - 1)) b.wall(c, r, c + 1, r, 'caverna');
    if (solid(c, r + 1)) b.wall(c, r + 1, c + 1, r + 1, 'caverna');
    if (solid(c - 1, r)) b.wall(c, r, c, r + 1, 'caverna');
    if (solid(c + 1, r)) b.wall(c + 1, r, c + 1, r + 1, 'caverna');
  }

  for (const [c, r] of [[3, 3.7], [4, 3.7], [5, 3.7], [3, 4.7]]) b.object('barril', c, r);
  b.object('caixote-longo', 9.6, 3.6);
  b.object('caixote', 10, 11.4);
  b.object('mesa-pequena', 6.5, 7.5);
  b.object('tocha', 2.5, 7.6);
  b.object('tocha', 10.5, 5.4);
  b.object('rochas', 17.4, 4.4, 40, 0.8);
  b.object('rochas-quebradas', 18, 11.4, 10, 0.8);
  b.object('bau-ferro', 22.6, 5.4);
  cellar.ambient.set('escuro');
  b.token('esqueleto', 'Esqueleto 1', 17, 7);
  b.token('esqueleto', 'Esqueleto 2', 18, 9);
  b.token('aranha-gigante', 'Aranha gigante', 21, 6);
  b.link(4, 10, inn);
  b.fogFromPlayers();
}

/**
 * Campanha de exemplo: uma estalagem à beira da estrada e a adega embaixo
 * dela. Usa só o catálogo e o formato .rpgmap de sempre, então pode ser
 * editada e salva como qualquer outra.
 */
export function exampleCampaign(): Campaign {
  const inn = new MapDocument({ name: 'Estalagem da Estrada', gridKind: 'square', cols: 40, rows: 26, fill: T.grama, cellMeters: 1.5 });
  const cellar = new MapDocument({ name: 'Adega', gridKind: 'square', cols: 27, rows: 16, fill: 0, cellMeters: 1.5 });
  inn.id = 'exemplo-estalagem';
  cellar.id = 'exemplo-adega';
  inn.sound.set({ id: 'taverna', volume: 40 });
  cellar.sound.set({ id: 'caverna', volume: 50 });
  buildInn(inn, cellar);
  buildCellar(cellar, inn);
  return { maps: [inn, cellar], active: inn.id, players: inn.id };
}
