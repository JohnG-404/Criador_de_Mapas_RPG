import { ItemsCommand, newId } from '../core/doc/ItemLayer';
import { FOG_CLEAR, FOG_HIDDEN, isBlankMap, MapDocument, type NewMapOptions } from '../core/doc/MapDocument';
import { clampGlowRadius, defaultGlow, MAGIC_CIRCLE, objectGlow, WeatherCommand, type GlowSpec, type Weather } from '../core/doc/effects';
import { SoundCommand, type MapSound } from '../core/doc/sound';
import { CUSTOM_ASSET_PREFIX, DEFAULT_VISION, hitLink, hitNote, hitObject, hitToken, OBJECT_ASSETS, TOKEN_COLORS, type MapLink, type MapObject, type Note, type Token } from '../core/doc/objects';
import { cleanLabelText, clampLabelSize, DEFAULT_LABEL_SIZE, hitLabel, normalizeRotation, stepLabelSize, type MapLabel } from '../core/doc/labels';
import { parseMap, serializeDoc, type Campaign } from '../core/doc/serialize';
import { checkWalk, type WalkResult } from '../core/doc/movement';
import { AmbientCommand, cellsSeenByPlayers, clampRadius, objectLight, TORCH_LIGHT, type Ambient, type LightSpec } from '../core/doc/lighting';
import type { ItemLayer } from '../core/doc/ItemLayer';
import { clampOpacity, cleanSheetName, freeSheetName, isBaseSheet, MAX_FREE_SHEETS, moveSheet, newSheetId, SheetsCommand, sheetOf, type Sheet, type SheetKind } from '../core/doc/layers';
import { EMPTY, TERRAINS, WATER_ID } from '../core/doc/terrain';
import { clampPathWidth, hitPath, isRiver, MIN_PATH_CELLS, PATH_WIDTH_STEP, pathFromStroke, pathInRect, ROAD_TERRAINS, topPathAt, type MapPath, type PathMode, type StrokePoint } from '../core/doc/paths';
import {
  DEFAULT_WALL_STYLE, hitSegment, nearestEdge, rectangleSegments, samePoint, snapToVertex, styleField, subtractCollinear, type WallSegment,
} from '../core/doc/walls';
import { sameCell, type Cell, type Point, type Rect } from '../core/grid/GridSystem';
import type { Command } from '../core/history/History';
import { CompositeCommand, History } from '../core/history/History';
import { generate, type GeneratorKind } from '../core/procgen';
import { PaintCommand } from '../core/history/PaintCommand';
import { floodFill } from '../core/tools/floodFill';
import { strokeCells } from '../core/tools/strokeCells';
import { cellsRect, constrainCell, nearestCell, roundRoomSegments, shapeCells, squarePoint, type PaintShape, type WallShape } from '../core/tools/shapes';
import { DEFAULT_SCATTER, scatterIn, type ScatterSettings } from '../core/tools/scatter';
import { createRng, type Rng } from '../core/procgen/rng';
import { makeClip, type Clip, type ClipCell } from './clipboard';
import { boundsOf, isFlip, transformInPlace, transformRect, turnStep, type Transform, type TransformOp } from '../core/tools/transform';
import { transformClip, transformItem, transformWall, turnObject } from './transformItems';
import { snapAreaOrigin, type AreaShape } from '../core/tools/effectArea';
import { cleanSheet, tokenTemplate, type TokenSheet } from '../core/doc/tokenTemplates';
import type { CustomToken } from '../core/tokens/library';
import { InitiativeCommand, prevTurn, pruneEntries, removeEntry, upsertEntries, EMPTY_INITIATIVE, type Initiative } from '../core/doc/initiative';
import { rollExpression } from '../core/dice/dice';
import { initiativeExpr, initiativeTiebreak } from '../core/sheets/systems';
import { syncHpConds } from '../core/sheets/effects';
import { advanceTurn, type TurnEvent, type TurnOptions } from '../core/sheets/turns';
import type { TerrainLayer } from '../core/doc/TerrainLayer';
import { brushAmount, clampLevel, distanceToStroke, ELEV_ZERO, smoothedLevel, type ElevMode } from '../core/doc/elevation';

export type ToolId = 'pan' | 'select' | 'brush' | 'eraser' | 'bucket' | 'elevation' | 'path' | 'wall' | 'door' | 'object' | 'token' | 'fog' | 'ruler' | 'note' | 'label' | 'link' | 'light' | 'effects';
export type LayerId = 'terrain' | 'paths' | 'elevation' | 'walls' | 'objects' | 'tokens' | 'fog' | 'light' | 'effects' | 'notes' | 'labels' | 'links';
export type FogMode = 'reveal' | 'hide';

export const TOOLS: { id: ToolId; name: string; key: string; layer: LayerId | null }[] = [
  { id: 'pan', name: 'Mover mapa', key: 'h', layer: null },
  { id: 'select', name: 'Selecionar', key: 'v', layer: null },
  { id: 'brush', name: 'Pincel', key: 'b', layer: 'terrain' },
  { id: 'eraser', name: 'Borracha', key: 'e', layer: 'terrain' },
  { id: 'bucket', name: 'Balde', key: 'g', layer: 'terrain' },
  { id: 'elevation', name: 'Relevo', key: 'l', layer: 'elevation' },
  { id: 'path', name: 'Estrada e rio', key: 'c', layer: 'paths' },
  { id: 'wall', name: 'Parede', key: 'w', layer: 'walls' },
  { id: 'door', name: 'Porta', key: 'd', layer: 'walls' },
  { id: 'object', name: 'Objeto', key: 'o', layer: 'objects' },
  { id: 'token', name: 'Token', key: 't', layer: 'tokens' },
  { id: 'fog', name: 'Névoa', key: 'n', layer: 'fog' },
  { id: 'light', name: 'Luz', key: 'i', layer: 'light' },
  { id: 'effects', name: 'Efeitos', key: 'f', layer: 'effects' },
  { id: 'ruler', name: 'Régua', key: 'm', layer: null },
  { id: 'note', name: 'Nota', key: 'a', layer: 'notes' },
  { id: 'link', name: 'Passagem', key: 'p', layer: 'links' },
  { id: 'label', name: 'Rótulo', key: 'x', layer: 'labels' },
];

export const LAYERS: { id: LayerId; name: string }[] = [
  { id: 'notes', name: 'Notas do mestre' },
  { id: 'links', name: 'Passagens' },
  { id: 'fog', name: 'Névoa de guerra' },
  { id: 'light', name: 'Luz e escuridão' },
  { id: 'effects', name: 'Efeitos animados' },
  { id: 'tokens', name: 'Tokens' },
  { id: 'labels', name: 'Rótulos' },
  { id: 'objects', name: 'Objetos' },
  { id: 'walls', name: 'Paredes e portas' },
  { id: 'elevation', name: 'Relevo' },
  { id: 'paths', name: 'Estradas e rios' },
  { id: 'terrain', name: 'Terreno' },
];

export interface LayerState { visible: boolean; locked: boolean }
/** As camadas fixas e, pelo id, as criadas pelo mestre que ele já ocultou ou travou. */
export type LayerStates = Record<LayerId, LayerState> & { [sheet: string]: LayerState | undefined };
const FREE_LAYER: LayerState = { visible: true, locked: false };

export type SelectableLayer = 'objects' | 'tokens' | 'notes' | 'labels' | 'links' | 'paths';
const ITEM_LAYERS: SelectableLayer[] = ['paths', 'objects', 'tokens', 'notes', 'labels', 'links'];
export type AreaItem = MapObject | Token | Note | MapLabel | MapLink | MapPath;
/** Começo do id dos itens novos de cada camada. */
const ID_PREFIX: Record<SelectableLayer, string> = { paths: 'c', objects: 'o', tokens: 't', notes: 'n', labels: 'r', links: 'p' };
export type Selection = { layer: SelectableLayer; id: string } | null;

/** O que a seleção em área pode pegar: terreno e relevo (células), paredes e cada camada de itens. */
export type AreaKind = 'terrain' | 'elevation' | 'walls' | SelectableLayer;
export const AREA_KINDS: AreaKind[] = ['terrain', 'elevation', 'paths', 'walls', 'objects', 'tokens', 'labels', 'notes', 'links'];

/** Resultado de arrastar uma caixa com Selecionar: células e itens dentro dela. */
export interface AreaSelection {
  /** Retângulo arrastado, em coordenadas do mundo. */
  rect: Rect;
  cells: Cell[];
  /** Células com relevo (nível diferente de zero). */
  elevation: Cell[];
  /** Paredes e portas inteiras dentro da caixa. */
  walls: string[];
  objects: string[];
  tokens: string[];
  notes: string[];
  labels: string[];
  links: string[];
  /** Estradas e rios inteiros dentro da caixa. */
  paths: string[];
  /** Itens que já estavam onde a área foi solta e ficaram por baixo (não foram movidos). */
  covered?: { layer: SelectableLayer; id: string }[];
  /** Grid hexagonal: célula em volta da qual a área já girou, para uma volta inteira terminar onde começou. */
  pivot?: Point;
}

/** O que a visualização desenha por cima do mapa durante um gesto. */
export interface Overlay {
  wallPreview: { segments: [Point, Point][]; snap: Point } | null;
  doorPreview: { a: Point; b: Point } | null;
  eraseTarget: WallSegment | null;
  /** Grossura do traço de estrada ou rio sob o mouse. */
  pathPreview: { center: Point; radius: number } | null;
  /** Estrada ou rio que Alt + clique apagaria. */
  erasePath: MapPath | null;
  ruler: Ruler | null;
  /** Caixa sendo arrastada com Selecionar e o que ela pegaria se soltar agora. */
  marquee: AreaSelection | null;
  /** Forma sendo arrastada com o Pincel ou a Borracha. */
  shape: { cells: Cell[]; rect: Rect; kind: PaintShape; erase: boolean } | null;
  /** Medida da forma ou sala sendo arrastada. */
  size: { text: string; at: Point } | null;
  /** Fantasma do que vai ser colado e quanto ele está deslocado do original. */
  ghost: { clip: Clip; delta: Point } | null;
}

/** Medida da régua: de centro de célula a centro de célula. */
export interface Ruler {
  a: Point;
  b: Point;
  cells: number;
  meters: number;
  /** Área de efeito de `a` até `b` (ver effectArea.ts). Ausente = só a distância. */
  shape?: AreaShape;
}

export const MIN_BRUSH = 1;
export const MAX_BRUSH = 9;

/** Teclas apertadas durante o gesto e, na caneta, a força (0 a 1). */
export interface PointerMods { shift?: boolean; alt?: boolean; pressure?: number }

/** Traço de um movimento pedido ou em andamento (sala online). */
export interface MoveGuide {
  map: string;
  token: string;
  from: Point;
  to: Point;
  /** O movimento não é possível. */
  bad?: boolean;
}

/** Ponto ou régua de um jogador da sala online. Some sozinho em `until`. */
export interface MapMark {
  author: string;
  /** Dá também a cor. */
  name: string;
  /** Feita nesta tela: não precisa da etiqueta com o nome. */
  mine: boolean;
  kind: 'ping' | 'ruler';
  /** Régua que desenha uma área de efeito. */
  shape?: AreaShape;
  map: string;
  a: Point;
  b: Point;
  at: number;
  until: number;
}

export interface EditorState {
  tool: ToolId;
  terrain: number;
  /** Tamanho do pincel em células (1 = uma célula). */
  brushSize: number;
  /** Forma do Pincel e da Borracha. */
  paintShape: PaintShape;
  /** Retângulo e círculo: cheios ou só a borda. */
  shapeFill: boolean;
  /** O que a ferramenta Parede desenha. */
  wallShape: WallShape;
  showGrid: boolean;
  objectAsset: string;
  /** Pincel de objetos da ferramenta Objeto. */
  scatter: ScatterSettings;
  /** O que a ferramenta Estrada e rio desenha. */
  pathMode: PathMode;
  /** Piso das próximas estradas. */
  roadTerrain: number;
  /** Largura no começo e no fim dos próximos traços, em células. */
  pathWidths: Record<PathMode, [number, number]>;
  /** Tema das próximas paredes desenhadas. */
  wallStyle: string;
  tokenColor: string;
  /** Modelo usado pela ferramenta Token (null = token simples com letra). */
  tokenTemplate: string | null;
  /** Token de "Meus tokens" que a ferramenta Token vai pôr (vale mais que o modelo). */
  customToken: CustomToken | null;
  /** Tamanho dos próximos rótulos, em células. */
  labelSize: number;
  fogMode: FogMode;
  /** O que a régua desenha: uma área de efeito, ou null para medir distância. */
  rulerShape: AreaShape | null;
  /** As áreas de efeito do mestre aparecem para os jogadores. */
  shareAreas: boolean;
  /** Pincel de relevo: subir, baixar, aplainar ou suavizar. */
  elevMode: ElevMode;
  /** Níveis por pincelada no centro do pincel (1 nível = 1/4 de célula). */
  elevStrength: number;
  /** Revela a névoa pela visão dos personagens de jogador a cada movimento. */
  autoReveal: boolean;
  selection: Selection;
  /** Seleção em área (caixa). Convive com `selection` = null. */
  area: AreaSelection | null;
  /** Tipos que a seleção em área considera (desligar um tira o destaque e as ações dele). */
  areaFilter: Record<AreaKind, boolean>;
  /** O que Ctrl+C guardou. Continua valendo ao trocar de mapa. */
  clipboard: Clip | null;
  /** O que está sendo colado (o fantasma segue o mouse até soltar). */
  placing: Clip | null;
  layers: LayerStates;
  /** Camada de objetos e de terreno em que as ferramentas trabalham. */
  activeSheets: Record<SheetKind, string>;
  canUndo: boolean;
  canRedo: boolean;
  /** Muda a cada mapa novo, para a visualização recriar tudo. */
  docVersion: number;
  /** Muda quando a lista de mapas da campanha (ou o mapa dos jogadores) muda. */
  campaignVersion: number;
}

/** Tamanho (em células) da área enquadrada ao chegar por uma passagem. */
const ARRIVAL_VIEW_CELLS = 24;

/** Geradores que sabem trabalhar dentro de uma parte do mapa. */
export type AreaGenerator = Extract<GeneratorKind, 'dungeon' | 'cave'>;
const MIN_GEN_CELLS = 8;

/** Caixa de células em volta de uma lista. */
function cellBox(cells: Cell[]) {
  let col = Infinity, row = Infinity, maxCol = 0, maxRow = 0;
  for (const c of cells) {
    col = Math.min(col, c.col); maxCol = Math.max(maxCol, c.col);
    row = Math.min(row, c.row); maxRow = Math.max(maxRow, c.row);
  }
  return { col, row, cols: maxCol - col + 1, rows: maxRow - row + 1 };
}

/**
 * A caixa em que a masmorra cabe inteira, ou null se a seleção não é um
 * retângulo. No hexágono, um retângulo no mapa pega meia célula a mais ou a
 * menos nas pontas de linhas alternadas: vale o miolo comum a todas as linhas.
 */
function dungeonBox(cells: Cell[], hex: boolean) {
  const box = cellBox(cells);
  if (!hex) return cells.length === box.cols * box.rows ? box : null;
  const rows = Array.from({ length: box.rows }, () => ({ min: Infinity, max: -Infinity, count: 0 }));
  for (const c of cells) {
    const r = rows[c.row - box.row];
    r.min = Math.min(r.min, c.col); r.max = Math.max(r.max, c.col); r.count++;
  }
  if (rows.some((r) => r.count !== r.max - r.min + 1)) return null;
  const col = Math.max(...rows.map((r) => r.min)), last = Math.min(...rows.map((r) => r.max));
  if (col - box.col > 1 || box.col + box.cols - 1 - last > 1) return null;
  return { col, row: box.row, cols: last - col + 1, rows: box.rows };
}

export const DEFAULT_MAP: NewMapOptions = {
  name: 'Mapa sem título',
  gridKind: 'square',
  cols: 60,
  rows: 40,
  fill: 1,
  cellMeters: 1.5,
};

/** Limite do balde, para um clique não travar a tela em mapas enormes. */
const BUCKET_LIMIT = 250_000;

/**
 * Controlador do editor: guarda o documento, o histórico e as escolhas do
 * usuário, e traduz gestos (em coordenadas do mundo) em comandos.
 * Não sabe nada de PixiJS nem de React.
 */
export class Editor {
  doc: MapDocument;
  readonly history = new History();
  /** Último "Próxima vez" (ver prevTurn). */
  private turnCommand: Command | null = null;
  private state: EditorState;
  private listeners = new Set<() => void>();
  private replaceListeners = new Set<(old: Campaign) => void>();
  private stroke: { cmd: PaintCommand; last: Point; value: number; elev?: { mode: ElevMode; amounts: Map<number, number>; target: number } } | null = null;
  /** Espalhando (ou, com Alt, tirando) objetos: células por onde o pincel já passou neste traço. */
  private scatterDrag: { cmd: ItemsCommand<MapObject>; changes: Map<string, MapObject | null>; seen: Set<number>; last: Point; erase: boolean } | null = null;
  /** Sorteio do pincel de objetos (os testes trocam por um com semente fixa). */
  scatterRng: Rng = createRng(Math.floor(Math.random() * 2 ** 32));
  private wallDrag: { start: Point; end: Point; shape: WallShape } | null = null;
  /** Forma em andamento (Pincel ou Borracha), de célula a célula. */
  private shapeDrag: { shape: Exclude<PaintShape, 'free'>; a: Cell; b: Cell; value: number } | null = null;
  /** Colagem em andamento: quanto o fantasma andou, se o botão está apertado e o que voltar se cancelar. */
  private paste: { delta: Point; pressed: boolean; back: Pick<EditorState, 'tool' | 'selection' | 'area'> } | null = null;
  /** Centro do que está na tela, dado pela visualização (onde colar sem o mouse no mapa). */
  viewCenter: (() => Point) | null = null;
  /** Traço de estrada ou rio em andamento: o gesto cru e o caminho provisório no documento. */
  private pathDrag: { id: string; raw: StrokePoint[]; terrain: number; w0: number; w1: number } | null = null;
  private boxDrag: { a: Point; b: Point; add: boolean } | null = null;
  private groupDrag: {
    start: Point; anchor: { layer: SelectableLayer; id: string } | null; before: { layer: SelectableLayer; item: AreaItem }[];
    walls: WallSegment[]; ref: Cell;
    rect: Rect; cells: Cell[]; elevation: Cell[]; moveTerrain: boolean; moveElevation: boolean; delta: Point; moved: boolean;
  } | null = null;
  private moveDrag: { layer: SelectableLayer; id: string; dx: number; dy: number; before: AreaItem; moved: boolean } | null = null;
  /** Todos os mapas da campanha (o atual incluso), na ordem da lista. */
  private mapList: MapDocument[];
  /** Mapa que a janela e a sala dos jogadores mostram. */
  private playerMapId: string;
  /** Área a enquadrar quando a visualização carregar o próximo mapa (chegada por passagem). */
  private focus: { x: number; y: number; width: number; height: number } | null = null;
  private rulerDrag: { a: Point; b: Point } | null = null;
  private ruler: Ruler | null = null;
  private hoverPoint: Point | null = null;
  private hoverAlt = false;
  overlay: Overlay = { wallPreview: null, doorPreview: null, eraseTarget: null, pathPreview: null, erasePath: null, ruler: null, marquee: null, shape: null, size: null, ghost: null };
  private overlayListeners = new Set<() => void>();
  private warnListeners = new Set<(text: string) => void>();
  /** Movimentos de jogadores a desenhar por cima do mapa. */
  guides: MoveGuide[] = [];
  /** Pontos e réguas dos jogadores, desenhados por cima do mapa. */
  marks: readonly MapMark[] = [];
  /** Tela do jogador: o token que ele pode mover. */
  ownToken: string | null = null;

  constructor(options: NewMapOptions = DEFAULT_MAP) {
    this.doc = new MapDocument(options);
    this.mapList = [this.doc];
    this.playerMapId = this.doc.id;
    this.state = {
      tool: 'brush',
      terrain: TERRAINS[1].id,
      brushSize: 2,
      paintShape: 'free',
      shapeFill: true,
      wallShape: 'line',
      showGrid: true,
      objectAsset: OBJECT_ASSETS[0].key,
      scatter: DEFAULT_SCATTER,
      pathMode: 'road',
      roadTerrain: ROAD_TERRAINS[0],
      pathWidths: { road: [1.5, 1.5], river: [1, 3] },
      wallStyle: DEFAULT_WALL_STYLE,
      tokenColor: TOKEN_COLORS[0],
      tokenTemplate: null,
      customToken: null,
      labelSize: DEFAULT_LABEL_SIZE,
      fogMode: 'hide',
      rulerShape: null,
      shareAreas: true,
      elevMode: 'raise',
      elevStrength: 4,
      autoReveal: true,
      selection: null,
      area: null,
      areaFilter: { terrain: true, elevation: true, paths: true, walls: true, objects: true, tokens: true, notes: true, labels: true, links: true },
      clipboard: null,
      placing: null,
      layers: {
        terrain: { visible: true, locked: false },
        paths: { visible: true, locked: false },
        elevation: { visible: true, locked: false },
        walls: { visible: true, locked: false },
        objects: { visible: true, locked: false },
        tokens: { visible: true, locked: false },
        fog: { visible: true, locked: false },
        light: { visible: true, locked: false },
        effects: { visible: true, locked: false },
        notes: { visible: true, locked: false },
        labels: { visible: true, locked: false },
        links: { visible: true, locked: false },
      },
      activeSheets: { objects: 'objects', terrain: 'terrain' },
      canUndo: false,
      canRedo: false,
      docVersion: 0,
      campaignVersion: 0,
    };
    this.history.onChange(() => {
      // Desfazer pode apagar o item selecionado.
      const sel = this.state.selection;
      const gone = sel && !this.doc[sel.layer].get(sel.id);
      this.checkActiveSheets();
      this.set({ canUndo: this.history.canUndo, canRedo: this.history.canRedo, ...(gone ? { selection: null } : {}), ...(this.state.area ? { area: this.pruneArea(this.state.area) } : {}) });
    });
  }

  /** Avisos curtos para mostrar a quem edita (algo pedido que não deu para fazer). */
  onWarn(fn: (text: string) => void) {
    this.warnListeners.add(fn);
    return () => { this.warnListeners.delete(fn); };
  }
  private warn(text: string) { this.warnListeners.forEach((fn) => fn(text)); }

  // ---- estado observável (usado pelo React via useSyncExternalStore)
  getState = () => this.state;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private set(patch: Partial<EditorState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((fn) => fn());
  }

  setTool(tool: ToolId) {
    this.cancelPaste();
    this.endGestures();
    this.ruler = null;
    this.set({ tool, selection: tool === 'select' ? this.state.selection : null, area: tool === 'select' ? this.state.area : null });
    this.refreshOverlay();
  }
  setObjectAsset(objectAsset: string) { this.set({ objectAsset, tool: 'object' }); }
  setScatter(patch: Partial<ScatterSettings>) {
    this.endGestures();
    this.set({ scatter: { ...this.state.scatter, ...patch } });
    this.refreshOverlay();
  }
  /** Põe ou tira um objeto da mistura que o pincel espalha. */
  toggleScatterAsset(key: string) {
    const { assets } = this.state.scatter;
    this.setScatter({ assets: assets.includes(key) ? assets.filter((k) => k !== key) : [...assets, key] });
  }
  /** Objetos da mistura que existem neste mapa (uma imagem própria pode ser de outro). */
  get scatterAssets() { return this.state.scatter.assets.filter((k) => OBJECT_ASSETS.some((a) => a.key === k) || this.doc.assets.get(k)); }

  /** Adiciona uma imagem do usuário à paleta de objetos deste mapa e a escolhe. */
  importAsset(asset: { name: string; data: string; w: number; h: number }) {
    const key = newId(CUSTOM_ASSET_PREFIX);
    this.doc.assets.put(key, { id: key, key, ...asset });
    this.doc.assets.emit();
    if (this.state.tool === 'object' && this.state.scatter.on) this.toggleScatterAsset(key);
    else this.setObjectAsset(key);
    return key;
  }
  setPaintShape(paintShape: PaintShape) { this.endGestures(); this.set({ paintShape }); }
  setShapeFill(shapeFill: boolean) { this.set({ shapeFill }); }
  setWallShape(wallShape: WallShape) { this.endGestures(); this.set({ wallShape }); }
  setWallStyle(wallStyle: string) { this.set({ wallStyle, tool: 'wall' }); }
  setTokenColor(tokenColor: string) {
    this.set({ tokenColor });
    // Só recolore na ferramenta Selecionar; com a ferramenta Token a cor vale para o próximo.
    const sel = this.state.tool === 'select' ? this.state.selection : null;
    if (sel?.layer === 'tokens') {
      const t = this.doc.tokens.get(sel.id);
      if (t) this.commit(this.doc.tokens, 'Cor do token', [[t.id, { ...t, color: tokenColor }]]);
    }
  }
  /** Oculta, mostra, trava ou destrava uma camada fixa ou criada pelo mestre. */
  setLayer(id: string, patch: Partial<LayerState>) {
    const next = { ...this.layerState(id), ...patch };
    const layers = { ...this.state.layers, [id]: next } as LayerStates;
    const sel = this.state.selection;
    const obj = this.selectedObject();
    const dropSel = sel && (obj ? this.sheetIdOf(obj) : sel.layer) === id && (!next.visible || next.locked);
    this.set({ layers, ...(dropSel ? { selection: null } : {}) });
    // O que ficou oculto ou travado sai da seleção em área, para não ser alterado sem querer.
    const area = this.state.area;
    if (!area || this.layerUsable(id)) return;
    if (id === this.state.activeSheets.terrain) this.set({ area: nonEmptyArea({ ...area, cells: [] }) });
    else if (this.doc.sheets.get(id)?.kind === 'objects') {
      const usable = (o: string) => { const it = this.doc.objects.get(o); return !!it && this.objectUsable(it); };
      this.set({ area: nonEmptyArea({ ...area, objects: area.objects.filter(usable), covered: area.covered?.filter((c) => c.layer !== 'objects' || usable(c.id)) }) });
    } else if (id !== 'terrain' && id in area) this.set({ area: nonEmptyArea({ ...area, [id]: [], covered: area.covered?.filter((c) => c.layer !== id) }) });
  }
  /** A camada da ferramenta atual está visível e destravada? */
  get toolLayerEditable() {
    const layer = TOOLS.find((t) => t.id === this.state.tool)?.layer;
    if (!layer) return true;
    return this.layerUsable(layer === 'objects' || layer === 'terrain' ? this.state.activeSheets[layer] : layer);
  }

  // ---- camadas de objetos e de terreno
  /** Camada fixa ou criada pelo mestre: visível e destravada até ele mudar. */
  layerState(id: string): LayerState { return this.state.layers[id] ?? FREE_LAYER; }
  /** Nome de qualquer camada, para avisos. */
  layerName(id: string) { return this.doc.sheets.get(id)?.name ?? LAYERS.find((l) => l.id === id)?.name ?? 'Camada'; }
  sheetIdOf(o: MapObject) { return sheetOf(this.doc.sheets, o); }
  objectVisible(o: MapObject) { return this.layerState(this.sheetIdOf(o)).visible; }
  private objectUsable(o: MapObject) { return this.layerUsable(this.sheetIdOf(o)); }
  /** Terreno da camada ativa: onde pincel, borracha, balde e seleção em área mexem. */
  private get terrain() { return this.doc.sheets.terrain(this.state.activeSheets.terrain); }
  private get terrainUsable() { return this.layerUsable(this.state.activeSheets.terrain); }

  /** Objetos das camadas visíveis e destravadas, do que está por cima para o que está por baixo. */
  private usableObjects() { return this.topFirst((o) => this.objectUsable(o)); }
  private topFirst(keep: (o: MapObject) => boolean): MapObject[] {
    const order = new Map(this.doc.sheets.all().map((s, i) => [s.id, i]));
    return this.doc.objects.all().filter(keep).reverse()
      .sort((a, b) => order.get(this.sheetIdOf(b))! - order.get(this.sheetIdOf(a))!);
  }

  /** Campo `sheet` de um objeto novo (nenhum na camada básica). */
  private sheetField(id = this.state.activeSheets.objects) { return isBaseSheet(id) ? {} : { sheet: id }; }

  /** Escolhe a camada em que as ferramentas daquele tipo trabalham. */
  setActiveSheet(id: string) {
    const s = this.doc.sheets.get(id);
    if (!s || this.state.activeSheets[s.kind] === id) return;
    this.endGestures();
    this.set({ activeSheets: { ...this.state.activeSheets, [s.kind]: id } });
    // As células da seleção em área são as da camada ativa.
    const { area } = this.state;
    if (area && s.kind === 'terrain' && !this.terrainUsable) this.set({ area: nonEmptyArea({ ...area, cells: [] }) });
    this.refreshOverlay();
  }

  /** Desfazer ou trocar de mapa pode tirar a camada ativa. */
  private checkActiveSheets() {
    const { objects, terrain } = this.state.activeSheets;
    const next = { objects: this.doc.sheets.get(objects) ? objects : 'objects', terrain: this.doc.sheets.get(terrain) ? terrain : 'terrain' };
    if (next.objects !== objects || next.terrain !== terrain) this.set({ activeSheets: next });
  }

  get canAddSheet() { return this.doc.sheets.all().filter((s) => !isBaseSheet(s.id)).length < MAX_FREE_SHEETS; }

  /** Cria uma camada logo acima da ativa daquele tipo e passa a trabalhar nela. */
  addSheet(kind: SheetKind): string | null {
    if (!this.canAddSheet) return null;
    this.endGestures();
    const list = this.doc.sheets.all();
    const sheet: Sheet = { id: newSheetId(), kind, name: freeSheetName(list), opacity: 1 };
    const at = list.findIndex((s) => s.id === this.state.activeSheets[kind]) + 1;
    this.changeSheets('Nova camada', [...list.slice(0, at), sheet, ...list.slice(at)]);
    this.setActiveSheet(sheet.id);
    return sheet.id;
  }

  renameSheet(id: string, raw: string) {
    const name = cleanSheetName(raw);
    if (name && !isBaseSheet(id)) this.patchSheet('Renomear camada', id, { name });
  }

  /** Sobe (+1) ou desce (-1) a camada entre as do mesmo tipo. */
  moveSheet(id: string, delta: 1 | -1) { this.changeSheets('Ordem das camadas', moveSheet(this.doc.sheets.all(), id, delta)); }

  /** Muda a opacidade já no mapa. Durante o arrasto da barra não entra no histórico: ver commitSheets. */
  previewOpacity(id: string, opacity: number) {
    this.doc.sheets.set(this.doc.sheets.all().map((s) => (s.id === id ? { ...s, opacity: clampOpacity(opacity) } : s)));
  }

  /** Registra no desfazer uma opacidade que já mudou desde `before`. */
  commitSheets(before: readonly Sheet[]) {
    this.history.push(new SheetsCommand('Opacidade da camada', this.doc.sheets, before, this.doc.sheets.all()));
  }

  /** Quantos objetos a camada tem, ou se há algo pintado nela. */
  sheetContent(id: string): number {
    return this.doc.sheets.get(id)?.kind === 'terrain'
      ? Number(this.doc.sheets.terrain(id).toArray().some((v) => v !== EMPTY))
      : this.doc.objects.all().filter((o) => this.sheetIdOf(o) === id).length;
  }

  /** Apaga uma camada criada pelo mestre com tudo o que está nela, num passo do histórico. */
  removeSheet(id: string) {
    const sheet = this.doc.sheets.get(id);
    if (!sheet || isBaseSheet(id) || this.layerState(id).locked) return;
    this.endGestures();
    const changes = sheet.kind === 'objects' ? this.doc.objects.all().filter((o) => this.sheetIdOf(o) === id).map((o): [string, null] => [o.id, null]) : [];
    const list = this.doc.sheets.all();
    const cmd = new SheetsCommand('Apagar camada', this.doc.sheets, list, list.filter((s) => s.id !== id));
    cmd.apply();
    this.commitGroup('Apagar camada', [{ layer: this.layerOf('objects'), changes }], [cmd]);
  }

  /** Leva o objeto selecionado, ou os da seleção em área, para outra camada. */
  moveSelectionToSheet(id: string) {
    if (this.doc.sheets.get(id)?.kind !== 'objects' || !this.layerUsable(id)) return;
    this.endGestures();
    const { area } = this.state;
    const one = this.selectedObject();
    const items = area ? this.activeIds(area, 'objects').map((o) => this.doc.objects.get(o)).filter((o) => !!o) : one ? [one] : [];
    this.commit(this.doc.objects, 'Mudar de camada', items.filter((o) => this.sheetIdOf(o) !== id).map((o) => {
      const { sheet: _old, ...rest } = o;
      return [o.id, { ...rest, ...this.sheetField(id) }];
    }));
  }

  private patchSheet(label: string, id: string, patch: Partial<Sheet>) {
    this.changeSheets(label, this.doc.sheets.all().map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }

  private changeSheets(label: string, next: readonly Sheet[]) {
    const cmd = new SheetsCommand(label, this.doc.sheets, this.doc.sheets.all(), next);
    if (!cmd.isEmpty()) this.history.execute(cmd);
  }

  onOverlay(fn: () => void) {
    this.overlayListeners.add(fn);
    return () => { this.overlayListeners.delete(fn); };
  }
  setGuides(guides: MoveGuide[], ownToken: string | null = null) {
    if (!guides.length && !this.guides.length && ownToken === this.ownToken) return;
    this.guides = guides;
    this.ownToken = ownToken;
    this.overlayListeners.forEach((fn) => fn());
  }
  setMarks(marks: readonly MapMark[]) {
    this.marks = marks;
    this.overlayListeners.forEach((fn) => fn());
  }
  setTerrain(terrain: number) {
    this.set({ terrain, tool: this.state.tool === 'brush' || this.state.tool === 'bucket' ? this.state.tool : 'brush' });
  }
  setBrushSize(size: number) {
    this.set({ brushSize: Math.min(MAX_BRUSH, Math.max(MIN_BRUSH, Math.round(size))) });
  }
  setShowGrid(showGrid: boolean) { this.set({ showGrid }); }
  setRulerShape(rulerShape: AreaShape | null) {
    this.endGestures();
    this.clearRuler();
    this.set({ rulerShape, tool: 'ruler' });
  }
  setShareAreas(shareAreas: boolean) { this.set({ shareAreas }); }
  setFogMode(fogMode: FogMode) { this.set({ fogMode, tool: 'fog' }); }
  setElevMode(elevMode: ElevMode) { this.set({ elevMode, tool: 'elevation' }); }
  setElevStrength(n: number) { this.set({ elevStrength: Math.max(1, Math.min(12, Math.round(n))) }); }
  /** Volta o mapa inteiro para o nível 0. */
  flattenAll() {
    const e = this.doc.elevation;
    const cmd = new PaintCommand(e, 'Aplainar tudo');
    for (let row = 0; row < e.rows; row++) for (let col = 0; col < e.cols; col++) cmd.paint(col, row, ELEV_ZERO);
    e.flush();
    if (!cmd.isEmpty()) this.history.push(cmd);
  }
  setAutoReveal(autoReveal: boolean) {
    this.set({ autoReveal });
    if (autoReveal) this.revealVisionNow();
  }

  /** Revela agora o que os personagens de jogador enxergam (um passo do histórico). */
  revealVisionNow() {
    const cmd = this.visionFogCommand();
    if (cmd) this.history.push(cmd);
  }

  /** Comando que revela a névoa nas células vistas pelos personagens de jogador (null se nada muda). */
  private visionFogCommand(doc = this.doc): PaintCommand | null {
    const cmd = new PaintCommand(doc.fog, 'Visão');
    for (const i of cellsSeenByPlayers(doc)) cmd.paint(i % doc.grid.cols, Math.floor(i / doc.grid.cols), FOG_CLEAR);
    if (cmd.isEmpty()) return null;
    doc.fog.flush();
    return cmd;
  }

  /** Cobre (ou revela) o mapa inteiro de uma vez, como um passo do histórico. */
  fogAll(hidden: boolean) {
    this.endGestures();
    const { fog } = this.doc;
    const value = hidden ? FOG_HIDDEN : FOG_CLEAR;
    const cmd = new PaintCommand(fog, hidden ? 'Cobrir tudo' : 'Revelar tudo');
    for (let row = 0; row < fog.rows; row++) for (let col = 0; col < fog.cols; col++) cmd.paint(col, row, value);
    fog.flush();
    this.history.push(cmd);
  }
  undo() { this.endGestures(); this.history.undo(); }
  redo() { this.endGestures(); this.history.redo(); }

  newMap(options: NewMapOptions) {
    this.loadDocument(new MapDocument(options));
  }

  /**
   * Substitui o conteúdo do mapa pelo resultado de um gerador (terreno,
   * paredes e objetos; tokens ficam). Um passo só no histórico.
   */
  generate(kind: GeneratorKind, seed: number) {
    this.endGestures();
    const { doc } = this;
    const grid = doc.grid;
    const result = generate(kind, {
      cols: grid.cols,
      rows: grid.rows,
      cellSize: grid.cellSize,
      seed,
      hex: grid.kind === 'hex',
      center: (col, row) => grid.cellToWorld({ col, row }),
    });
    const terrain = new PaintCommand(doc.terrain, 'Terreno gerado');
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) terrain.paint(col, row, result.terrain[row * grid.cols + col]);
    }
    // As camadas criadas pelo mestre continuam, mas vazias: cobririam o mapa gerado.
    const covers = doc.sheets.ofKind('terrain').filter((s) => !isBaseSheet(s.id)).map((s) => {
      const layer = doc.sheets.terrain(s.id);
      const cmd = new PaintCommand(layer, 'Terreno gerado');
      layer.toArray().forEach((v, i) => { if (v !== EMPTY) cmd.paint(i % grid.cols, Math.floor(i / grid.cols), EMPTY); });
      cmd.flush();
      return cmd;
    });
    const fog = new PaintCommand(doc.fog, 'Névoa');
    for (let row = 0; row < grid.rows; row++) for (let col = 0; col < grid.cols; col++) fog.paint(col, row, FOG_CLEAR);
    const walls = new ItemsCommand(doc.walls, 'Paredes geradas');
    for (const w of doc.walls.all()) walls.set(w.id, null);
    for (const w of result.walls) {
      const id = newId(w.kind === 'door' ? 'd' : 'w');
      walls.set(id, { id, ...w });
    }
    const paths = new ItemsCommand(doc.paths, 'Estradas e rios');
    for (const p of doc.paths.all()) paths.set(p.id, null);
    for (const p of result.paths ?? []) {
      const id = newId('c');
      paths.set(id, { ...p, id });
    }
    const objects = new ItemsCommand(doc.objects, 'Objetos gerados');
    for (const o of doc.objects.all()) objects.set(o.id, null);
    for (const o of result.objects) {
      const id = newId('o');
      objects.set(id, { id, ...o });
    }
    doc.terrain.flush();
    doc.fog.flush();
    doc.paths.emit();
    doc.walls.emit();
    doc.objects.emit();
    this.set({ selection: null });
    this.history.push(new CompositeCommand('Gerar mapa', [terrain, ...covers, paths, fog, walls, objects]));
  }

  /** O que dá para gerar só dentro da seleção em área, ou por que não dá. */
  areaGenerators(): { kinds: AreaGenerator[]; reason?: string } {
    const { area, areaFilter } = this.state;
    if (!area) return { kinds: [], reason: 'Selecione uma área.' };
    const off = !areaFilter.terrain || !area.cells.length || !['terrain', 'walls', 'objects'].every((l) => this.layerUsable(l));
    if (off) return { kinds: [], reason: 'Para gerar, marque Terreno e deixe visíveis e destravadas as camadas Terreno, Paredes e Objetos.' };
    const box = cellBox(area.cells);
    if (box.cols < MIN_GEN_CELLS || box.rows < MIN_GEN_CELLS) return { kinds: [], reason: `Para gerar, a área precisa ter pelo menos ${MIN_GEN_CELLS} × ${MIN_GEN_CELLS} células.` };
    // A masmorra põe paredes nas bordas das células e não sabe desviar de um buraco no meio da caixa.
    const inner = dungeonBox(area.cells, this.doc.grid.kind === 'hex');
    const fits = !!inner && inner.cols >= MIN_GEN_CELLS && inner.rows >= MIN_GEN_CELLS;
    return { kinds: fits ? ['dungeon', 'cave'] : ['cave'] };
  }

  /**
   * Gera uma masmorra ou caverna só dentro da seleção em área, num passo do
   * histórico. Sai o que estava selecionado (terreno, objetos, estradas e as
   * paredes de dentro); tokens, névoa, relevo e o resto do mapa ficam.
   */
  generateArea(kind: AreaGenerator, seed: number): boolean {
    this.endGestures();
    const { area } = this.state;
    if (!area || !this.areaGenerators().kinds.includes(kind)) return false;
    const { doc } = this;
    const grid = doc.grid;
    const box = kind === 'dungeon' ? dungeonBox(area.cells, grid.kind === 'hex')! : cellBox(area.cells);
    const selected = new Set(area.cells.map((c) => c.row * grid.cols + c.col));
    const has = (col: number, row: number) => col >= 0 && row >= 0 && col < box.cols && row < box.rows && selected.has((row + box.row) * grid.cols + col + box.col);
    const result = generate(kind, {
      cols: box.cols, rows: box.rows, cellSize: grid.cellSize, seed, hex: grid.kind === 'hex', mask: has,
      center: (col, row) => grid.cellToWorld({ col: col + box.col, row: row + box.row }),
    });
    if (result.terrain.every((v) => v === EMPTY)) return false;

    const terrain = new PaintCommand(doc.terrain, 'Terreno gerado');
    // No hexágono, a sobra das linhas fora da caixa da masmorra vira rocha.
    for (const c of area.cells) {
      const x = c.col - box.col;
      terrain.paint(c.col, c.row, x >= 0 && x < box.cols ? result.terrain[(c.row - box.row) * box.cols + x] : EMPTY);
    }
    terrain.flush();
    const covers = doc.sheets.ofKind('terrain').filter((s) => !isBaseSheet(s.id) && this.layerUsable(s.id)).map((s) => {
      const cmd = new PaintCommand(doc.sheets.terrain(s.id), 'Terreno gerado');
      for (const c of area.cells) cmd.paint(c.col, c.row, EMPTY);
      cmd.flush();
      return cmd;
    });

    // Parede com o mapa de fora de um dos lados é da vizinhança.
    const chosen = (p: Point) => { const c = grid.worldToCell(p); return !!c && selected.has(c.row * grid.cols + c.col); };
    const within = (w: WallSegment) => {
      const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
      const k = (grid.cellSize * 0.05) / (Math.hypot(dx, dy) || 1);
      return [-k, k].every((s) => chosen({ x: w.a.x + dx / 2 - dy * s, y: w.a.y + dy / 2 + dx * s }));
    };
    // A masmorra quadrada devolve posições a partir do canto da caixa; a hexagonal e a caverna já usam o centro real das células.
    const shift = (p: Point) => (kind === 'dungeon' && grid.kind === 'square' ? { x: p.x + box.col * grid.cellSize, y: p.y + box.row * grid.cellSize } : p);

    const walls: [string, WallSegment | null][] = this.activeWalls(area)
      .filter((id) => { const w = doc.walls.get(id); return !!w && within(w); })
      .map((id) => [id, null]);
    for (const w of result.walls) {
      const id = newId(w.kind === 'door' ? 'd' : 'w');
      walls.push([id, { id, ...w, a: shift(w.a), b: shift(w.b) }]);
    }
    const objects: [string, AreaItem | null][] = this.activeIds(area, 'objects').map((id) => [id, null]);
    for (const o of result.objects) {
      const id = newId('o');
      objects.push([id, { id, ...o, ...shift(o) }]);
    }
    this.commitGroup('Gerar área', [
      { layer: this.layerOf('paths'), changes: this.activeIds(area, 'paths').map((id) => [id, null]) },
      { layer: this.layerOf('objects'), changes: objects },
    ], [terrain, ...covers], walls);
    this.set({ area: null });
    this.refreshOverlay();
    return true;
  }

  /** Troca o documento (mapa novo, arquivo aberto, salvamento automático): vira uma campanha de um mapa só. */
  loadDocument(doc: MapDocument) {
    this.loadCampaign({ maps: [doc], active: doc.id, players: doc.id });
  }

  // ---- campanha: vários mapas ligados por passagens

  /** Troca a campanha inteira (arquivo aberto, nuvem, salvamento automático). */
  loadCampaign(c: Campaign) {
    const old = this.campaign();
    this.replaceListeners.forEach((fn) => fn(old));
    this.mapList = c.maps.length ? [...c.maps] : [new MapDocument(DEFAULT_MAP)];
    this.playerMapId = this.findMap(c.players)?.id ?? this.mapList[0].id;
    this.focus = null;
    this.showMap(this.findMap(c.active) ?? this.mapList[0]);
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
  }

  /** Avisa logo antes de a campanha ser trocada por outra, com a que vai sair. */
  onBeforeReplace(fn: (old: Campaign) => void) {
    this.replaceListeners.add(fn);
    return () => { this.replaceListeners.delete(fn); };
  }

  /** A campanha como está agora (para salvar). */
  campaign(): Campaign {
    return { maps: [...this.mapList], active: this.doc.id, players: this.playerMapId };
  }

  get maps(): readonly MapDocument[] { return this.mapList; }
  findMap(id: string) { return this.mapList.find((m) => m.id === id); }
  /** O mapa que os jogadores estão vendo (pode ser outro que o aberto no editor). */
  get playerDoc(): MapDocument { return this.findMap(this.playerMapId) ?? this.doc; }

  /** Abre outro mapa da campanha só para o mestre (os jogadores continuam onde estão). */
  switchMap(id: string) {
    const doc = this.findMap(id);
    if (!doc || doc === this.doc) return;
    this.focus = null;
    this.showMap(doc);
  }

  /** Leva os jogadores para um mapa (por padrão, o aberto no editor). */
  showMapToPlayers(id = this.doc.id) {
    if (!this.findMap(id) || id === this.playerMapId) return;
    this.playerMapId = id;
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
  }

  /**
   * Cria um mapa na campanha e o abre. Com `from`, o mapa novo ganha no
   * centro uma passagem de volta para ele.
   */
  addMap(options: NewMapOptions, from?: MapDocument): MapDocument {
    const doc = new MapDocument(options);
    if (from) {
      const center = doc.grid.cellToWorld({ col: Math.floor(options.cols / 2), row: Math.floor(options.rows / 2) });
      const id = newId('p');
      doc.links.put(id, { id, ...center, target: from.id, label: from.options.name });
    }
    this.mapList.push(doc);
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
    this.focus = null;
    this.showMap(doc);
    return doc;
  }

  /** Põe um mapa pronto na campanha e o abre. Se só existe um mapa em branco, toma o lugar dele. */
  importMap(doc: MapDocument): 'replaced' | 'added' {
    if (this.mapList.length === 1 && isBlankMap(this.mapList[0])) {
      this.loadDocument(doc);
      return 'replaced';
    }
    this.mapList.push(doc);
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
    this.focus = null;
    this.showMap(doc);
    return 'added';
  }

  renameMap(id: string, name: string) {
    const doc = this.findMap(id);
    const clean = name.trim().slice(0, 80);
    if (!doc || !clean || doc.options.name === clean) return;
    doc.options.name = clean;
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
  }

  /** Muda a ordem do mapa na lista da campanha (-1 sobe, +1 desce). */
  moveMap(id: string, delta: -1 | 1) {
    const i = this.mapList.findIndex((m) => m.id === id);
    const j = i + delta;
    if (i < 0 || j < 0 || j >= this.mapList.length) return;
    [this.mapList[i], this.mapList[j]] = [this.mapList[j], this.mapList[i]];
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
  }

  /** Copia um mapa (com outro id) logo abaixo dele na lista e abre a cópia. */
  duplicateMap(id: string): MapDocument | null {
    const src = this.findMap(id);
    if (!src) return null;
    const file = serializeDoc(src);
    delete (file as { id?: string }).id;
    const copy = parseMap(file);
    copy.options.name = `${src.options.name} (cópia)`.slice(0, 80);
    this.mapList.splice(this.mapList.indexOf(src) + 1, 0, copy);
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
    this.focus = null;
    this.showMap(copy);
    return copy;
  }

  /** Tira um mapa da campanha. As passagens que levavam a ele ficam sem destino. */
  removeMap(id: string) {
    const doc = this.findMap(id);
    if (!doc || this.mapList.length < 2) return;
    const idx = this.mapList.indexOf(doc);
    this.mapList.splice(idx, 1);
    for (const m of this.mapList) {
      let changed = false;
      for (const l of m.links.all()) {
        if (l.target === id) { m.links.put(l.id, { ...l, target: '' }); changed = true; }
      }
      if (changed) m.links.emit();
    }
    const fallback = this.mapList[Math.max(0, idx - 1)];
    if (this.playerMapId === id) this.playerMapId = this.doc === doc ? fallback.id : this.doc.id;
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
    if (this.doc === doc) { this.focus = null; this.showMap(fallback); }
  }

  /**
   * Atravessa uma passagem: abre o mapa de destino para o mestre e os
   * jogadores, enquadra a passagem de volta (se houver) e, com `carryPcs`,
   * leva junto os personagens de jogador.
   */
  followLink(linkId: string, carryPcs = true): boolean {
    const link = this.doc.links.get(linkId);
    const target = link ? this.findMap(link.target) : undefined;
    if (!link || !target || target === this.doc) return false;
    const from = this.doc;
    const back = target.links.all().find((l) => l.target === from.id);
    const grid = target.grid;
    const arrival = back ? { x: back.x, y: back.y } : grid.cellToWorld({ col: Math.floor(grid.cols / 2), row: Math.floor(grid.rows / 2) });
    if (carryPcs) {
      const pcs = from.tokens.all().filter((t) => t.pc);
      if (pcs.length) {
        for (const t of pcs) from.tokens.put(t.id, null);
        from.tokens.emit();
        // Ao voltar, os personagens que já estavam no destino são substituídos.
        for (const t of pcs) target.tokens.put(t.id, null);
        const spots = freeCellsAround(target, arrival, pcs.length);
        // Retratos próprios vão junto (a imagem fica guardada em cada mapa).
        let copied = false;
        for (const t of pcs) {
          const a = t.art ? from.assets.get(t.art) : undefined;
          if (a && !target.assets.get(a.id)) { target.assets.put(a.id, a); copied = true; }
        }
        if (copied) target.assets.emit();
        pcs.forEach((t, i) => target.tokens.put(t.id, { ...t, ...(spots[i] ?? arrival) }));
        target.tokens.emit();
      }
    }
    if (back) {
      const side = ARRIVAL_VIEW_CELLS * grid.cellSize;
      this.focus = { x: arrival.x - side / 2, y: arrival.y - side / 3, width: side, height: (side * 2) / 3 };
    } else {
      this.focus = null;
    }
    this.playerMapId = target.id;
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
    this.showMap(target);
    if (carryPcs && this.state.autoReveal) this.revealVisionNow();
    return true;
  }

  /** Área que a visualização deve enquadrar ao abrir o mapa atual (uma vez só). */
  takeFocus() {
    const f = this.focus;
    this.focus = null;
    return f;
  }

  /**
   * Avisa quando o conteúdo a salvar ou a mostrar muda: edições (histórico),
   * troca de mapa e mudanças na lista de mapas.
   */
  onDocChange(fn: () => void) {
    let { docVersion, campaignVersion } = this.state;
    const offHistory = this.history.onChange(fn);
    const offState = this.subscribe(() => {
      const s = this.state;
      if (s.docVersion !== docVersion || s.campaignVersion !== campaignVersion) {
        docVersion = s.docVersion;
        campaignVersion = s.campaignVersion;
        fn();
      }
    });
    return () => { offHistory(); offState(); };
  }

  private showMap(doc: MapDocument) {
    this.cancelPaste();
    this.endGestures();
    this.ruler = null;
    // O mouse ainda não passou pelo mapa novo.
    this.hoverPoint = null;
    this.doc = doc;
    this.checkActiveSheets();
    this.history.clear();
    this.set({ docVersion: this.state.docVersion + 1, selection: null, area: null });
  }

  // ---- passagens
  selectedLink() {
    const sel = this.state.selection;
    return sel?.layer === 'links' ? this.doc.links.get(sel.id) ?? null : null;
  }

  /** Seleciona uma passagem do mapa aberto (pela lista da aba Campanha). */
  selectLink(id: string) {
    if (!this.doc.links.get(id)) return;
    this.cancelPaste();
    this.endGestures();
    this.set({ tool: 'select', selection: { layer: 'links', id } });
    this.refreshOverlay();
  }

  /** Escolhe o destino da passagem selecionada (o nome do mapa vira o rótulo, se ele estiver vazio ou for o nome antigo). */
  setLinkTarget(target: string) {
    const l = this.selectedLink();
    if (!l || l.target === target) return;
    const oldName = this.findMap(l.target)?.options.name ?? '';
    const newName = this.findMap(target)?.options.name ?? '';
    const label = !l.label || l.label === oldName ? newName : l.label;
    this.commit(this.doc.links, 'Destino da passagem', [[l.id, { ...l, target, label }]]);
  }

  setLinkLabel(label: string) {
    const l = this.selectedLink();
    const clean = label.slice(0, 40);
    if (l && l.label !== clean) this.commit(this.doc.links, 'Nome da passagem', [[l.id, { ...l, label: clean }]]);
  }

  /** Cria um mapa novo como destino da passagem selecionada, com a passagem de volta. */
  addMapForLink(options: NewMapOptions) {
    const l = this.selectedLink();
    if (!l) return null;
    const from = this.doc;
    const linkId = l.id;
    const doc = this.addMap(options, from);
    // A passagem fica no mapa de origem; o histórico dele já foi limpo pela troca, então muda direto.
    const cur = from.links.get(linkId);
    if (cur) {
      from.links.put(linkId, { ...cur, target: doc.id, label: cur.label || doc.options.name });
      from.links.emit();
    }
    this.set({ campaignVersion: this.state.campaignVersion + 1 });
    return doc;
  }

  /** A ferramenta atual usa o botão esquerdo (todas menos Mover mapa)? */
  get toolEdits() { return this.state.tool !== 'pan'; }

  /** Raio do pincel em células, para a ferramenta atual. */
  get brushRadius() {
    const t = this.state.tool;
    // Retângulo e círculo começam numa célula só; o tamanho vira a grossura da borda.
    if ((t === 'brush' || t === 'eraser') && (this.state.paintShape === 'rect' || this.state.paintShape === 'ellipse')) return 0;
    return t === 'brush' || t === 'eraser' || t === 'fog' || t === 'elevation' || this.scattering ? this.state.brushSize - 1 : 0;
  }

  /** A ferramenta atual é o pincel que espalha objetos? */
  get scattering() { return this.state.tool === 'object' && this.state.scatter.on; }

  /** Células que a ferramenta afetaria se o usuário clicasse aqui (para a prévia). */
  previewCells(cell: Cell): Cell[] {
    if (this.shapeDrag) return [];
    const t = this.state.tool;
    if ((t !== 'brush' && t !== 'eraser' && t !== 'bucket' && t !== 'fog' && t !== 'elevation' && !this.scattering) || !this.toolLayerEditable) return [];
    return this.doc.grid.cellsInRadius(cell, this.brushRadius);
  }

  /** Com Alt, a ferramenta atual é um conta-gotas: o Pincel pega o terreno e o Objeto, o objeto. */
  get eyedropper() { return this.state.tool === 'brush' || (this.state.tool === 'object' && !this.state.scatter.on); }

  /** Escolhe o que aparece no ponto, contando as camadas travadas. No vazio, nada muda. */
  private pick(p: Point) {
    const cell = this.doc.grid.worldToCell(p);
    if (!cell) return;
    if (this.state.tool === 'object') {
      const size = this.doc.grid.cellSize;
      const o = this.topFirst((o) => this.objectVisible(o)).find((o) => hitObject(o, size, p));
      if (o) this.set({ objectAsset: o.asset });
      return;
    }
    const terrain = this.doc.sheets.all().filter((s) => s.kind === 'terrain' && s.opacity > 0 && this.layerState(s.id).visible)
      .reverse().map((s) => this.doc.sheets.terrain(s.id).getCell(cell)).find((v) => v !== EMPTY);
    if (terrain !== undefined) this.set({ terrain });
  }

  // ---- gestos
  pointerDown(p: Point, mods: PointerMods = {}) {
    const { tool } = this.state;
    const grid = this.doc.grid;
    if (this.paste) {
      this.paste.pressed = true;
      return this.movePaste(p);
    }
    if (mods.alt && this.eyedropper) return this.pick(p);
    if (!this.toolLayerEditable) return;
    if (tool === 'select') return this.selectAt(p, !!mods.shift);
    if (tool === 'ruler') {
      const shape = this.state.rulerShape;
      const c = (shape && snapAreaOrigin(grid, shape, p)) ?? this.snapCellCenter(p);
      this.rulerDrag = { a: c, b: c };
      this.ruler = this.measure(c, c, shape ?? undefined);
      this.refreshOverlay();
      return;
    }
    if (tool === 'path') return mods.alt ? this.erasePathAt(p) : this.startPath(p, mods);
    if (tool === 'note') return this.placeNote(p);
    if (tool === 'label') return this.labelAt(p, !!mods.shift);
    if (tool === 'link') return this.placeLink(p);
    if (tool === 'wall' || tool === 'door') {
      if (mods.alt) return this.eraseWallAt(p);
      if (tool === 'door') return this.placeDoor(p);
      const start = snapToVertex(grid, p);
      this.wallDrag = { start, end: start, shape: this.dragWallShape(mods) };
      this.refreshOverlay();
      return;
    }
    if (this.scattering) return this.startScatter(p, this.state.scatter.erase !== !!mods.alt);
    if (tool === 'object') return this.placeObject(p, !!mods.shift);
    if (tool === 'token') return this.placeToken(p);
    if (tool === 'light') return this.lightAt(p);
    if (tool === 'effects') return this.glowAt(p);
    if (tool === 'bucket') {
      const start = grid.worldToCell(p);
      if (!start) return;
      const value = this.state.terrain;
      if (this.terrain.getCell(start) === value) return;
      const cmd = new PaintCommand(this.terrain, 'Balde');
      for (const c of floodFill(grid, this.terrain, start, BUCKET_LIMIT)) cmd.paint(c.col, c.row, value);
      cmd.flush();
      this.history.push(cmd);
      return;
    }
    if (tool === 'fog') {
      // Alt inverte o modo durante o traço.
      const hide = (this.state.fogMode === 'hide') !== !!mods.alt;
      const cmd = new PaintCommand(this.doc.fog, hide ? 'Cobrir com névoa' : 'Revelar névoa');
      this.stroke = { cmd, last: p, value: hide ? FOG_HIDDEN : FOG_CLEAR };
      this.paintSegment(p, p);
      return;
    }
    if (tool === 'elevation') {
      // Alt inverte subir/baixar durante o traço.
      let mode = this.state.elevMode;
      if (mods.alt && (mode === 'raise' || mode === 'lower')) mode = mode === 'raise' ? 'lower' : 'raise';
      const labels: Record<ElevMode, string> = { raise: 'Subir terreno', lower: 'Baixar terreno', flatten: 'Aplainar', smooth: 'Suavizar' };
      const cell = this.doc.grid.worldToCell(p);
      const target = cell ? this.doc.elevation.getCell(cell) : ELEV_ZERO;
      const cmd = new PaintCommand(this.doc.elevation, labels[mode]);
      this.stroke = { cmd, last: p, value: 0, elev: { mode, amounts: new Map(), target } };
      this.paintSegment(p, p);
      return;
    }
    if (tool === 'brush' || tool === 'eraser') {
      const { paintShape } = this.state;
      if (paintShape !== 'free') {
        const a = grid.worldToCell(p);
        if (!a) return;
        this.shapeDrag = { shape: paintShape, a, b: a, value: tool === 'eraser' ? EMPTY : this.state.terrain };
        this.refreshOverlay();
        return;
      }
      const cmd = new PaintCommand(this.terrain, tool === 'brush' ? 'Pincel' : 'Borracha');
      this.stroke = { cmd, last: p, value: tool === 'eraser' ? EMPTY : this.state.terrain };
      this.paintSegment(p, p);
    }
  }

  pointerMove(p: Point, mods: PointerMods = {}) {
    if (this.paste) return this.movePaste(p);
    if (this.pathDrag) return this.dragPath(p, mods);
    if (this.scatterDrag) {
      this.scatterTo(p);
      return;
    }
    if (this.shapeDrag) return this.dragShape(p, !!mods.shift);
    if (this.wallDrag) {
      const { grid } = this.doc;
      const { start } = this.wallDrag;
      const end = snapToVertex(grid, p);
      this.wallDrag.shape = this.dragWallShape(mods);
      this.wallDrag.end = mods.shift && this.state.wallShape !== 'line' ? snapToVertex(grid, squarePoint(grid, start, end)) : end;
      this.refreshOverlay();
      return;
    }
    if (this.moveDrag) return this.dragSelection(p, !!mods.shift);
    if (this.boxDrag) {
      this.boxDrag.b = p;
      this.refreshOverlay();
      return;
    }
    if (this.groupDrag) return this.dragGroup(p);
    if (this.rulerDrag) {
      this.rulerDrag.b = this.snapCellCenter(p);
      this.ruler = this.measure(this.rulerDrag.a, this.rulerDrag.b, this.ruler?.shape);
      this.refreshOverlay();
      return;
    }
    if (!this.stroke) return;
    this.paintSegment(this.stroke.last, p);
    this.stroke.last = p;
  }

  pointerUp(mods: PointerMods = {}) {
    if (this.paste) {
      if (this.paste.pressed) { this.paste.pressed = false; this.dropPaste(!!mods.shift); }
      return;
    }
    if (this.scatterDrag) return this.finishScatter();
    if (this.shapeDrag) return this.finishShape();
    if (this.pathDrag) return this.finishPath();
    if (this.wallDrag) return this.finishWall();
    if (this.moveDrag) return this.finishMove();
    if (this.boxDrag) return this.finishBox();
    if (this.groupDrag) return this.finishGroup();
    if (this.rulerDrag) {
      const { a, b } = this.rulerDrag;
      this.rulerDrag = null;
      // Um clique sem arrastar não faz uma área.
      if (this.ruler?.shape && a.x === b.x && a.y === b.y) this.clearRuler();
      return;
    }
    if (!this.stroke) return;
    this.history.push(this.stroke.cmd);
    this.stroke = null;
  }

  /** Posição do mouse sem botão apertado (para as prévias de parede e porta). */
  hover(p: Point | null, mods: { alt?: boolean } = {}) {
    this.hoverPoint = p;
    this.hoverAlt = !!mods.alt;
    if (this.paste && p) return this.movePaste(p);
    this.refreshOverlay();
  }

  get isStroking() { return this.stroke !== null || this.scatterDrag !== null || this.shapeDrag !== null || this.pathDrag !== null || this.wallDrag !== null || this.moveDrag !== null || this.boxDrag !== null || this.groupDrag !== null; }

  /** Há um gesto em andamento, contando a régua. */
  get gestureActive() { return this.isStroking || this.rulerDrag !== null; }

  /** Um item ou a seleção em área está sendo arrastado. */
  get carrying() { return this.moveDrag !== null || this.groupDrag !== null; }

  /** Distância em células (diagonal conta 1 no grid quadrado, como na maioria dos sistemas) e em metros. */
  measure(a: Point, b: Point, shape?: AreaShape): Ruler {
    const grid = this.doc.grid;
    const ca = grid.worldToCell(a), cb = grid.worldToCell(b);
    let cells = 0;
    if (ca && cb) {
      cells = grid.kind === 'square'
        ? Math.max(Math.abs(ca.col - cb.col), Math.abs(ca.row - cb.row))
        : Math.round(grid.distance(ca, cb));
    }
    return { a, b, cells, meters: Math.round(cells * this.doc.options.cellMeters * 10) / 10, ...(shape ? { shape } : {}) };
  }

  clearRuler() {
    if (!this.ruler) return;
    this.ruler = null;
    this.refreshOverlay();
  }

  // ---- seleção (objetos e tokens)
  clearSelection() {
    this.endGestures();
    if (this.hasSelection) this.set({ selection: null, area: null });
  }

  get hasSelection() { return this.state.selection !== null || this.state.area !== null; }

  deleteSelection() {
    this.endGestures();
    if (this.state.area) return this.deleteArea();
    const sel = this.state.selection;
    if (!sel) return;
    if (sel.layer === 'objects') this.commit(this.doc.objects, 'Apagar objeto', [[sel.id, null]]);
    else if (sel.layer === 'notes') this.commit(this.doc.notes, 'Apagar nota', [[sel.id, null]]);
    else if (sel.layer === 'labels') this.commit(this.doc.labels, 'Apagar rótulo', [[sel.id, null]]);
    else if (sel.layer === 'links') this.commit(this.doc.links, 'Apagar passagem', [[sel.id, null]]);
    else if (sel.layer === 'paths') this.commit(this.doc.paths, this.selectedPath()?.terrain === WATER_ID ? 'Apagar rio' : 'Apagar estrada', [[sel.id, null]]);
    else this.commit(this.doc.tokens, 'Apagar token', [[sel.id, null]]);
    this.set({ selection: null });
  }

  rotateSelection(deg: number) {
    const l = this.selectedLabel();
    if (l) return this.updateLabel({ rot: l.rot + deg });
    const o = this.selectedObject();
    if (!o) return;
    this.commit(this.doc.objects, 'Girar objeto', [[o.id, { ...o, rot: (((o.rot + deg) % 360) + 360) % 360 }]]);
  }

  /** Objetos: multiplica a escala. Tokens: muda o tamanho em células. */
  resizeSelection(step: 1 | -1) {
    const sel = this.state.selection;
    if (sel?.layer === 'paths') return this.stepPathWidth(step);
    if (sel?.layer === 'labels') return this.updateLabel({ size: stepLabelSize(this.labelSize, step) });
    if (sel?.layer === 'tokens') {
      const t = this.doc.tokens.get(sel.id);
      if (!t) return;
      const size = Math.min(4, Math.max(0.5, t.size === 0.5 && step > 0 ? 1 : t.size + step * (t.size <= 1 && step < 0 ? 0.5 : 1)));
      this.commit(this.doc.tokens, 'Tamanho do token', [[t.id, { ...t, size }]]);
      return;
    }
    const o = this.selectedObject();
    if (!o) return;
    const scale = Math.min(4, Math.max(0.25, Math.round(o.scale * (step > 0 ? 1.15 : 1 / 1.15) * 100) / 100));
    this.commit(this.doc.objects, 'Escalar objeto', [[o.id, { ...o, scale }]]);
  }

  setTokenTemplate(tokenTemplate: string | null) { this.set({ tokenTemplate, customToken: null, tool: 'token' }); }
  setCustomToken(customToken: CustomToken) { this.set({ customToken, tokenTemplate: null, tool: 'token' }); }

  /** Muda a ficha do token selecionado (cria uma ficha vazia se ele não tiver). */
  updateTokenSheet(patch: Partial<TokenSheet>) {
    const sel = this.state.selection;
    if (sel?.layer !== 'tokens') return;
    const t = this.doc.tokens.get(sel.id);
    if (!t) return;
    const base: TokenSheet = t.sheet ?? { hp: 10, hpMax: 10, def: 10, move: 9 };
    // O PV digitado também derruba, machuca ou levanta o token (ver syncHpConds).
    const next = { ...base, ...patch };
    const sheet = cleanSheet(patch.hp !== undefined || patch.hpMax !== undefined ? syncHpConds(base, next) : next);
    if (sheet) this.commit(this.doc.tokens, 'Ficha', [[t.id, { ...t, sheet }]]);
  }

  /** Dano (negativo) ou cura (positivo) no token selecionado, sem passar do máximo. */
  changeHp(delta: number) {
    const t = this.selectedToken();
    if (!t?.sheet) return;
    this.updateTokenSheet({ hp: Math.min(t.sheet.hpMax, t.sheet.hp + delta) });
  }

  /**
   * Muda várias fichas num passo só do histórico (dano de um ataque, efeitos da vez).
   * Num mapa que não está aberto não há histórico: muda direto e avisa quem salva e quem mostra.
   */
  updateSheets(label: string, sheets: ReadonlyMap<string, TokenSheet>, doc: MapDocument = this.doc, initiative?: Initiative): Command | null {
    const cmd = new ItemsCommand(doc.tokens, label);
    for (const [id, raw] of sheets) {
      const t = doc.tokens.get(id);
      const sheet = t && cleanSheet(raw);
      if (t && sheet) cmd.set(id, { ...t, sheet });
    }
    const parts: Command[] = cmd.isEmpty() ? [] : [cmd];
    if (parts.length) doc.tokens.emit();
    if (initiative) {
      const c = new InitiativeCommand(label, doc.initiative, doc.initiative.get(), initiative);
      if (!c.isEmpty()) { c.apply(); parts.push(c); }
    }
    if (!parts.length) return null;
    const step = parts.length > 1 ? new CompositeCommand(label, parts) : parts[0];
    if (doc === this.doc) this.history.push(step);
    else this.set({ campaignVersion: this.state.campaignVersion + 1 });
    return step;
  }

  removeTokenSheet() {
    const t = this.selectedToken();
    if (!t?.sheet) return;
    const rest: Token = { ...t };
    delete rest.sheet;
    this.commit(this.doc.tokens, 'Ficha', [[t.id, rest]]);
  }

  // ---- iniciativa

  /**
   * Rola a iniciativa dos tokens dados (ou de todos com ficha que ainda não
   * estão na lista, mais os personagens de jogador) e reordena. Devolve as
   * rolagens para o registro de dados.
   */
  rollInitiative(ids?: string[], roller: (expr: string, token: Token) => number = (e) => rollExpression(e).total): { token: Token; total: number }[] {
    const ini = this.doc.initiative.get();
    const inList = new Set(ini.entries.map((e) => e.id));
    const tokens = ids
      ? ids.map((id) => this.doc.tokens.get(id)).filter((t): t is Token => !!t)
      : this.doc.tokens.all().filter((t) => !inList.has(t.id) && (t.sheet || t.pc));
    if (!tokens.length) return [];
    const rolls = tokens.map((token) => ({ token, total: roller(initiativeExpr(token.sheet), token) }));
    const next = upsertEntries(ini, rolls.map(({ token, total }) => ({ id: token.id, value: total, tie: initiativeTiebreak(token.sheet) })));
    this.setInitiative('Rolar iniciativa', next);
    return rolls;
  }

  setInitiativeValue(id: string, value: number) {
    const ini = this.doc.initiative.get();
    const e = ini.entries.find((x) => x.id === id);
    if (!e || !Number.isFinite(value)) return;
    this.setInitiative('Iniciativa', upsertEntries(ini, [{ ...e, value: Math.round(value) }]));
  }

  /** Põe na lista sem rolar (valor manual). */
  addToInitiative(id: string, value = 10) {
    const t = this.doc.tokens.get(id);
    if (!t) return;
    this.setInitiative('Entrar na iniciativa', upsertEntries(this.doc.initiative.get(), [{ id, value, tie: initiativeTiebreak(t.sheet) }]));
  }

  removeFromInitiative(id: string) { this.setInitiative('Sair da iniciativa', removeEntry(this.doc.initiative.get(), id)); }

  /**
   * Passa a vez: encerra as condições de quem saiu, aplica o dano por rodada de quem entra e
   * pula quem perde a vez. Devolve o que aconteceu, para mostrar na tela.
   */
  nextTurn(opts: TurnOptions = {}): TurnEvent[] {
    const { initiative, sheets, events } = advanceTurn(this.doc.initiative.get(), (id) => this.doc.tokens.get(id), opts);
    this.turnCommand = this.updateSheets('Próxima vez', sheets, this.doc, initiative);
    return events;
  }

  /** Volta a vez. Se nada mudou desde que ela passou, desfaz também os efeitos daquela passagem. */
  prevTurn() {
    if (this.turnCommand && this.history.last === this.turnCommand) return this.undo();
    this.setInitiative('Vez anterior', prevTurn(this.doc.initiative.get()));
  }
  clearInitiative() { this.setInitiative('Encerrar combate', EMPTY_INITIATIVE); }

  /** Seleciona o token (ferramenta Selecionar), por exemplo ao clicar na lista de iniciativa. */
  selectToken(id: string) {
    if (!this.doc.tokens.get(id)) return;
    this.cancelPaste();
    this.endGestures();
    this.set({ tool: 'select', selection: { layer: 'tokens', id } });
    this.refreshOverlay();
  }

  private setInitiative(label: string, next: Initiative) {
    const before = this.doc.initiative.get();
    this.history.execute(new InitiativeCommand(label, this.doc.initiative, before, next));
  }

  renameSelectedToken(name: string) {
    const sel = this.state.selection;
    if (sel?.layer !== 'tokens') return;
    const t = this.doc.tokens.get(sel.id);
    if (t && t.name !== name) this.commit(this.doc.tokens, 'Renomear token', [[t.id, { ...t, name }]]);
  }

  selectedObject() {
    const sel = this.state.selection;
    return sel?.layer === 'objects' ? this.doc.objects.get(sel.id) ?? null : null;
  }

  selectedNote() {
    const sel = this.state.selection;
    return sel?.layer === 'notes' ? this.doc.notes.get(sel.id) ?? null : null;
  }

  setNoteText(text: string) {
    const n = this.selectedNote();
    if (n && n.text !== text) this.commit(this.doc.notes, 'Editar nota', [[n.id, { ...n, text }]]);
  }

  // ---- rótulos
  selectedLabel() {
    const sel = this.state.selection;
    return sel?.layer === 'labels' ? this.doc.labels.get(sel.id) ?? null : null;
  }

  /** Tamanho do rótulo selecionado ou dos próximos, em células. */
  get labelSize() { return this.selectedLabel()?.size ?? this.state.labelSize; }

  /** Muda texto, tamanho ou rotação do rótulo selecionado. O tamanho vale também para os próximos. */
  updateLabel(patch: { text?: string; size?: number; rot?: number }) {
    if (patch.size !== undefined) this.set({ labelSize: clampLabelSize(patch.size) });
    const l = this.selectedLabel();
    if (!l) return;
    const next: MapLabel = {
      ...l,
      ...(patch.text !== undefined ? { text: cleanLabelText(patch.text) } : {}),
      ...(patch.size !== undefined ? { size: clampLabelSize(patch.size) } : {}),
      ...(patch.rot !== undefined ? { rot: normalizeRotation(patch.rot) } : {}),
    };
    if (next.text === l.text && next.size === l.size && next.rot === l.rot) return;
    const label = patch.text !== undefined ? 'Editar rótulo' : patch.size !== undefined ? 'Tamanho do rótulo' : 'Girar rótulo';
    this.commit(this.doc.labels, label, [[l.id, next]]);
  }

  /** Marca o token selecionado como personagem de jogador (a visão dele revela a névoa). */
  setTokenPc(pc: boolean) {
    const t = this.selectedToken();
    if (!t || !!t.pc === pc) return;
    const next: Token = { ...t, pc };
    if (pc) next.vision = t.vision ?? DEFAULT_VISION;
    else { delete next.vision; delete next.darkvision; }
    this.commit(this.doc.tokens, pc ? 'Personagem de jogador' : 'Token comum', [[t.id, next]]);
  }

  /**
   * Põe uma imagem própria (data URL quadrada, ver readTokenImage) no token
   * selecionado. A imagem fica guardada no mapa; a troca entra no histórico.
   */
  setTokenArt(image: { name: string; data: string }) {
    const t = this.selectedToken();
    if (!t) return;
    const key = newId(CUSTOM_ASSET_PREFIX);
    this.doc.assets.put(key, { id: key, key, name: image.name.slice(0, 40) || t.name, w: 1, h: 1, data: image.data, token: true });
    this.doc.assets.emit();
    this.commit(this.doc.tokens, 'Imagem do token', [[t.id, { ...t, art: key }]]);
  }

  /** Volta o token selecionado para a arte do modelo (ou letra e cor). */
  clearTokenArt() {
    const t = this.selectedToken();
    if (!t?.art) return;
    const next: Token = { ...t };
    delete next.art;
    this.commit(this.doc.tokens, 'Tirar imagem do token', [[t.id, next]]);
  }

  setTokenVision(cells: number) {
    const t = this.selectedToken();
    const vision = Math.min(60, Math.max(1, Math.round(cells)));
    if (t?.pc && t.vision !== vision) this.commit(this.doc.tokens, 'Alcance da visão', [[t.id, { ...t, vision }]]);
  }

  /** Visão no escuro do personagem selecionado, em células (0 = nenhuma). */
  setTokenDarkvision(cells: number) {
    const t = this.selectedToken();
    const n = Math.min(60, Math.max(0, Math.round(cells)));
    if (!t?.pc || (t.darkvision ?? 0) === n) return;
    const next: Token = { ...t, darkvision: n };
    if (!n) delete next.darkvision;
    this.commit(this.doc.tokens, 'Visão no escuro', [[t.id, next]]);
  }

  // ---- luz e escuridão
  /** Muda a luz ambiente do mapa aberto; clarear pode revelar mais da névoa. */
  setAmbient(ambient: Ambient) {
    const { doc } = this;
    const cmd = new AmbientCommand(doc.ambient, doc.ambient.get(), ambient);
    if (cmd.isEmpty()) return;
    cmd.apply();
    const fog = this.state.autoReveal ? this.visionFogCommand() : null;
    this.history.push(fog ? new CompositeCommand(cmd.label, [cmd, fog]) : cmd);
  }

  /** Luz do objeto ou token selecionado (undefined = não ilumina). */
  selectedLight(): LightSpec | undefined {
    const o = this.selectedObject();
    return o ? objectLight(o) : this.selectedToken()?.light;
  }

  /** Acende, apaga ou ajusta a luz do objeto ou token selecionado. */
  updateLight(patch: { on?: boolean; radius?: number; color?: string }) {
    const item = this.selectedObject() ?? this.selectedToken();
    if (!item) return;
    const cur = this.selectedLight();
    const on = patch.on ?? !!(cur && !cur.off);
    const light: LightSpec = {
      radius: clampRadius(patch.radius ?? cur?.radius ?? TORCH_LIGHT.radius),
      color: patch.color ?? cur?.color ?? TORCH_LIGHT.color,
      ...(on ? {} : { off: true }),
    };
    const label = patch.on === undefined ? 'Ajustar luz' : on ? 'Acender luz' : 'Apagar luz';
    if ('asset' in item) this.commit(this.doc.objects, label, [[item.id, { ...item, light }]]);
    else this.commit(this.doc.tokens, label, [[item.id, { ...item, light }]]);
  }

  /** Ferramenta Luz: acende ou apaga o que está sob o clique; no vazio, põe uma tocha. */
  private lightAt(p: Point) {
    const cell = this.doc.grid.cellSize;
    const t = this.layerUsable('tokens') ? this.doc.tokens.all().reverse().find((t) => hitToken(t, cell, p)) : undefined;
    // Quem já é fonte de luz vale mais que o móvel em volta (tocha em cima da mesa).
    const objects = t ? [] : this.usableObjects().filter((o) => hitObject(o, cell, p));
    const o = objects.find((o) => objectLight(o));
    if (t || o) {
      this.set({ selection: t ? { layer: 'tokens', id: t.id } : { layer: 'objects', id: o!.id } });
      const cur = this.selectedLight();
      this.updateLight({ on: !cur || !!cur.off });
      return;
    }
    if (!this.layerUsable(this.state.activeSheets.objects) || !this.doc.grid.worldToCell(p)) return;
    const id = newId('o');
    this.commit(this.doc.objects, 'Tocha', [[id, { id, asset: 'tocha', ...this.snapCellCenter(p), rot: 0, scale: 1, ...this.sheetField() }]]);
    this.set({ selection: { layer: 'objects', id } });
  }

  // ---- efeitos animados
  /** Muda a chuva, a névoa do clima ou a água do mapa aberto. */
  setWeather(patch: Partial<Weather>) {
    const { weather } = this.doc;
    const cmd = new WeatherCommand(weather, weather.get(), { ...weather.get(), ...patch });
    if (cmd.isEmpty()) return;
    cmd.apply();
    this.history.push(cmd);
  }

  /** Troca o som ambiente ou o volume do mapa aberto. */
  setSound(patch: Partial<MapSound>) {
    const { sound } = this.doc;
    const before = sound.get();
    sound.set({ ...before, ...patch });
    this.commitSound(before);
  }

  /** Registra no desfazer um som que já mudou desde `before` (ex.: ao soltar a barra de volume). */
  commitSound(before: MapSound) {
    this.history.push(new SoundCommand(this.doc.sound, before, this.doc.sound.get()));
  }

  /** Brilho de magia do objeto ou token selecionado (undefined = não brilha). */
  selectedGlow(): GlowSpec | undefined {
    const o = this.selectedObject();
    return o ? objectGlow(o) : this.selectedToken()?.glow;
  }

  /** Acende, apaga ou ajusta o brilho do objeto ou token selecionado. */
  updateGlow(patch: { on?: boolean; radius?: number; color?: string }) {
    const item = this.selectedObject() ?? this.selectedToken();
    if (!item) return;
    const cur = this.selectedGlow();
    const base = cur ?? defaultGlow(item);
    const on = patch.on ?? !!(cur && !cur.off);
    const glow: GlowSpec = { radius: clampGlowRadius(patch.radius ?? base.radius), color: patch.color ?? base.color, ...(on ? {} : { off: true }) };
    const label = patch.on === undefined ? 'Ajustar brilho' : on ? 'Acender brilho' : 'Apagar brilho';
    if ('asset' in item) this.commit(this.doc.objects, label, [[item.id, { ...item, glow }]]);
    else this.commit(this.doc.tokens, label, [[item.id, { ...item, glow }]]);
  }

  /** Ferramenta Efeitos: acende ou apaga o brilho do que está sob o clique; no vazio, põe um círculo mágico. */
  private glowAt(p: Point) {
    const cell = this.doc.grid.cellSize;
    const t = this.layerUsable('tokens') ? this.doc.tokens.all().reverse().find((t) => hitToken(t, cell, p)) : undefined;
    const o = t ? undefined : this.usableObjects().find((o) => hitObject(o, cell, p));
    if (t || o) {
      this.set({ selection: t ? { layer: 'tokens', id: t.id } : { layer: 'objects', id: o!.id } });
      const cur = this.selectedGlow();
      this.updateGlow({ on: !cur || !!cur.off });
      return;
    }
    if (!this.layerUsable(this.state.activeSheets.objects) || !this.doc.grid.worldToCell(p)) return;
    const id = newId('o');
    this.commit(this.doc.objects, 'Círculo mágico', [[id, { id, asset: MAGIC_CIRCLE, ...this.snapCellCenter(p), rot: 0, scale: 1, ...this.sheetField() }]]);
    this.set({ selection: { layer: 'objects', id } });
  }

  selectedToken() {
    const sel = this.state.selection;
    return sel?.layer === 'tokens' ? this.doc.tokens.get(sel.id) ?? null : null;
  }

  private layerUsable(id: string) {
    const l = this.layerState(id);
    return l.visible && !l.locked;
  }

  /** O item da camada mais alta sob o ponto (camadas ocultas ou travadas não contam). */
  itemAt(p: Point): Selection {
    const cell = this.doc.grid.cellSize;
    let hit: Selection = null;
    if (this.layerUsable('tokens')) {
      const t = this.doc.tokens.all().reverse().find((t) => hitToken(t, cell, p));
      if (t) hit = { layer: 'tokens', id: t.id };
    }
    if (!hit && this.layerUsable('links')) {
      const l = this.doc.links.all().reverse().find((l) => hitLink(l, cell, p));
      if (l) hit = { layer: 'links', id: l.id };
    }
    if (!hit && this.layerUsable('notes')) {
      const n = this.doc.notes.all().reverse().find((n) => hitNote(n, cell, p));
      if (n) hit = { layer: 'notes', id: n.id };
    }
    if (!hit) hit = this.labelHit(p);
    if (!hit) {
      const o = this.usableObjects().find((o) => hitObject(o, cell, p));
      if (o) hit = { layer: 'objects', id: o.id };
    }
    // Estradas e rios ocupam muito mapa: só arrastam depois de selecionados, para uma caixa poder começar em cima deles.
    const path = this.selectedPath();
    if (!hit && path && this.layerUsable('paths') && hitPath(path, cell, p)) hit = { layer: 'paths', id: path.id };
    return hit;
  }

  private selectAt(p: Point, add = false) {
    const cell = this.doc.grid.cellSize;
    const hit = this.itemAt(p);
    // Pegou um item que está na seleção em área: arrasta o grupo todo.
    const area = this.state.area;
    if (hit && area && this.activeIds(area, hit.layer).includes(hit.id)) return this.startGroupDrag(p, hit, area);
    // Clique dentro da caixa (fora de itens de fora): também arrasta tudo.
    if (area && !hit && insideRect(area.rect, p)) return this.startGroupDrag(p, null, area);
    if (!hit) {
      // Clicar numa porta com Selecionar abre ou fecha.
      if (this.layerUsable('walls')) {
        const door = hitSegment(this.doc.walls.all().filter((w) => w.kind === 'door'), p, cell * 0.35);
        if (door) {
          this.set({ selection: null });
          this.commit(this.doc.walls, door.open ? 'Fechar porta' : 'Abrir porta', [[door.id, { ...door, open: !door.open }]]);
          return;
        }
      }
      // Espaço vazio: começa uma caixa de seleção.
      this.boxDrag = { a: p, b: p, add };
      if (!add) this.set({ selection: null });
      this.refreshOverlay();
      return;
    }
    this.startMoveDrag(p, hit);
  }

  /** Arrastar a partir daqui com Selecionar move alguma coisa? (No toque, se não move, arrasta o mapa.) */
  grabs(p: Point): boolean {
    const { area } = this.state;
    return this.itemAt(p) !== null || (area !== null && insideRect(area.rect, p));
  }

  /** Toque longo: seleciona o que está no ponto, sem começar a arrastar. A seleção em área só fica se o ponto for dela. */
  holdAt(p: Point): 'item' | 'area' | null {
    let hit = this.itemAt(p);
    const { area } = this.state;
    if (area && (hit ? this.activeIds(area, hit.layer).includes(hit.id) : insideRect(area.rect, p))) return 'area';
    if (!hit && this.layerUsable('paths')) {
      const path = topPathAt(this.doc.paths.all(), this.doc.grid.cellSize, p);
      if (path) hit = { layer: 'paths', id: path.id };
    }
    if (!hit) return null;
    this.set({ selection: hit, area: null });
    return 'item';
  }

  /** Começa uma caixa de seleção, mesmo em cima de um item; pointerMove e pointerUp continuam. */
  startBox(p: Point) {
    this.endGestures();
    this.boxDrag = { a: p, b: p, add: false };
    this.set({ selection: null, area: null });
    this.refreshOverlay();
  }

  private labelHit(p: Point): Selection {
    if (!this.layerUsable('labels')) return null;
    const l = this.doc.labels.all().reverse().find((l) => hitLabel(l, this.doc.grid.cellSize, p));
    return l ? { layer: 'labels', id: l.id } : null;
  }

  private startMoveDrag(p: Point, hit: NonNullable<Selection>) {
    this.set({ selection: hit, area: null });
    const item = this.layerOf(hit.layer).get(hit.id)!;
    this.moveDrag = { layer: hit.layer, id: hit.id, dx: item.x - p.x, dy: item.y - p.y, before: item, moved: false };
  }

  private dragSelection(p: Point, free: boolean) {
    const d = this.moveDrag!;
    const layer = this.layerOf(d.layer);
    const item = layer.get(d.id);
    if (!item) return;
    const raw = { x: p.x + d.dx, y: p.y + d.dy };
    const pos = d.layer === 'notes' || d.layer === 'paths' || free ? raw : d.layer === 'tokens' || d.layer === 'links' ? this.snapCellCenter(raw) : this.snapHalf(raw);
    if (pos.x === item.x && pos.y === item.y) return;
    // Fora do mapa os jogadores não veriam o rótulo.
    if (d.layer === 'labels' && !this.doc.grid.worldToCell(pos)) return;
    d.moved = true;
    layer.put(d.id, { ...item, ...pos });
    layer.emit();
  }

  private finishMove() {
    const d = this.moveDrag!;
    this.moveDrag = null;
    if (!d.moved) return;
    const layer = this.layerOf(d.layer);
    const after = layer.get(d.id);
    if (!after) return;
    // O item já está na posição final; o comando guarda o "antes" para desfazer.
    layer.put(d.id, d.before);
    const label = { objects: 'Mover objeto', notes: 'Mover nota', labels: 'Mover rótulo', links: 'Mover passagem', paths: isRiver(d.before as MapPath) ? 'Mover rio' : 'Mover estrada', tokens: 'Mover token' }[d.layer];
    this.commit(layer, label, [[d.id, after]]);
  }

  /**
   * Move o personagem de um jogador (sala online) no mapa que os jogadores veem,
   * respeitando paredes, portas fechadas e névoa. No mapa aberto entra no
   * histórico, então o mestre pode desfazer.
   */
  movePlayerToken(id: string, to: Point, who: string): WalkResult | { ok: false; reason: 'ocupado' | 'mapa' } {
    const doc = this.playerDoc;
    const t = doc.tokens.get(id);
    if (!t?.pc) return { ok: false, reason: 'mapa' };
    const held = doc === this.doc && ((this.moveDrag?.layer === 'tokens' && this.moveDrag.id === id)
      || !!this.groupDrag?.before.some((b) => b.layer === 'tokens' && b.item.id === id));
    if (held) return { ok: false, reason: 'ocupado' };
    const walk = checkWalk(doc, t, to);
    if (!walk.ok || (walk.x === t.x && walk.y === t.y)) return walk;
    const next: Token = { ...t, x: walk.x, y: walk.y };
    if (doc === this.doc) {
      this.commit(doc.tokens, `${who} moveu ${t.name}`, [[id, next]]);
    } else {
      // Mapa que não está aberto não tem histórico: muda direto e avisa quem salva e quem mostra.
      doc.tokens.put(id, next);
      doc.tokens.emit();
      if (this.state.autoReveal) this.visionFogCommand(doc);
      this.set({ campaignVersion: this.state.campaignVersion + 1 });
    }
    return walk;
  }

  // ---- seleção em área
  /** Células (pelo centro) e itens (pelo centro) dentro do retângulo, nas camadas visíveis e destravadas. */
  areaInRect(rect: Rect): AreaSelection {
    const grid = this.doc.grid;
    const inside = (p: Point) => p.x >= rect.x && p.x <= rect.x + rect.width && p.y >= rect.y && p.y <= rect.y + rect.height;
    const cells: Cell[] = [];
    const elevation: Cell[] = [];
    const range = grid.cellRangeInRect(rect);
    const terrainOn = this.terrainUsable, elevOn = this.layerUsable('elevation');
    if (range && (terrainOn || elevOn)) {
      for (let row = range.minRow; row <= range.maxRow; row++) {
        for (let col = range.minCol; col <= range.maxCol; col++) {
          if (!inside(grid.cellToWorld({ col, row }))) continue;
          if (terrainOn) cells.push({ col, row });
          if (elevOn && this.doc.elevation.get(col, row) !== ELEV_ZERO) elevation.push({ col, row });
        }
      }
    }
    const ids = (l: SelectableLayer) => (this.layerUsable(l) ? this.layerOf(l).all().filter(inside).map((i) => i.id) : []);
    // As paredes ficam na borda das células: meia célula de folga pega as que contornam a caixa.
    const m = grid.cellSize / 2 + 0.01;
    const near = (p: Point) => p.x >= rect.x - m && p.x <= rect.x + rect.width + m && p.y >= rect.y - m && p.y <= rect.y + rect.height + m;
    const walls = this.layerUsable('walls') ? this.doc.walls.all().filter((w) => near(w.a) && near(w.b)).map((w) => w.id) : [];
    const map = grid.worldBounds();
    const paths = this.layerUsable('paths') ? this.doc.paths.all().filter((p) => pathInRect(p, grid.cellSize, rect, map)).map((p) => p.id) : [];
    return { rect, cells, elevation, walls, paths, objects: this.doc.objects.all().filter((o) => this.objectUsable(o) && inside(o)).map((o) => o.id), tokens: ids('tokens'), notes: ids('notes'), labels: ids('labels'), links: ids('links') };
  }

  /** Ids de uma camada que a seleção em área considera agora (respeita o filtro). */
  activeIds(area: AreaSelection, layer: SelectableLayer): string[] {
    return this.state.areaFilter[layer] ? area[layer] : [];
  }
  activeCells(area: AreaSelection): Cell[] {
    return this.state.areaFilter.terrain ? area.cells : [];
  }
  activeElevation(area: AreaSelection): Cell[] {
    return this.state.areaFilter.elevation ? area.elevation : [];
  }
  activeWalls(area: AreaSelection): string[] {
    return this.state.areaFilter.walls ? area.walls : [];
  }

  setAreaFilter(kind: AreaKind, on: boolean) {
    this.set({ areaFilter: { ...this.state.areaFilter, [kind]: on } });
  }

  /** Seleciona o mapa inteiro (Ctrl+A). */
  selectAll() {
    this.cancelPaste();
    this.endGestures();
    if (this.state.tool !== 'select') this.setTool('select');
    this.set({ selection: null, area: this.areaInRect(this.doc.grid.worldBounds()) });
  }

  /** Seleciona o retângulo de células entre duas pontas (Shift + setas). */
  selectCells(a: Cell, b: Cell) {
    this.cancelPaste();
    this.endGestures();
    if (this.state.tool !== 'select') this.setTool('select');
    // Um pouco para dentro: no hexágono, o centro das linhas vizinhas cai bem em cima da borda da caixa.
    const { grid } = this.doc;
    const inset = grid.cellSize * 0.02;
    const r = cellsRect(grid, a, b);
    this.set({ selection: null, area: nonEmptyArea(this.areaInRect({ x: r.x + inset, y: r.y + inset, width: r.width - inset * 2, height: r.height - inset * 2 })) });
    this.refreshOverlay();
  }

  private pruneArea(area: AreaSelection): AreaSelection {
    const keep = (l: SelectableLayer) => area[l].filter((id) => !!this.layerOf(l).get(id));
    return {
      ...area,
      elevation: area.elevation.filter((c) => this.doc.elevation.getCell(c) !== ELEV_ZERO),
      walls: area.walls.filter((id) => !!this.doc.walls.get(id)),
      objects: keep('objects'), tokens: keep('tokens'), notes: keep('notes'), labels: keep('labels'), links: keep('links'), paths: keep('paths'),
    };
  }

  private finishBox() {
    const { a, b, add } = this.boxDrag!;
    this.boxDrag = null;
    const rect = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
    // Um clique sem arrastar limpa a seleção.
    if (rect.width < this.doc.grid.cellSize * 0.2 && rect.height < this.doc.grid.cellSize * 0.2) {
      const path = this.layerUsable('paths') ? topPathAt(this.doc.paths.all(), this.doc.grid.cellSize, a) : undefined;
      if (path) this.set({ selection: { layer: 'paths', id: path.id }, area: null });
      else if (!add) this.set({ area: null });
      this.refreshOverlay();
      return;
    }
    let area = this.areaInRect(rect);
    const prev = this.state.area;
    if (add && prev) {
      const merge = (x: string[], y: string[]) => [...new Set([...x, ...y])];
      const mergeCells = (x: Cell[], y: Cell[]) => {
        const seen = new Set(x.map((c) => c.row * this.doc.grid.cols + c.col));
        return [...x, ...y.filter((c) => !seen.has(c.row * this.doc.grid.cols + c.col))];
      };
      const x0 = Math.min(prev.rect.x, rect.x), y0 = Math.min(prev.rect.y, rect.y);
      area = {
        rect: { x: x0, y: y0, width: Math.max(prev.rect.x + prev.rect.width, rect.x + rect.width) - x0, height: Math.max(prev.rect.y + prev.rect.height, rect.y + rect.height) - y0 },
        cells: mergeCells(prev.cells, area.cells), elevation: mergeCells(prev.elevation, area.elevation),
        walls: merge(prev.walls, area.walls),
        objects: merge(prev.objects, area.objects), tokens: merge(prev.tokens, area.tokens),
        notes: merge(prev.notes, area.notes), labels: merge(prev.labels, area.labels), links: merge(prev.links, area.links),
        paths: merge(prev.paths, area.paths),
      };
    }
    this.set({ selection: null, area: nonEmptyArea(area) });
    this.refreshOverlay();
  }

  private startGroupDrag(p: Point, anchor: { layer: SelectableLayer; id: string } | null, area: AreaSelection) {
    const before: { layer: SelectableLayer; item: AreaItem }[] = [];
    for (const l of ITEM_LAYERS) {
      for (const id of this.activeIds(area, l)) {
        const item = this.layerOf(l).get(id);
        if (item) before.push({ layer: l, item });
      }
    }
    const cells = this.activeCells(area);
    const walls = this.activeWalls(area).map((id) => this.doc.walls.get(id)).filter((w): w is WallSegment => !!w);
    this.groupDrag = {
      start: p, anchor, before, walls, rect: area.rect, cells: area.cells, elevation: area.elevation,
      ref: this.doc.grid.worldToCell(p) ?? area.cells[0] ?? { col: 0, row: 0 },
      moveTerrain: cells.length > 0, moveElevation: this.activeElevation(area).length > 0, delta: { x: 0, y: 0 }, moved: false,
    };
  }

  private dragGroup(p: Point) {
    const d = this.groupDrag!;
    const grid = this.doc.grid;
    let dx = p.x - d.start.x, dy = p.y - d.start.y;
    const anchor = d.anchor && d.before.find((b) => b.layer === d.anchor!.layer && b.item.id === d.anchor!.id)?.item;
    if (d.moveTerrain || d.moveElevation || d.walls.length || !anchor) {
      // Terreno, relevo e paredes andam de célula em célula para tudo continuar alinhado.
      // A distância entre dois centros de célula serve para o grid todo, inclusive o hexagonal.
      const from = grid.cellToWorld(d.ref);
      const cell = grid.worldToCell({ x: from.x + dx, y: from.y + dy });
      if (!cell) return;
      const to = grid.cellToWorld(cell);
      dx = to.x - from.x; dy = to.y - from.y;
    } else {
      // O item agarrado encaixa como de costume; os outros andam o mesmo tanto.
      const raw = { x: anchor.x + dx, y: anchor.y + dy };
      const snapped = d.anchor!.layer === 'notes' || d.anchor!.layer === 'paths' ? raw : d.anchor!.layer === 'objects' || d.anchor!.layer === 'labels' ? this.snapHalf(raw) : this.snapCellCenter(raw);
      dx = snapped.x - anchor.x; dy = snapped.y - anchor.y;
    }
    if (dx === d.delta.x && dy === d.delta.y) return;
    d.delta = { x: dx, y: dy };
    const touched = new Set<SelectableLayer>();
    for (const { layer, item } of d.before) {
      const to = { x: item.x + dx, y: item.y + dy };
      // No hexágono o deslocamento não cai sempre num centro: cada token encaixa na sua célula.
      const snapped = layer === 'tokens' && this.doc.grid.kind !== 'square' ? this.snapCellCenter(to) : to;
      this.layerOf(layer).put(item.id, { ...item, ...snapped });
      touched.add(layer);
    }
    touched.forEach((l) => this.layerOf(l).emit());
    for (const w of d.walls) this.doc.walls.put(w.id, { ...w, a: this.shiftVertex(w.a, dx, dy), b: this.shiftVertex(w.b, dx, dy) });
    if (d.walls.length) this.doc.walls.emit();
    d.moved = dx !== 0 || dy !== 0;
    const area = this.state.area;
    if (area) this.set({ area: { ...area, rect: { ...d.rect, x: d.rect.x + dx, y: d.rect.y + dy }, cells: this.shiftCells(d.cells, dx, dy), elevation: this.shiftCells(d.elevation, dx, dy), covered: [], pivot: undefined } });
  }

  private finishGroup() {
    const d = this.groupDrag!;
    this.groupDrag = null;
    if (!d.moved) return;
    const extra: Command[] = [];
    // O lugar de onde o terreno e o relevo saíram recebe o que há em volta.
    if (d.moveTerrain) {
      // Uma camada criada pelo mestre é transparente: o lugar fica vazio, e as células vazias não apagam o destino.
      const { terrain } = this;
      const base = terrain === this.doc.terrain;
      const cells = base ? d.cells : d.cells.filter((c) => terrain.getCell(c) !== EMPTY);
      extra.push(this.moveCells(terrain, cells, d.delta, base ? this.surroundingValue(terrain, cells, EMPTY) : EMPTY));
    }
    if (d.moveElevation) extra.push(this.moveCells(this.doc.elevation, d.elevation, d.delta, this.surroundingValue(this.doc.elevation, d.elevation, ELEV_ZERO)));
    const groups = new Map<SelectableLayer, [string, AreaItem][]>();
    for (const { layer, item } of d.before) {
      const after = this.layerOf(layer).get(item.id)!;
      this.layerOf(layer).put(item.id, item);
      if (!groups.has(layer)) groups.set(layer, []);
      groups.get(layer)!.push([item.id, after]);
    }
    const wallChanges = d.walls.map((w): [string, WallSegment] => {
      const after = this.doc.walls.get(w.id)!;
      this.doc.walls.put(w.id, w);
      return [w.id, after];
    });
    if (this.state.area) {
      const { rect, cells, elevation } = this.state.area;
      extra.push(this.areaMoveCommand({ rect: d.rect, cells: d.cells, elevation: d.elevation }, { rect, cells, elevation }));
    }
    this.commitGroup('Mover seleção', [...groups].map(([l, changes]) => ({ layer: this.layerOf(l), changes })), extra, wallChanges);
    this.markCovered();
  }

  // ---- espelhar e girar
  /** Dá para espelhar ou girar o que está selecionado (ou sendo colado)? */
  get canTransform() { return this.state.placing !== null || this.state.area !== null || this.selectedObject() !== undefined; }

  /** Graus de um passo de giro da área neste mapa. */
  get turnStep() { return turnStep(this.state.placing?.grid ?? this.doc.grid.kind); }

  /**
   * Espelha ou gira o que está sendo colado, a seleção em área (com o filtro
   * dela, no próprio lugar) ou o objeto selecionado. Devolve false se não deu.
   */
  transform(op: TransformOp): boolean {
    if (this.paste && this.state.placing) {
      const { ref } = this.state.placing;
      const at = { x: ref.x + this.paste.delta.x, y: ref.y + this.paste.delta.y };
      this.set({ placing: transformClip(this.state.placing, op, this.doc.grid.cellSize) });
      this.movePaste(at);
      return true;
    }
    this.endGestures();
    if (this.state.area) return this.transformArea(this.state.area, op);
    const o = this.selectedObject();
    if (!o) return false;
    this.commit(this.doc.objects, isFlip(op) ? 'Espelhar objeto' : 'Girar objeto', [[o.id, { ...o, ...turnObject(o, { op, angle: op === 'cw' ? 90 : -90 }) }]]);
    return true;
  }

  private transformArea(area: AreaSelection, op: TransformOp): boolean {
    const { doc } = this;
    const { grid } = doc;
    const items = ITEM_LAYERS.flatMap((layer) => this.activeIds(area, layer).map((id) => ({ layer, item: this.layerOf(layer).get(id)! }))).filter((i) => i.item);
    const walls = this.activeWalls(area).map((id) => doc.walls.get(id)).filter((w): w is WallSegment => !!w);
    const cells = this.activeCells(area);
    const relief = this.activeElevation(area);
    if (!items.length && !walls.length && !cells.length && !relief.length) return false;
    const centers = (list: Cell[]) => list.map((c) => grid.cellToWorld(c));
    const loose = items.filter((i) => i.layer !== 'paths').map((i) => i.item);
    const points = area.cells.length ? centers(area.cells) : [...centers(area.elevation), ...loose, ...walls.map((w) => ({ x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 }))];
    const t = transformInPlace(grid, op, area.rect, points, area.pivot);
    if (!t) {
      this.warn('A seleção não cabe no mapa depois de girar. Escolha uma área menor ou mais longe da borda.');
      return false;
    }
    const label = isFlip(op) ? 'Espelhar seleção' : 'Girar seleção';
    const moved = (list: Cell[]) => list.map((c) => grid.worldToCell(t.map(grid.cellToWorld(c)))).filter((c): c is Cell => c !== null);

    const extra: Command[] = [];
    if (cells.length) {
      const { terrain } = this;
      const base = terrain === doc.terrain;
      extra.push(this.transformCells(terrain, cells, t, EMPTY, base ? this.surroundingValue(terrain, cells, EMPTY) : EMPTY, base, label));
    }
    if (relief.length) {
      // As células planas da caixa trocam de lugar com as altas, senão o morro ficaria nos dois lados.
      const all = area.cells.length ? area.cells : this.areaInRect(area.rect).cells;
      const flat = all.filter((c) => doc.elevation.getCell(c) === ELEV_ZERO);
      const list = [...relief, ...flat];
      extra.push(this.transformCells(doc.elevation, list, t, ELEV_ZERO, this.surroundingValue(doc.elevation, list, ELEV_ZERO), false, label));
    }

    const map = grid.worldBounds();
    const inMap = (p: Point) => ({ x: Math.min(map.width - 0.01, Math.max(0, p.x)), y: Math.min(map.height - 0.01, Math.max(0, p.y)) });
    const groups = new Map<SelectableLayer, [string, AreaItem][]>();
    for (const { layer, item } of items) {
      const next = transformItem(layer, item, t);
      if (layer === 'tokens' && grid.kind === 'hex') Object.assign(next, this.snapCellCenter(next));
      if (layer !== 'paths') Object.assign(next, inMap(next));
      if (!groups.has(layer)) groups.set(layer, []);
      groups.get(layer)!.push([item.id, next]);
    }
    const vertex = (p: Point) => this.shiftVertex(t.map(p), 0, 0);
    const wallChanges = walls.map((w): [string, WallSegment] => [w.id, transformWall(w, vertex, op)]);

    const to: AreaSelection = {
      ...area, rect: transformRect(t, area.rect), cells: moved(area.cells), elevation: moved(area.elevation), covered: [],
      pivot: area.pivot && t.map(area.pivot),
    };
    if (grid.kind === 'hex' && !isFlip(op)) {
      // Uma caixa girada 60° não é mais uma caixa: vale a que envolve o conteúdo.
      to.rect = boundsOf(points.map(t.map), grid.cellSize * 0.4);
      const c = area.rect;
      to.pivot ??= t.map(grid.cellToWorld(nearestCell(grid, { x: c.x + c.width / 2, y: c.y + c.height / 2 })!));
    }
    extra.push(this.areaMoveCommand(area, to));
    this.set({ area: to });
    this.commitGroup(label, [...groups].map(([l, changes]) => ({ layer: this.layerOf(l), changes })), extra, wallChanges);
    this.markCovered();
    return true;
  }

  /**
   * Leva os valores das células para onde a transformação manda. O lugar que
   * ficou vago recebe `fill`. Células com `none` só apagam o destino dentro da
   * própria área, a não ser com `overwrite`.
   */
  private transformCells(layer: TerrainLayer, cells: Cell[], t: Transform, none: number, fill: number, overwrite: boolean, label: string): Command {
    const { grid } = this.doc;
    const cmd = new PaintCommand(layer, label);
    const values = cells.map((c) => layer.getCell(c));
    const key = (c: Cell) => c.row * grid.cols + c.col;
    const inside = new Set(cells.map(key));
    cells.forEach((c, i) => { if (overwrite || values[i] !== none) cmd.paint(c.col, c.row, fill); });
    cells.forEach((c, i) => {
      const to = grid.worldToCell(t.map(grid.cellToWorld(c)));
      if (to && (overwrite || values[i] !== none || inside.has(key(to)))) cmd.paint(to.col, to.row, values[i]);
    });
    cmd.flush();
    return cmd;
  }

  /** Avisa o que já estava no lugar onde a área foi parar e ficou por baixo. */
  private markCovered() {
    const area = this.state.area;
    if (!area) return;
    const under = this.areaInRect(area.rect);
    const { grid } = this.doc;
    // Uma área que não é um retângulo (soma de caixas, ou girada no hexágono) só cobre as células dela.
    const own = new Set(area.cells.map((c) => c.row * grid.cols + c.col));
    const over = (l: SelectableLayer, id: string) => {
      const c = own.size ? grid.worldToCell(this.layerOf(l).get(id)!) : null;
      return !c || own.has(c.row * grid.cols + c.col);
    };
    // Estradas e rios passam por baixo de tudo: não contam como cobertos.
    const covered = ITEM_LAYERS.filter((l) => l !== 'paths')
      .flatMap((l) => under[l].filter((id) => !area[l].includes(id) && over(l, id)).map((id) => ({ layer: l, id })));
    this.set({ area: { ...area, covered } });
  }

  /** Desfazer/refazer uma movimentação também leva a caixa, se ela ainda for a mesma. */
  private areaMoveCommand(from: Pick<AreaSelection, 'rect' | 'cells' | 'elevation' | 'pivot'>, to: Pick<AreaSelection, 'rect' | 'cells' | 'elevation' | 'pivot'>): Command {
    const go = (a: typeof from, b: typeof from) => {
      const area = this.state.area;
      if (area && sameRect(area.rect, a.rect)) this.set({ area: { ...area, rect: b.rect, cells: b.cells, elevation: b.elevation, pivot: b.pivot, covered: [] } });
    };
    return { label: 'Mover caixa', apply: () => go(from, to), revert: () => go(to, from), isEmpty: () => true };
  }

  /** Põe na seleção os itens que ficaram por baixo depois de mover. */
  includeCovered() {
    const area = this.state.area;
    if (!area?.covered?.length) return;
    const next = { ...area, covered: [] as { layer: SelectableLayer; id: string }[] };
    for (const c of area.covered) next[c.layer] = [...next[c.layer], c.id];
    this.set({ area: next });
  }

  /** Valor mais comum nas células vizinhas à área (fora dela); `none` se não houver. No terreno, vazio não conta. */
  private surroundingValue(layer: TerrainLayer, cells: Cell[], none: number): number {
    const grid = this.doc.grid;
    const inside = new Set(cells.map((c) => c.row * grid.cols + c.col));
    const counts = new Map<number, number>();
    for (const c of cells) {
      for (const n of grid.neighbors(c)) {
        if (inside.has(n.row * grid.cols + n.col)) continue;
        const v = layer.getCell(n);
        if (layer === this.doc.terrain && v === EMPTY) continue;
        counts.set(v, (counts.get(v) ?? 0) + 1);
      }
    }
    let best = none, max = 0;
    counts.forEach((n, v) => { if (n > max) { max = n; best = v; } });
    return best;
  }

  /** Leva os valores das células para o lugar novo e preenche o antigo com `fill`. */
  private moveCells(layer: TerrainLayer, cells: Cell[], delta: Point, fill: number): Command {
    const cmd = new PaintCommand(layer, 'Mover seleção');
    const values = cells.map((c) => layer.getCell(c));
    for (const c of cells) cmd.paint(c.col, c.row, fill);
    this.shiftCells(cells, delta.x, delta.y, false).forEach((c, i) => { if (c) cmd.paint(c.col, c.row, values[i]); });
    cmd.flush();
    return cmd;
  }

  /** Canto de célula deslocado, encaixado de novo no vértice exato (sem acumular arredondamento). */
  private shiftVertex(p: Point, dx: number, dy: number): Point {
    const to = { x: p.x + dx, y: p.y + dy };
    const v = snapToVertex(this.doc.grid, to);
    return Math.hypot(v.x - to.x, v.y - to.y) < 0.5 ? v : to;
  }

  /** Células deslocadas por (dx, dy) em pixels; as que saem do mapa somem (ou viram null). */
  private shiftCells(cells: Cell[], dx: number, dy: number, drop?: true): Cell[];
  private shiftCells(cells: Cell[], dx: number, dy: number, drop: false): (Cell | null)[];
  private shiftCells(cells: Cell[], dx: number, dy: number, drop = true) {
    const grid = this.doc.grid;
    const out = cells.map((c) => {
      const w = grid.cellToWorld(c);
      return grid.worldToCell({ x: w.x + dx, y: w.y + dy });
    });
    return drop ? out.filter((c): c is Cell => c !== null) : out;
  }

  /** Apaga tudo o que está ativo na seleção em área, num único passo do histórico. */
  deleteArea() {
    const area = this.state.area;
    if (!area) return;
    const extra: Command[] = [];
    const cells = this.activeCells(area);
    if (cells.length) {
      const cmd = new PaintCommand(this.terrain, 'Apagar seleção');
      for (const c of cells) cmd.paint(c.col, c.row, EMPTY);
      cmd.flush();
      extra.push(cmd);
    }
    const relief = this.activeElevation(area);
    if (relief.length) {
      const cmd = new PaintCommand(this.doc.elevation, 'Apagar seleção');
      for (const c of relief) cmd.paint(c.col, c.row, ELEV_ZERO);
      cmd.flush();
      extra.push(cmd);
    }
    const groups = ITEM_LAYERS.map((l) => ({
      layer: this.layerOf(l), changes: this.activeIds(area, l).map((id) => [id, null] as [string, null]),
    }));
    this.commitGroup('Apagar seleção', groups, extra, this.activeWalls(area).map((id) => [id, null]));
    this.set({ area: null });
  }

  /** Pinta as células selecionadas com o terreno escolhido. */
  fillArea() {
    const area = this.state.area;
    if (!area) return;
    const cmd = new PaintCommand(this.terrain, 'Preencher seleção');
    for (const c of this.activeCells(area)) cmd.paint(c.col, c.row, this.state.terrain);
    cmd.flush();
    this.history.push(cmd);
  }

  /** Cobre ou revela a névoa nas células da área (independe do filtro de terreno). */
  fogArea(hide: boolean) {
    const area = this.state.area;
    if (!area || !this.layerUsable('fog')) return;
    const cmd = new PaintCommand(this.doc.fog, hide ? 'Cobrir seleção com névoa' : 'Revelar seleção');
    for (const c of area.cells) cmd.paint(c.col, c.row, hide ? FOG_HIDDEN : FOG_CLEAR);
    this.doc.fog.flush();
    this.history.push(cmd);
  }

  private commitGroup(label: string, groups: { layer: ItemLayer<AreaItem>; changes: [string, AreaItem | null][] }[], extra: Command[] = [], walls: [string, WallSegment | null][] = []) {
    const parts: Command[] = [...extra];
    let tokens = false;
    let lights = false;
    if (walls.length) {
      const cmd = new ItemsCommand(this.doc.walls, label);
      for (const [id, w] of walls) cmd.set(id, w);
      this.doc.walls.emit();
      parts.push(cmd);
    }
    for (const g of groups) {
      if (!g.changes.length) continue;
      const cmd = new ItemsCommand(g.layer, label);
      for (const [id, item] of g.changes) cmd.set(id, item);
      g.layer.emit();
      parts.push(cmd);
      if ((g.layer as unknown) === this.doc.tokens) tokens = true;
      if ((g.layer as unknown) === this.doc.objects) lights = true;
    }
    // Tokens, paredes e (no escuro) luzes que saem do lugar podem revelar mais da névoa.
    if (tokens || walls.length || (lights && this.doc.ambient.get() === 'escuro')) {
      const fog = this.state.autoReveal ? this.visionFogCommand() : null;
      if (fog) parts.push(fog);
      const ini = this.doc.initiative.get();
      const pruned = pruneEntries(ini, (id) => !!this.doc.tokens.get(id));
      if (pruned !== ini) { const c = new InitiativeCommand(label, this.doc.initiative, ini, pruned); c.apply(); parts.push(c); }
    }
    if (!parts.length) return;
    this.history.push(parts.length > 1 ? new CompositeCommand(label, parts) : parts[0]);
  }

  private layerOf(id: SelectableLayer): ItemLayer<AreaItem> {
    return this.doc[id] as ItemLayer<AreaItem>;
  }

  // ---- copiar, colar e duplicar
  /** O que está selecionado agora (um item ou a área, com o filtro dela), pronto para colar. */
  private clipSelection(): Clip | null {
    this.endGestures();
    const { area, selection } = this.state;
    if (area) {
      return makeClip(this.doc, {
        rect: area.rect, terrain: this.terrain, cells: this.activeCells(area), elevation: this.activeElevation(area), walls: this.activeWalls(area),
        items: ITEM_LAYERS.flatMap((layer) => this.activeIds(area, layer).map((id) => ({ layer, id }))),
      });
    }
    return selection ? makeClip(this.doc, { rect: null, terrain: this.terrain, cells: [], elevation: [], walls: [], items: [selection] }) : null;
  }

  /** Ctrl+C. */
  copySelection(): boolean {
    if (this.paste) return false;
    const clipboard = this.clipSelection();
    if (clipboard) this.set({ clipboard });
    return !!clipboard;
  }

  /** Ctrl+V: mostra o fantasma do que foi copiado, que segue o mouse até um clique soltar. */
  startPaste(): boolean {
    const { clipboard } = this.state;
    if (clipboard) this.startPlacing(clipboard);
    return !!clipboard;
  }

  /** Ctrl+D: uma cópia da seleção já no mouse, sem mexer no que Ctrl+C guardou. */
  duplicateSelection(): boolean {
    if (this.paste) return false;
    const clip = this.clipSelection();
    if (clip) this.startPlacing(clip);
    return !!clip;
  }

  private startPlacing(clip: Clip) {
    const at = this.hoverPoint && this.doc.grid.worldToCell(this.hoverPoint) ? this.hoverPoint : this.viewCenter?.() ?? clip.ref;
    this.cancelPaste();
    this.endGestures();
    this.ruler = null;
    const { tool, selection, area } = this.state;
    this.paste = { delta: { x: 0, y: 0 }, pressed: false, back: { tool, selection, area } };
    this.set({ placing: clip, tool: 'select', selection: null, area: null });
    this.movePaste(at);
  }

  /** Esc: desiste de colar e volta para a ferramenta e a seleção de antes. */
  cancelPaste() {
    if (!this.paste) return;
    const { tool, selection, area } = this.paste.back;
    this.paste = null;
    const alive = selection && this.doc[selection.layer].get(selection.id);
    this.set({ placing: null, tool, selection: alive ? selection : null, area: area && nonEmptyArea(this.pruneArea(area)) });
    this.refreshOverlay();
  }

  private movePaste(p: Point) {
    const d = this.paste!;
    const { ref, rect, items } = this.state.placing!;
    const { grid } = this.doc;
    const cell = nearestCell(grid, p);
    if (cell) {
      const layer = rect ? null : items[0].layer;
      // Um item só encaixa como quando é arrastado; o resto anda de célula em célula.
      const to = layer === 'notes' || layer === 'paths' ? p : layer === 'objects' || layer === 'labels' ? this.snapHalf(p) : grid.cellToWorld(cell);
      d.delta = { x: to.x - ref.x, y: to.y - ref.y };
    }
    this.refreshOverlay();
  }

  /** Setas do teclado: o fantasma anda uma célula. */
  nudgePaste(dir: Point): boolean {
    if (!this.paste || !this.state.placing) return false;
    const { ref } = this.state.placing;
    const { delta } = this.paste;
    const { grid } = this.doc;
    const at = { x: ref.x + delta.x, y: ref.y + delta.y };
    const cell = nearestCell(grid, at);
    const next = cell && { col: cell.col + dir.x, row: cell.row + dir.y };
    if (next && next.col >= 0 && next.row >= 0 && next.col < grid.cols && next.row < grid.rows) this.movePaste(grid.cellToWorld(next));
    return true;
  }

  /** Partes do que está sendo colado que este mapa não aceita agora. */
  pasteBlocked(clip: Clip): { grid: boolean; layers: string[] } {
    const objects = new Map<string, number>();
    for (const { layer, item } of clip.items) if (layer === 'objects') { const s = this.pasteSheet(item as MapObject); objects.set(s, (objects.get(s) ?? 0) + 1); }
    const kinds: [string, number][] = [
      [this.state.activeSheets.terrain, clip.cells.length], ['elevation', clip.elevation.length], ['walls', clip.walls.length],
      ...objects,
      ...ITEM_LAYERS.filter((l) => l !== 'objects').map((l): [string, number] => [l, clip.items.filter((i) => i.layer === l).length]),
    ];
    return {
      grid: clip.grid !== this.doc.grid.kind && clip.cells.length + clip.elevation.length + clip.walls.length > 0,
      layers: kinds.filter(([l, n]) => n && !this.layerUsable(l)).map(([l]) => l),
    };
  }

  /** Camada que recebe um objeto colado: a dele, se existe neste mapa, ou a ativa. */
  private pasteSheet(o: MapObject) {
    return !o.sheet ? 'objects' : this.doc.sheets.get(o.sheet) ? o.sheet : this.state.activeSheets.objects;
  }

  /**
   * Solta o que está sendo colado, num passo só do histórico, e o deixa
   * selecionado. Com `keep`, o fantasma continua para soltar outra cópia.
   * Devolve false se nada coube (fora do mapa ou camadas travadas).
   */
  dropPaste(keep = false): boolean {
    const clip = this.state.placing;
    if (!this.paste || !clip) return false;
    const { doc } = this;
    const { grid } = doc;
    const { x: dx, y: dy } = this.paste.delta;
    const sameGrid = clip.grid === grid.kind;
    const label = 'Colar';

    const paint = (layer: TerrainLayer, id: string, cells: ClipCell[]) => {
      const cmd = new PaintCommand(layer, label);
      const done: Cell[] = [];
      if (sameGrid && this.layerUsable(id)) {
        for (const c of cells) {
          const to = grid.worldToCell({ x: c.x + dx, y: c.y + dy });
          if (to) { cmd.paint(to.col, to.row, c.v); done.push(to); }
        }
        cmd.flush();
      }
      return { cmd, done };
    };
    const terrain = paint(this.terrain, this.state.activeSheets.terrain, clip.cells);
    const elevation = paint(doc.elevation, 'elevation', clip.elevation);

    const map = grid.worldBounds();
    const walls: [string, WallSegment][] = [];
    if (sameGrid && this.layerUsable('walls')) {
      for (const w of clip.walls) {
        const a = this.shiftVertex(w.a, dx, dy), b = this.shiftVertex(w.b, dx, dy);
        if (!insideRect(map, a) || !insideRect(map, b)) continue;
        const id = newId(w.kind === 'door' ? 'd' : 'w');
        walls.push([id, { ...w, id, a, b }]);
      }
    }

    const names = doc.tokens.all().map((t) => t.name);
    const groups = new Map<SelectableLayer, [string, AreaItem][]>();
    for (const { layer, item } of clip.items) {
      const sheet = layer === 'objects' ? this.pasteSheet(item as MapObject) : null;
      if (!this.layerUsable(sheet ?? layer)) continue;
      const to = { x: item.x + dx, y: item.y + dy };
      const next = { ...structuredClone(item), ...to, id: newId(ID_PREFIX[layer]) };
      if (layer === 'paths' ? !pathInRect(next as MapPath, grid.cellSize, map, map) : !grid.worldToCell(to)) continue;
      if (sheet) {
        delete (next as MapObject).sheet;
        Object.assign(next, this.sheetField(sheet));
      }
      if (layer === 'tokens') {
        const t = next as Token;
        if (grid.kind === 'hex' || !sameGrid) Object.assign(t, this.snapCellCenter(to));
        t.name = copyName(t.name, names);
        names.push(t.name);
      } else if (layer === 'links') {
        // Uma passagem não leva ao próprio mapa nem a um que já saiu da campanha.
        const l = next as MapLink;
        if (l.target === doc.id || !this.findMap(l.target)) l.target = '';
      }
      if (!groups.has(layer)) groups.set(layer, []);
      groups.get(layer)!.push([next.id, next]);
    }

    if (!terrain.done.length && !elevation.done.length && !walls.length && !groups.size) return false;

    // As imagens próprias vão junto para o mapa novo (sem uso, elas não entram no arquivo).
    const missing = clip.assets.filter((a) => !doc.assets.get(a.id));
    for (const a of missing) doc.assets.put(a.id, a);
    if (missing.length) doc.assets.emit();

    const ids = (l: SelectableLayer) => (groups.get(l) ?? []).map(([id]) => id);
    let selection: Selection = null;
    let area: AreaSelection | null = null;
    if (clip.rect) {
      area = {
        rect: { ...clip.rect, x: clip.rect.x + dx, y: clip.rect.y + dy }, cells: terrain.done, elevation: elevation.done, walls: walls.map(([id]) => id),
        paths: ids('paths'), objects: ids('objects'), tokens: ids('tokens'), notes: ids('notes'), labels: ids('labels'), links: ids('links'),
      };
    } else {
      const [layer, changes] = [...groups][0];
      selection = { layer, id: changes[0][0] };
    }
    // Desfazer tira também a caixa que ficou em volta da cópia.
    const pastedRect = area?.rect;
    const box: Command = {
      label, isEmpty: () => true, apply: () => {},
      revert: () => { if (pastedRect && this.state.area && sameRect(this.state.area.rect, pastedRect)) this.set({ area: null }); },
    };
    if (!keep) this.paste = null;
    this.commitGroup(label, [...groups].map(([l, changes]) => ({ layer: this.layerOf(l), changes })), [terrain.cmd, elevation.cmd, box], walls);
    if (!keep) this.set({ placing: null, tool: 'select', selection, area });
    this.refreshOverlay();
    return true;
  }

  // ---- estradas e rios
  /** Troca entre estrada e rio, ou o piso da estrada. Com um caminho selecionado, muda ele. */
  setPathStyle(mode: PathMode, roadTerrain = this.state.roadTerrain) {
    const sel = this.selectedPath();
    this.set({ tool: sel ? this.state.tool : 'path', pathMode: mode, roadTerrain });
    const terrain = mode === 'river' ? WATER_ID : roadTerrain;
    if (sel && sel.terrain !== terrain) this.commit(this.doc.paths, 'Mudar piso', [[sel.id, { ...sel, terrain }]]);
  }

  /** Largura no começo e no fim, em células: do caminho selecionado ou dos próximos traços. */
  get pathWidth(): [number, number] {
    const sel = this.selectedPath();
    return sel ? [sel.w0, sel.w1] : this.state.pathWidths[this.state.pathMode];
  }

  setPathWidth(start: number, end: number) {
    const w0 = clampPathWidth(start), w1 = clampPathWidth(end);
    const sel = this.selectedPath();
    if (sel) {
      if (sel.w0 !== w0 || sel.w1 !== w1) this.commit(this.doc.paths, 'Largura', [[sel.id, { ...sel, w0, w1 }]]);
    } else this.set({ pathWidths: { ...this.state.pathWidths, [this.state.pathMode]: [w0, w1] } });
    this.refreshOverlay();
  }

  /** Alarga ou estreita as duas pontas juntas ([ e ]). */
  stepPathWidth(step: 1 | -1) {
    const [a, b] = this.pathWidth;
    this.setPathWidth(a + step * PATH_WIDTH_STEP, b + step * PATH_WIDTH_STEP);
  }

  selectedPath() {
    const sel = this.state.selection;
    return sel?.layer === 'paths' ? this.doc.paths.get(sel.id) ?? null : null;
  }

  private startPath(p: Point, mods: PointerMods) {
    const { pathMode, roadTerrain, pathWidths } = this.state;
    const [w0, w1] = pathWidths[pathMode];
    this.pathDrag = { id: newId('c'), raw: [this.strokePoint(p, mods)], terrain: pathMode === 'river' ? WATER_ID : roadTerrain, w0, w1 };
    this.refreshOverlay();
  }

  /** O traço pode sair um pouco do mapa, para a estrada terminar na borda e não antes dela. */
  private strokePoint(p: Point, mods: PointerMods): StrokePoint {
    const b = this.doc.grid.worldBounds();
    const m = this.doc.grid.cellSize * 3;
    return {
      x: Math.min(b.x + b.width + m, Math.max(b.x - m, p.x)),
      y: Math.min(b.y + b.height + m, Math.max(b.y - m, p.y)),
      p: mods.pressure ? 0.4 + 1.2 * mods.pressure : 1,
    };
  }

  private dragPath(p: Point, mods: PointerMods) {
    const d = this.pathDrag!;
    const next = this.strokePoint(p, mods);
    // Shift: reta do começo até aqui.
    if (mods.shift) d.raw = [d.raw[0], next];
    else d.raw.push(next);
    this.doc.paths.put(d.id, pathFromStroke(d.raw, this.doc.grid.cellSize, d));
    this.doc.paths.emit();
    this.refreshOverlay();
  }

  private finishPath() {
    const { id, raw } = this.pathDrag!;
    this.pathDrag = null;
    const path = this.doc.paths.get(id);
    // O caminho provisório sai para o comando guardar que antes não havia nada.
    this.doc.paths.put(id, null);
    const cell = this.doc.grid.cellSize;
    if (path && raw.some((q) => this.doc.grid.worldToCell(q))) {
      this.set({ selection: null });
      this.commit(this.doc.paths, isRiver(path) ? 'Rio' : 'Estrada', [[id, path]]);
    } else {
      this.doc.paths.emit();
      // Um clique sem arrastar seleciona o que já existe ali, para ajustar.
      const far = raw.some((q) => Math.hypot(q.x - raw[0].x, q.y - raw[0].y) >= cell * MIN_PATH_CELLS);
      const hit = far ? undefined : topPathAt(this.doc.paths.all(), cell, raw[0]);
      this.set({ selection: hit ? { layer: 'paths', id: hit.id } : null });
    }
    this.refreshOverlay();
  }

  private erasePathAt(p: Point) {
    const hit = topPathAt(this.doc.paths.all(), this.doc.grid.cellSize, p);
    if (hit) this.commit(this.doc.paths, isRiver(hit) ? 'Apagar rio' : 'Apagar estrada', [[hit.id, null]]);
    this.refreshOverlay();
  }

  // ---- formas do Pincel e da Borracha
  private dragShape(p: Point, shift: boolean) {
    const d = this.shapeDrag!;
    const { grid } = this.doc;
    const cell = nearestCell(grid, p);
    if (!cell) return;
    const b = shift ? constrainCell(grid, d.shape, d.a, cell) : cell;
    if (sameCell(b, d.b)) return;
    d.b = b;
    this.refreshOverlay();
  }

  private shapeDragCells() {
    const { shape, a, b } = this.shapeDrag!;
    return shapeCells(this.doc.grid, shape, a, b, { fill: this.state.shapeFill, size: this.state.brushSize });
  }

  private finishShape() {
    const { shape, value } = this.shapeDrag!;
    const cells = this.shapeDragCells();
    this.shapeDrag = null;
    const name = { rect: 'Retângulo', ellipse: 'Círculo', line: 'Linha' }[shape];
    const cmd = new PaintCommand(this.terrain, value === EMPTY ? `Apagar ${name.toLowerCase()}` : name);
    for (const c of cells) cmd.paint(c.col, c.row, value);
    cmd.flush();
    this.history.push(cmd);
    this.refreshOverlay();
  }

  // ---- paredes e portas
  /** Shift com a parede reta vira uma sala; nas salas, deixa a caixa quadrada. */
  private dragWallShape(mods: PointerMods): WallShape {
    const { wallShape } = this.state;
    return wallShape === 'line' && mods.shift ? 'rect' : wallShape;
  }

  private wallSegments(start: Point, end: Point, shape: WallShape): [Point, Point][] {
    if (shape === 'rect') return rectangleSegments(start, end);
    const round = shape === 'ellipse' ? roundRoomSegments(this.doc.grid, start, end) : [];
    return round.length ? round : [[start, end]];
  }

  private finishWall() {
    const { start, end, shape } = this.wallDrag!;
    this.wallDrag = null;
    this.refreshOverlay();
    if (samePoint(start, end)) return;
    const segs = this.wallSegments(start, end, shape);
    this.commit(this.doc.walls, { line: 'Parede', rect: 'Sala', ellipse: 'Sala redonda' }[shape], segs.map(([a, b]) => {
      const id = newId('w');
      return [id, { id, a, b, kind: 'wall', ...styleField(this.state.wallStyle) }];
    }));
  }

  private placeDoor(p: Point) {
    const edge = nearestEdge(this.doc.grid, p);
    if (!edge) return;
    const changes: [string, WallSegment | null][] = [];
    let toggledOff = false;
    for (const s of this.doc.walls.all()) {
      const parts = subtractCollinear(s, edge.a, edge.b);
      if (!parts) continue;
      if (s.kind === 'door') {
        // Clicar numa porta existente a transforma de volta em parede.
        toggledOff = true;
        changes.push([s.id, { ...s, kind: 'wall', ...styleField(this.state.wallStyle) }]);
        continue;
      }
      changes.push([s.id, null]);
      for (const [a, b] of parts) {
        const id = newId('w');
        changes.push([id, { id, a, b, kind: 'wall', ...styleField(s.style) }]);
      }
    }
    if (!toggledOff) {
      const id = newId('d');
      changes.push([id, { id, a: edge.a, b: edge.b, kind: 'door' }]);
    }
    this.commit(this.doc.walls, toggledOff ? 'Remover porta' : 'Porta', changes);
  }

  private eraseWallAt(p: Point) {
    const hit = hitSegment(this.doc.walls.all(), p, this.doc.grid.cellSize * 0.3);
    if (hit) this.commit(this.doc.walls, hit.kind === 'door' ? 'Apagar porta' : 'Apagar parede', [[hit.id, null]]);
    this.refreshOverlay();
  }

  // ---- objetos e tokens
  private placeObject(p: Point, free: boolean) {
    const pos = free ? p : this.snapHalf(p);
    const id = newId('o');
    this.commit(this.doc.objects, 'Objeto', [[id, { id, asset: this.state.objectAsset, ...pos, rot: 0, scale: 1, ...this.sheetField() }]]);
  }

  private startScatter(p: Point, erase: boolean) {
    if (!this.scatterAssets.length) return this.warn('Escolha pelo menos um objeto para espalhar.');
    const label = erase ? 'Tirar objetos espalhados' : 'Espalhar objetos';
    this.scatterDrag = { cmd: new ItemsCommand(this.doc.objects, label), changes: new Map(), seen: new Set(), last: p, erase };
    this.scatterTo(p, true);
  }

  private scatterTo(p: Point, first = false) {
    const d = this.scatterDrag!;
    const { grid, objects } = this.doc;
    // Cada célula é sorteada uma vez por traço: passar de novo adensa.
    const key = (c: Cell) => c.row * grid.cols + c.col;
    const cells = strokeCells(grid, d.last, p, this.brushRadius).filter((c) => !d.seen.has(key(c)));
    d.last = p;
    if (!cells.length) return;
    for (const c of cells) d.seen.add(key(c));
    const put = (id: string, o: MapObject | null) => { d.cmd.set(id, o); d.changes.set(id, o); };
    const before = d.changes.size;
    if (d.erase) {
      const mix = new Set(this.scatterAssets);
      for (const o of objects.all()) {
        const c = mix.has(o.asset) && this.sheetIdOf(o) === this.state.activeSheets.objects ? grid.worldToCell(o) : null;
        if (c && d.seen.has(key(c))) put(o.id, null);
      }
    } else {
      for (const o of scatterIn(this.doc, cells, { ...this.state.scatter, assets: this.scatterAssets }, this.scatterRng, first)) {
        const id = newId('o');
        put(id, { id, ...o, ...this.sheetField() });
      }
    }
    if (d.changes.size !== before) objects.emit();
  }

  private finishScatter() {
    const { cmd, changes } = this.scatterDrag!;
    this.scatterDrag = null;
    if (!changes.size) return;
    if (this.doc.ambient.get() !== 'escuro') return this.history.push(cmd);
    // No escuro, uma fonte de luz espalhada (ou tirada) muda o que os personagens veem.
    cmd.revert();
    this.commit(this.doc.objects, cmd.label, [...changes]);
  }

  private placeNote(p: Point) {
    const id = newId('n');
    this.commit(this.doc.notes, 'Nota', [[id, { id, x: p.x, y: p.y, text: '' }]]);
    this.set({ selection: { layer: 'notes', id } });
  }

  /** Ferramenta Rótulo: num rótulo que já existe, seleciona e arrasta; no resto do mapa, cria outro. */
  private labelAt(p: Point, free: boolean) {
    const hit = this.labelHit(p);
    if (hit) return this.startMoveDrag(p, hit);
    if (!this.doc.grid.worldToCell(p)) return;
    const snapped = this.snapHalf(p);
    const pos = free || !this.doc.grid.worldToCell(snapped) ? p : snapped;
    const id = newId('r');
    this.commit(this.doc.labels, 'Rótulo', [[id, { id, x: pos.x, y: pos.y, text: '', size: this.state.labelSize, rot: 0 }]]);
    this.set({ selection: { layer: 'labels', id } });
  }

  private placeLink(p: Point) {
    const cell = this.doc.grid.worldToCell(p);
    if (!cell) return;
    const id = newId('p');
    const other = this.mapList.find((m) => m !== this.doc);
    this.commit(this.doc.links, 'Passagem', [[id, {
      id, ...this.doc.grid.cellToWorld(cell), target: other?.id ?? '', label: other?.options.name ?? '',
    }]]);
    this.set({ selection: { layer: 'links', id } });
  }

  private placeToken(p: Point) {
    const cell = this.doc.grid.worldToCell(p);
    if (!cell) return;
    const pos = this.doc.grid.cellToWorld(cell);
    const id = newId('t');
    const used = this.doc.tokens.all().map((t) => t.name);
    const tpl = tokenTemplate(this.state.tokenTemplate ?? undefined);
    const own = this.state.customToken;
    if (own) {
      const token: Token = {
        id, ...pos, name: nextTemplateName(own.name, used), size: own.size, color: own.color,
        ...(own.template ? { template: own.template } : {}),
        ...(own.art ? { art: this.tokenImage(own.name, own.art) } : {}),
        sheet: structuredClone(own.sheet),
        ...(own.kind === 'pc' ? { pc: true, vision: own.vision ?? DEFAULT_VISION, ...(own.darkvision ? { darkvision: own.darkvision } : {}) } : {}),
      };
      this.commit(this.doc.tokens, `Token: ${own.name}`, [[id, token]]);
      this.set({ selection: { layer: 'tokens', id } });
      return;
    }
    const token: Token = tpl
      ? {
        id, ...pos, name: nextTemplateName(tpl.name, used), size: tpl.size, color: tpl.color,
        template: tpl.key, sheet: structuredClone(tpl.sheet),
        ...(tpl.kind === 'pc' ? { pc: true, vision: DEFAULT_VISION } : {}),
      }
      : { id, name: nextTokenName(used), ...pos, size: 1, color: this.state.tokenColor };
    this.commit(this.doc.tokens, tpl ? `Token: ${tpl.name}` : 'Token', [[id, token]]);
    this.set({ selection: { layer: 'tokens', id } });
  }

  /** Id da imagem de token no mapa, guardando-a só na primeira vez. */
  private tokenImage(name: string, data: string) {
    const found = this.doc.assets.all().find((a) => a.token && a.data === data);
    if (found) return found.key;
    const key = newId(CUSTOM_ASSET_PREFIX);
    this.doc.assets.put(key, { id: key, key, name: name.slice(0, 40), w: 1, h: 1, data, token: true });
    this.doc.assets.emit();
    return key;
  }

  private snapHalf(p: Point): Point {
    const grid = this.doc.grid;
    if (grid.kind === 'hex') return this.snapCellCenter(p);
    const h = grid.cellSize / 2;
    return { x: Math.round(p.x / h) * h, y: Math.round(p.y / h) * h };
  }

  private snapCellCenter(p: Point): Point {
    const cell = this.doc.grid.worldToCell(p);
    return cell ? this.doc.grid.cellToWorld(cell) : p;
  }

  private commit<T extends { id: string }>(layer: ItemLayer<T>, label: string, changes: [string, T | null][]) {
    const cmd = new ItemsCommand(layer, label);
    for (const [id, item] of changes) cmd.set(id, item);
    layer.emit();
    // Mexer em tokens ou paredes (ex.: abrir uma porta) pode revelar mais da névoa; no escuro, acender uma tocha também.
    const affectsSight = (layer as unknown) === this.doc.tokens || (layer as unknown) === this.doc.walls
      || ((layer as unknown) === this.doc.objects && this.doc.ambient.get() === 'escuro');
    const fog = affectsSight && this.state.autoReveal && !cmd.isEmpty() ? this.visionFogCommand() : null;
    // Token apagado sai da iniciativa no mesmo passo do histórico.
    const ini = this.doc.initiative.get();
    const pruned = (layer as unknown) === this.doc.tokens ? pruneEntries(ini, (id) => !!this.doc.tokens.get(id)) : ini;
    const iniCmd = pruned !== ini ? new InitiativeCommand(label, this.doc.initiative, ini, pruned) : null;
    iniCmd?.apply();
    const parts = [cmd, ...(fog ? [fog] : []), ...(iniCmd ? [iniCmd] : [])];
    this.history.push(parts.length > 1 ? new CompositeCommand(label, parts) : cmd);
  }

  private refreshOverlay() {
    const { tool } = this.state;
    const grid = this.doc.grid;
    let wallPreview: Overlay['wallPreview'] = null;
    let size: Overlay['size'] = null;
    let doorPreview: Overlay['doorPreview'] = null;
    let eraseTarget: Overlay['eraseTarget'] = null;
    const editable = this.toolLayerEditable;
    if (this.wallDrag) {
      const { start, end, shape } = this.wallDrag;
      wallPreview = { segments: this.wallSegments(start, end, shape), snap: end };
      const w = Math.abs(end.x - start.x) / grid.cellSize, h = Math.abs(end.y - start.y) / grid.cellSize;
      if (shape !== 'line' && grid.kind === 'square' && w && h) size = { text: `${w} × ${h} células`, at: { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y) } };
    } else if (this.hoverPoint && editable && (tool === 'wall' || tool === 'door')) {
      if (this.hoverAlt) eraseTarget = hitSegment(this.doc.walls.all(), this.hoverPoint, grid.cellSize * 0.3);
      else if (tool === 'wall') wallPreview = { segments: [], snap: snapToVertex(grid, this.hoverPoint) };
      else doorPreview = nearestEdge(grid, this.hoverPoint);
    }
    let pathPreview: Overlay['pathPreview'] = null;
    let erasePath: Overlay['erasePath'] = null;
    if (this.hoverPoint && editable && tool === 'path' && !this.pathDrag) {
      if (this.hoverAlt) erasePath = topPathAt(this.doc.paths.all(), grid.cellSize, this.hoverPoint) ?? null;
      else pathPreview = { center: this.hoverPoint, radius: (this.state.pathWidths[this.state.pathMode][0] * grid.cellSize) / 2 };
    }
    let marquee: AreaSelection | null = null;
    if (this.boxDrag) {
      const { a, b } = this.boxDrag;
      marquee = this.areaInRect({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });
    }
    let shape: Overlay['shape'] = null;
    if (this.shapeDrag) {
      const { shape: kind, a, b, value } = this.shapeDrag;
      const rect = cellsRect(grid, a, b);
      shape = { cells: this.shapeDragCells(), rect, kind, erase: value === EMPTY };
      const w = Math.abs(a.col - b.col) + 1, h = Math.abs(a.row - b.row) + 1;
      const long = Math.round(grid.kind === 'square' ? Math.max(w, h) : grid.distance(a, b) + 1);
      size = { text: kind === 'line' ? `${long} ${long === 1 ? 'célula' : 'células'}` : `${w} × ${h} células`, at: { x: rect.x, y: rect.y } };
    }
    const ghost = this.paste && this.state.placing ? { clip: this.state.placing, delta: this.paste.delta } : null;
    this.overlay = { wallPreview, doorPreview, eraseTarget, pathPreview, erasePath, ruler: this.ruler, marquee, shape, size, ghost };
    this.overlayListeners.forEach((fn) => fn());
  }

  private endGestures() {
    if (this.paste) { this.paste.pressed = false; return; }
    if (this.stroke || this.scatterDrag || this.shapeDrag || this.pathDrag || this.wallDrag || this.moveDrag || this.rulerDrag || this.boxDrag || this.groupDrag) this.pointerUp();
  }

  /** Desiste do gesto em andamento e deixa o mapa como estava antes dele (ex.: o segundo dedo começou uma pinça). */
  cancelGesture() {
    if (this.paste) { this.paste.pressed = false; return; }
    this.stroke?.cmd.revert();
    this.scatterDrag?.cmd.revert();
    this.scatterDrag = null;
    if (this.pathDrag) {
      this.doc.paths.put(this.pathDrag.id, null);
      this.doc.paths.emit();
    }
    if (this.moveDrag?.moved) {
      const layer = this.layerOf(this.moveDrag.layer);
      layer.put(this.moveDrag.id, this.moveDrag.before);
      layer.emit();
    }
    if (this.groupDrag?.moved) {
      const { before, walls, rect, cells, elevation } = this.groupDrag;
      for (const { layer, item } of before) this.layerOf(layer).put(item.id, item);
      new Set(before.map((b) => b.layer)).forEach((l) => this.layerOf(l).emit());
      for (const w of walls) this.doc.walls.put(w.id, w);
      if (walls.length) this.doc.walls.emit();
      if (this.state.area) this.set({ area: { ...this.state.area, rect, cells, elevation } });
    }
    if (this.rulerDrag) this.ruler = null;
    this.stroke = this.pathDrag = this.moveDrag = this.groupDrag = this.rulerDrag = this.shapeDrag = this.wallDrag = this.boxDrag = null;
    this.refreshOverlay();
  }

  private paintSegment(a: Point, b: Point) {
    const s = this.stroke;
    if (!s) return;
    if (s.elev) {
      this.paintElevation(s.cmd, s.elev, a, b);
      s.cmd.flush();
      return;
    }
    for (const c of strokeCells(this.doc.grid, a, b, this.brushRadius)) s.cmd.paint(c.col, c.row, s.value);
    s.cmd.flush();
  }


  /**
   * Relevo: cada célula sobe/baixa uma vez por traço, pelo maior valor que o
   * pincel já passou nela (forte no centro, suave na borda).
   */
  private paintElevation(cmd: PaintCommand, e: { mode: ElevMode; amounts: Map<number, number>; target: number }, a: Point, b: Point) {
    const grid = this.doc.grid;
    const layer = this.doc.elevation;
    const radius = this.brushRadius;
    for (const c of strokeCells(grid, a, b, radius)) {
      const idx = c.row * layer.cols + c.col;
      if (e.mode === 'flatten') { cmd.paint(c.col, c.row, e.target); continue; }
      if (e.mode === 'smooth') { cmd.paint(c.col, c.row, smoothedLevel(grid, layer, c) + ELEV_ZERO); continue; }
      const amount = brushAmount(this.state.elevStrength, distanceToStroke(grid, c, a, b), radius);
      if (amount <= (e.amounts.get(idx) ?? 0)) continue;
      e.amounts.set(idx, amount);
      const orig = cmd.before(c.col, c.row) - ELEV_ZERO;
      cmd.paint(c.col, c.row, clampLevel(orig + (e.mode === 'raise' ? amount : -amount)) + ELEV_ZERO);
    }
  }
}

/** "Goblin", depois "Goblin 2", "Goblin 3"... */
export function nextTemplateName(base: string, used: string[]) {
  const set = new Set(used);
  if (!set.has(base)) return base;
  for (let i = 2; ; i++) if (!set.has(`${base} ${i}`)) return `${base} ${i}`;
}

/** Nome para a cópia de um token: "Goblin 2" vira "Goblin 3", "B" vira a próxima letra livre. */
export function copyName(name: string, used: string[]) {
  if (!used.includes(name)) return name;
  if (/^[A-Z]\d*$/.test(name)) return nextTokenName(used);
  return nextTemplateName(name.replace(/ \d+$/, ''), used);
}

/** Próximo nome livre: A, B, C... Z, depois A2, B2... */
export function nextTokenName(used: string[]) {
  const set = new Set(used);
  for (let round = 1; ; round++) {
    for (let i = 0; i < 26; i++) {
      const name = String.fromCharCode(65 + i) + (round > 1 ? round : '');
      if (!set.has(name)) return name;
    }
  }
}

/** Células livres (sem token) mais perto de um ponto, para os personagens que chegam por uma passagem. */
function freeCellsAround(doc: MapDocument, p: Point, count: number): Point[] {
  const grid = doc.grid;
  const start = grid.worldToCell(p) ?? { col: Math.floor(grid.cols / 2), row: Math.floor(grid.rows / 2) };
  const taken = new Set(doc.tokens.all().map((t) => {
    const c = grid.worldToCell(t);
    return c ? `${c.col},${c.row}` : '';
  }));
  const out: Point[] = [];
  const seen = new Set<string>();
  for (let r = 0; r <= 6 && out.length < count; r++) {
    const ring = grid.cellsInRadius(start, r)
      .map((c) => ({ c, d: Math.hypot(c.col - start.col, c.row - start.row) }))
      .sort((a, b) => a.d - b.d);
    for (const { c } of ring) {
      const k = `${c.col},${c.row}`;
      if (seen.has(k)) continue;
      seen.add(k);
      // A célula da passagem fica livre para não esconder o marcador.
      if (taken.has(k) || (c.col === start.col && c.row === start.row)) continue;
      out.push(grid.cellToWorld(c));
      if (out.length >= count) break;
    }
  }
  return out;
}

function insideRect(r: Rect, p: Point) {
  return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height;
}

function sameRect(a: Rect, b: Rect) {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

function nonEmptyArea(a: AreaSelection): AreaSelection | null {
  return a.cells.length || a.elevation.length || a.walls.length || a.objects.length || a.tokens.length || a.notes.length || a.labels.length || a.links.length || a.paths.length ? a : null;
}
