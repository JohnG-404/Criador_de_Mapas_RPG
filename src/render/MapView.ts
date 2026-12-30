import { Application, Container, Graphics, ImageSource, Rectangle, Sprite, Text, Texture } from 'pixi.js';
import { getA11y, reducedMotion, subscribeA11y } from '../ui/a11y/settings';
import { Camera } from '../core/camera/Camera';
import type { MapDocument } from '../core/doc/MapDocument';
import { objectAsset, type MapObject, type Token } from '../core/doc/objects';
import { terrainById } from '../core/doc/terrain';
import type { Clip } from '../editor/clipboard';
import { labelCorners, type MapLabel } from '../core/doc/labels';
import { pathShape, type MapPath } from '../core/doc/paths';
import { sameCell, type Cell, type CellRange, type Point } from '../core/grid/GridSystem';
import type { AreaSelection, Editor, LayerStates, MapMark, ToolId } from '../editor/Editor';
import { playerColor } from '../table/rolls';
import { ContentRenderer } from './ContentRenderer';
import { FogRenderer } from './FogRenderer';
import { LightRenderer } from './LightRenderer';
import { effectsClock, EFFECTS_FRAME_MS, effectsTime, STILL_TIME_S } from './effectsShader';
import { GlowRenderer } from './GlowRenderer';
import { WeatherRenderer } from './WeatherRenderer';
import { ElevationRenderer } from './ElevationRenderer';
import { TerrainRenderer } from './TerrainRenderer';
import { theme } from './theme';
import { KeyCursor } from '../editor/KeyCursor';
import { drawEffectArea } from './drawEffectArea';
import { MAX_EXPORT_SIDE } from '../core/export/area';
import { shownToPlayers } from '../core/doc/playerSight';
import { describeArea } from '../core/tools/areaHits';
import type { AreaShape } from '../core/tools/effectArea';
import { GM_MARK } from '../online/marks';

/** Mestre edita e vê a névoa translúcida; jogador só olha, com a névoa opaca. */
export type ViewMode = 'gm' | 'player';

export interface MapViewEvents {
  onHoverCell?: (cell: Cell | null) => void;
  onZoomChange?: (zoom: number) => void;
  onReady?: () => void;
  /** Texto para o leitor de tela (cursor do teclado). */
  onAnnounce?: (text: string) => void;
  /** Toque longo no editor: abre o menu do que está ali (posição na janela). null fecha. */
  onHoldMenu?: (menu: HoldMenu | null) => void;
}

export interface HoldMenu {
  x: number;
  y: number;
  /** Ponto do mapa sob o dedo. */
  at: Point;
  target: 'item' | 'area' | null;
}

/** Quem move o personagem do jogador na tela dele (ver PlayerSeat). */
export interface TokenMover {
  hit(p: Point, slack?: number): boolean;
  grab(p: Point, slack?: number): boolean;
  dragTo(p: Point): void;
  drop(): void;
  cancelDrag(): void;
  step(dir: Point): boolean;
}

/** Apontar e medir na tela do jogador (ver PlayerMarker). */
export interface MapMarker {
  readonly mode: 'mover' | 'apontar' | 'medir';
  ping(p: Point): void;
  start(p: Point): boolean;
  dragTo(p: Point): void;
  drop(): void;
  cancel(): void;
}

/** Até quantos px o dedo pode escorregar e ainda ser um toque. */
const TAP_SLOP_PX = 8;
/** Tempo parado (ms) para o toque virar toque longo. */
const HOLD_MS = 450;
/** Segundo dedo até este tempo (ms) depois de a ferramenta começar: era uma pinça, e o começo do traço é desfeito. */
const PINCH_GRACE_MS = 400;
/** Raio mínimo (px na tela) para pegar o próprio token com o dedo. */
const TOUCH_RADIUS_PX = 24;
/** Tamanho mínimo da célula na tela (px) ao ir até o próprio personagem. */
const COMFORT_CELL_PX = 40;

/** Abaixo deste tamanho de célula na tela (px), as linhas finas do grid somem. */
const MIN_CELL_SCREEN_PX = 6;
/** A cada quantas células desenha uma linha mais forte (só no grid quadrado). */
const MAJOR_EVERY = 10;
const ZOOM_STEP = 1.2;
/** Quanto cada seta move o mapa (px na tela). */
const PAN_STEP = 64;

/** Névoa, luz e brilhos como os jogadores veem, para as imagens feitas para eles. */
export interface PlayerLook { fog: FogRenderer; light: LightRenderer; glows: GlowRenderer }

interface RegionOptions {
  grid: boolean;
  tokens: boolean;
  content?: boolean;
  relief?: boolean;
  light?: boolean;
  effects?: boolean;
  /** Desenha o que os jogadores veem (ver playerLook). */
  players?: PlayerLook;
}

/** Pipeta (ponta no canto de baixo à esquerda), com contorno claro para aparecer em qualquer terreno. */
const EYEDROPPER_PATH = 'M2 22l1-4L13 8l3 3L6 21zM12 5l7 7M15 8l3-4a2 2 0 0 1 3 3l-4 3';
const EYEDROPPER_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${EYEDROPPER_PATH}" stroke="#fff" stroke-width="4"/><path d="${EYEDROPPER_PATH}" stroke="#111" stroke-width="1.8"/></svg>`)}") 2 22, crosshair`;

type Drag =
  | { kind: 'pan'; pointerId: number; last: Point }
  /** `since`: hora do toque ou clique (timeStamp), não de quando o app o atendeu. */
  | { kind: 'tool'; pointerId: number; since: number }
  /** Dedo no editor que ainda não andou: pode virar toque, traço, pinça ou toque longo. */
  | { kind: 'press'; pointerId: number; start: Point }
  /** Toque longo: soltar deixa o menu aberto, arrastar faz uma seleção em área. */
  | { kind: 'hold'; pointerId: number; start: Point }
  | { kind: 'token'; pointerId: number }
  /** Apontar: vira 'pan' se o dedo andar. */
  | { kind: 'tap'; pointerId: number; start: Point }
  | { kind: 'measure'; pointerId: number }
  | { kind: 'pinch'; pointerId: number; a: Point; b: Point; other: number };

/**
 * Visualização 2D do mapa com PixiJS. Lê o documento e a câmera; as edições
 * passam pelo Editor (que é quem altera o documento).
 */
export class MapView {
  readonly app = new Application();
  readonly camera = new Camera();
  /** Só na tela do jogador, na sala online. */
  mover: TokenMover | null = null;
  marker: MapMarker | null = null;
  private world = new Container();
  private mapLayer = new Graphics();
  private terrain: TerrainRenderer | null = null;
  private terrainHolder = new Container();
  /** Imagem de fundo do mapa importado, embaixo do terreno. */
  private background: Sprite | null = null;
  /** A janela do jogador recria o mapa a cada edição: a imagem fica pronta para não piscar. */
  private backgroundTexture: { data: string; texture: Texture } | null = null;
  private elevation: ElevationRenderer | null = null;
  private elevationHolder = new Container();
  private gridLayer = new Graphics();
  private hoverLayer = new Graphics();
  private contentHolder = new Container();
  private content: ContentRenderer | null = null;
  private fog: FogRenderer | null = null;
  private fogHolder = new Container();
  private light: LightRenderer | null = null;
  private lightHolder = new Container();
  private weather: WeatherRenderer | null = null;
  private weatherHolder = new Container();
  private glows: GlowRenderer | null = null;
  private glowHolder = new Container();
  /** Para os efeitos animados (ex.: a vista 3D está na frente do mapa). */
  effectsPaused = false;
  private nextEffectsFrame = 0;
  private lastFrame = 0;
  /** Quanto o desenho atrasa a tela (ms, média): em máquinas lentas os efeitos usam menos quadros. */
  private lag = 0;
  private drewEffects = false;
  private notesHolder = new Container();
  private rulerLabel = new Text({
    text: '',
    resolution: 3,
    style: { fontFamily: 'system-ui, sans-serif', fontWeight: '700', fontSize: 14, fill: 0x1b1e26 },
  });
  private rulerBg = new Graphics();
  private areaLabel = new Text({
    text: '',
    resolution: 3,
    style: { fontFamily: 'system-ui, sans-serif', fontWeight: '700', fontSize: 13, fill: 0x0b1620 },
  });
  private fittedSize = '';
  /** Câmera logo depois de enquadrar o mapa inteiro: se ninguém mexeu nela, o mapa se enquadra de novo ao mudar de tamanho. */
  private fitted: { x: number; y: number; zoom: number } | null = null;
  private overlayLayer = new Graphics();
  /** Fantasma do que está sendo colado: desenhado uma vez, só anda com o mouse. */
  private ghost: { clip: Clip; root: Container } | null = null;
  private ghostHolder = new Container();
  /** Pontos e réguas dos jogadores da sala online. */
  private marksLayer = new Container();
  private marksShape = new Graphics();
  private markLabels: Text[] = [];
  /** Tela do jogador: tokens que ele pode ver no mapa atual. */
  private sight: { doc: MapDocument; shown: (t: Token) => boolean } | null = null;
  private layers: LayerStates | null = null;
  /** Terreno das camadas criadas pelo mestre, por cima do básico. */
  private sheetTerrains = new Map<string, TerrainRenderer>();
  private offSheets: (() => void) | null = null;
  private lastPointer: Point | null = null;
  private lastClient: Point = { x: 0, y: 0 };
  private altDown = false;
  private hoverCell: Cell | null = null;
  private dirty = true;
  private gridCache: (CellRange & { zoom: number; showGrid: boolean }) | null = null;
  private mapCacheZoom = 0;
  private drag: Drag | null = null;
  /** O gesto atual é de dedo (caneta e mouse não viram pinça). */
  private dragTouch = false;
  private holdTimer = 0;
  /** Último ponto da tela tocado fora do arrasto do mapa (início da pinça). */
  private tokenTouch: Point = { x: 0, y: 0 };
  private spaceDown = false;
  private destroyed = false;
  /** Cursor movido pelas setas quando o mapa tem o foco (só no editor). */
  private keyCursor: KeyCursor;
  private lastTool: ToolId | null = null;
  private rafId = 0;
  private cleanup: Array<() => void> = [];
  private doc: MapDocument;
  private docVersion: number;
  private showGrid: boolean;

  constructor(
    private editor: Editor,
    private events: MapViewEvents = {},
    readonly mode: ViewMode = 'gm',
  ) {
    this.doc = editor.doc;
    this.docVersion = editor.getState().docVersion;
    this.showGrid = editor.getState().showGrid;
    this.keyCursor = new KeyCursor(editor, () => this.onKeyCursor(), (text) => events.onAnnounce?.(text));
    if (mode === 'gm') {
      editor.viewCenter = () => {
        const v = this.camera.visibleWorldRect();
        return { x: v.x + v.width / 2, y: v.y + v.height / 2 };
      };
    }
  }

  async mount(host: HTMLElement) {
    await this.app.init({
      // O shader de terreno é GLSL; WebGL roda em todos os navegadores atuais.
      preference: 'webgl',
      background: theme.background,
      resizeTo: host,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }
    host.appendChild(this.app.canvas);
    const canvas = this.app.canvas;
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    // iPad e iPhone: segurar o dedo não abre a lupa nem marca texto.
    canvas.style.userSelect = 'none';
    canvas.style.setProperty('-webkit-user-select', 'none');
    canvas.style.setProperty('-webkit-touch-callout', 'none');
    canvas.tabIndex = 0;
    canvas.setAttribute('aria-label', 'Área do mapa');
    canvas.dataset.testid = 'map-canvas';
    if (this.mode === 'gm') {
      // Sem isto, o leitor de tela fica com as setas para ele.
      canvas.setAttribute('role', 'application');
      canvas.setAttribute('aria-roledescription', 'mapa');
      canvas.setAttribute('aria-description', 'Setas andam pelas células, Enter usa a ferramenta, Shift com setas seleciona, Tab sai do mapa.');
    }

    this.world.addChild(this.mapLayer, this.terrainHolder, this.elevationHolder, this.gridLayer, this.contentHolder, this.weatherHolder, this.lightHolder, this.glowHolder, this.fogHolder, this.notesHolder, this.ghostHolder, this.hoverLayer, this.overlayLayer, this.areaLabel, this.rulerBg, this.rulerLabel, this.marksLayer);
    this.marksLayer.addChild(this.marksShape);
    this.areaLabel.visible = false;
    this.rulerLabel.anchor.set(0.5);
    this.rulerLabel.visible = false;
    this.notesHolder.visible = this.mode === 'gm';
    this.app.stage.addChild(this.world);
    this.camera.setViewSize(this.app.screen.width, this.app.screen.height);
    this.bindInput();
    // O resizeTo do PixiJS só escuta a janela; recolher um painel muda a área do mapa sem mexer nela.
    const resize = new ResizeObserver(() => {
      const { width, height } = this.app.screen;
      if (host.clientWidth !== width || host.clientHeight !== height) this.app.resize();
    });
    resize.observe(host);
    this.cleanup.push(() => resize.disconnect());

    // Mudanças de estado do editor (grid visível, ferramenta, mapa novo).
    this.cleanup.push(this.editor.subscribe(() => this.onEditorState()));
    this.cleanup.push(this.editor.history.onChange(() => this.invalidate()));
    this.cleanup.push(this.editor.onOverlay(() => this.invalidate()));
    this.cleanup.push(subscribeA11y(() => this.invalidate()));

    await this.loadDocument();
    this.app.stop();
    const loop = (now: number) => {
      if (this.destroyed) return;
      this.renderIfDirty(now);
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
    this.cleanup.push(() => cancelAnimationFrame(this.rafId));
    canvas.dataset.ready = 'true';
    this.events.onReady?.();
  }

  destroy() {
    this.destroyed = true;
    window.clearTimeout(this.holdTimer);
    this.cleanup.forEach((fn) => fn());
    this.cleanup = [];
    this.offSheets?.();
    this.clearSheetTerrains();
    this.terrain?.destroy();
    this.content?.destroy();
    this.fog?.destroy();
    this.light?.destroy();
    this.weather?.destroy();
    this.glows?.destroy();
    this.elevation?.destroy();
    if ((this.app as unknown as { renderer?: unknown }).renderer) this.app.destroy(true, { children: true });
  }

  fitToMap() {
    this.camera.fit(this.doc.grid.worldBounds());
    this.afterCameraChange();
    const { x, y, zoom } = this.camera;
    this.fitted = { x, y, zoom };
  }

  zoomBy(factor: number) {
    this.camera.zoomAt({ x: this.camera.viewWidth / 2, y: this.camera.viewHeight / 2 }, factor);
    this.afterCameraChange();
  }

  /** Centraliza a câmera num ponto do mundo, sem mudar o zoom (ex.: token da vez). */
  centerOn(p: { x: number; y: number }) {
    const r = this.camera.visibleWorldRect();
    this.camera.x = p.x - r.width / 2;
    this.camera.y = p.y - r.height / 2;
    this.afterCameraChange();
  }

  /** Vai até o personagem, aproximando se as células estiverem pequenas demais para mover com o dedo. */
  goToToken(p: Point) {
    const cell = this.doc.grid.cellSize * this.camera.zoom;
    if (cell < COMFORT_CELL_PX) this.zoomBy(COMFORT_CELL_PX / cell);
    this.centerOn(p);
  }

  /** Centraliza só se o ponto estiver perto da borda da tela ou fora dela. */
  keepInView(p: Point) {
    const r = this.camera.visibleWorldRect();
    const mx = r.width * 0.12, my = r.height * 0.12;
    if (p.x < r.x + mx || p.x > r.x + r.width - mx || p.y < r.y + my || p.y > r.y + r.height - my) this.centerOn(p);
  }

  /** Área do mundo visível agora (para mandar aos jogadores). */
  visibleRect() { return this.camera.visibleWorldRect(); }

  /** Enquadra uma área (vinda do mestre). */
  showRect(rect: { x: number; y: number; width: number; height: number }) {
    this.camera.fit(rect, 0);
    this.afterCameraChange();
  }

  zoomIn() { this.zoomBy(ZOOM_STEP); }
  zoomOut() { this.zoomBy(1 / ZOOM_STEP); }

  /** Ferramentas só no modo mestre; o jogador só move e aproxima o mapa. */
  private get toolEdits() { return this.mode === 'gm' && this.editor.toolEdits; }

  /** Prepara a visão dos jogadores para renderRegion. Quem pede destrói com dropPlayerLook. */
  playerLook(): PlayerLook {
    const fog = new FogRenderer(this.doc, 'player');
    fog.buildAll();
    return { fog, light: new LightRenderer(this.doc, 'player'), glows: new GlowRenderer(this.doc, true) };
  }

  dropPlayerLook(look: PlayerLook) {
    look.fog.destroy();
    look.light.destroy();
    look.glows.destroy();
  }

  /** Imagem só do chão (terreno e grid), no máximo `maxSide` px no lado maior: textura da vista 3D. */
  renderGround(grid: boolean, maxSide = 4096): HTMLCanvasElement {
    const b = this.doc.grid.worldBounds();
    const scale = Math.min(2, maxSide / b.width, maxSide / b.height);
    return this.renderRegion(b, scale, { grid, tokens: false, content: false, relief: false });
  }

  /** Mapa de luz do mapa inteiro para a vista 3D (null no mapa claro). */
  renderLightmap(doc: MapDocument, maxSide = 2048): HTMLCanvasElement | null {
    if (doc.ambient.get() === 'claro') return null;
    const b = doc.grid.worldBounds();
    const light = new LightRenderer(doc, 'gm');
    try {
      light.update();
      return this.app.renderer.extract.canvas({
        target: light.takeLightmap(),
        frame: new Rectangle(b.x, b.y, b.width, b.height),
        resolution: Math.min(1, maxSide / b.width, maxSide / b.height),
      }) as HTMLCanvasElement;
    } finally {
      light.destroy();
    }
  }

  /** Miniatura do mapa aberto (chão, paredes e objetos), em data URL, para a lista de mapas da campanha. */
  renderThumbnail(maxSide = 160): string | null {
    const b = this.doc.grid.worldBounds();
    if (!b.width || !b.height) return null;
    try {
      const canvas = this.renderRegion(b, Math.min(1, maxSide / b.width, maxSide / b.height), { grid: false, tokens: false });
      return canvas.toDataURL('image/webp', 0.7);
    } catch {
      return null;
    }
  }

  /** Maior escala de exportação possível para o mapa inteiro, sem passar do limite. */
  maxExportScale(wanted: number) {
    const b = this.doc.grid.worldBounds();
    return Math.min(wanted, MAX_EXPORT_SIDE / b.width, MAX_EXPORT_SIDE / b.height);
  }

  /**
   * Desenha um trecho do mundo numa imagem, sem névoa, notas, prévias e
   * seleção (a luz e a escuridão só entram com `light`; clima e brilhos, com `effects`). Usado para imagem, PDF e exportação para mesas virtuais.
   * Com `players`, sai o que a janela dos jogadores mostra: névoa opaca, luz deles
   * e todas as camadas, porque o olho das camadas vale só para a tela do mestre.
   */
  renderRegion(frame: { x: number; y: number; width: number; height: number }, scale: number, opts: RegionOptions): HTMLCanvasElement {
    const players = opts.players;
    if (players) this.showAsPlayers(players);
    this.terrain?.update();
    this.sheetTerrains.forEach((t) => t.update());
    const tokens = this.content?.tokens;
    const saved = {
      scale: this.world.scale.x, x: this.world.position.x, y: this.world.position.y,
      grid: this.gridLayer.visible, fog: this.fogHolder.visible, light: this.lightHolder.visible, hover: this.hoverLayer.visible, overlay: this.overlayLayer.visible,
      notes: this.notesHolder.visible, ruler: this.rulerBg.visible, tokens: tokens?.visible ?? true,
      content: this.contentHolder.visible,
      relief: this.elevationHolder.visible, marks: this.marksLayer.visible,
      weather: this.weatherHolder.visible, glow: this.glowHolder.visible, flow: effectsClock.uniforms.uFlow,
    };
    this.elevation?.update();
    this.light?.update();
    players?.light.update();
    players?.glows.update();
    // Para os jogadores a escuridão sempre entra: é ela que esconde o que não está iluminado.
    this.lightHolder.visible = !!opts.light || !!players;
    this.weather?.update();
    this.glows?.update();
    this.weather?.setZoom(1);
    this.weatherHolder.visible = this.glowHolder.visible = !!opts.effects;
    // Nas imagens a água sai parada, e a chuva no mesmo instante em todas as folhas do PDF.
    effectsClock.uniforms.uFlow = 0;
    effectsClock.uniforms.uTime = STILL_TIME_S;
    // A vista 3D tem relevo de verdade: tira o sombreamento desenhado.
    if (opts.relief === false) this.elevationHolder.visible = false;
    // Sem paredes, objetos e tokens: só o chão (usado pela vista 3D).
    if (opts.content === false) this.contentHolder.visible = false;
    this.world.scale.set(1);
    this.elevation?.setZoom(1);
    this.world.position.set(0, 0);
    this.ghostHolder.visible = this.hoverLayer.visible = this.overlayLayer.visible = this.marksLayer.visible = false;
    this.notesHolder.visible = this.rulerBg.visible = this.rulerLabel.visible = false;
    this.fogHolder.visible = !!players;
    if (tokens) tokens.visible = opts.tokens && saved.tokens;
    // Desenha o grid inteiro (o normal só cobre a área visível).
    this.gridLayer.visible = opts.grid;
    if (opts.grid) this.drawFullGrid(1 / scale);
    try {
      return this.app.renderer.extract.canvas({
        target: this.world,
        frame: new Rectangle(frame.x, frame.y, frame.width, frame.height),
        resolution: scale,
        clearColor: '#00000000',
      }) as HTMLCanvasElement;
    } finally {
      this.world.scale.set(saved.scale);
      this.elevation?.setZoom(this.camera.zoom);
      this.world.position.set(saved.x, saved.y);
      this.gridLayer.visible = saved.grid;
      this.fogHolder.visible = saved.fog;
      this.lightHolder.visible = saved.light;
      this.weatherHolder.visible = saved.weather;
      this.glowHolder.visible = saved.glow;
      this.weather?.setZoom(this.camera.zoom);
      effectsClock.uniforms.uFlow = saved.flow;
      this.hoverLayer.visible = saved.hover;
      this.ghostHolder.visible = true;
      this.overlayLayer.visible = saved.overlay;
      this.marksLayer.visible = saved.marks;
      this.notesHolder.visible = saved.notes;
      this.rulerBg.visible = saved.ruler;
      if (tokens) tokens.visible = saved.tokens;
      this.contentHolder.visible = saved.content;
      this.elevationHolder.visible = saved.relief;
      if (players) this.showAsGm(players);
      this.gridCache = null;
      this.invalidate();
    }
  }

  private showAsPlayers(look: PlayerLook) {
    this.showAllLayers();
    this.content?.setPlayerView(true);
    this.fogHolder.removeChildren();
    this.fogHolder.addChild(look.fog.container);
    this.lightHolder.removeChildren();
    this.lightHolder.addChild(look.light.container);
    this.glowHolder.removeChildren();
    this.glowHolder.addChild(look.glows.container);
  }

  private showAsGm(look: PlayerLook) {
    this.fogHolder.removeChild(look.fog.container);
    if (this.fog) this.fogHolder.addChild(this.fog.container);
    this.lightHolder.removeChild(look.light.container);
    if (this.light) this.lightHolder.addChild(this.light.container);
    this.glowHolder.removeChild(look.glows.container);
    if (this.glows) this.glowHolder.addChild(this.glows.container);
    this.content?.setPlayerView(this.mode === 'player');
    this.layers = null;
    this.applyLayers();
  }

  /** Liga tudo o que o olho das camadas esconde (applyLayers devolve ao que era). */
  private showAllLayers() {
    if (this.background) this.background.visible = true;
    if (this.terrain) this.terrain.container.visible = true;
    for (const t of this.sheetTerrains.values()) t.container.visible = true;
    this.terrain?.setPathsVisible(true);
    this.elevationHolder.visible = true;
    if (!this.content) return;
    this.content.walls.visible = this.content.tokens.visible = this.content.labels.visible = true;
    this.content.setHiddenSheets(new Set());
  }

  private drawFullGrid(lineScale: number) {
    const grid = this.doc.grid;
    const g = this.gridLayer.clear();
    const b = grid.worldBounds();
    const all = { minCol: 0, maxCol: grid.cols - 1, minRow: 0, maxRow: grid.rows - 1 };
    const z = this.camera.zoom;
    // Os métodos de grid usam a espessura relativa ao zoom; simula zoom = 1/lineScale.
    this.camera.zoom = 1 / lineScale;
    try {
      g.rect(b.x, b.y, b.width, b.height).stroke({ color: theme.gridBorder, width: 2 * lineScale, alpha: 1 });
      if (grid.kind === 'square') this.drawSquareGrid(g, all, 40);
      else this.drawHexGrid(g, all, 40);
    } finally {
      this.camera.zoom = z;
    }
  }

  /** Decodifica a imagem de fundo (ou reaproveita a que já está na tela). */
  private async loadBackground(doc: MapDocument): Promise<Sprite | null> {
    const asset = doc.background ? doc.assets.get(doc.background) : undefined;
    if (!asset) return null;
    if (this.backgroundTexture?.data !== asset.data) {
      const img = new Image();
      img.src = asset.data;
      try { await img.decode(); } catch { return null; }
      // Outro mapa foi aberto enquanto esta imagem carregava.
      if (this.destroyed || this.editor.doc !== doc) return null;
      const texture = new Texture({ source: new ImageSource({ resource: img, scaleMode: 'linear', autoGenerateMipmaps: true }) });
      this.backgroundTexture?.texture.destroy(true);
      this.backgroundTexture = { data: asset.data, texture };
    }
    const sprite = new Sprite(this.backgroundTexture.texture);
    sprite.setSize(asset.w * doc.grid.cellSize, asset.h * doc.grid.cellSize);
    return sprite;
  }

  private async loadDocument() {
    this.background?.destroy();
    this.background = null;
    this.offSheets?.();
    this.offSheets = null;
    this.clearSheetTerrains();
    this.terrain?.destroy();
    this.content?.destroy();
    this.content = null;
    this.fog?.destroy();
    this.fog = null;
    this.light?.destroy();
    this.light = null;
    this.weather?.destroy();
    this.weather = null;
    this.glows?.destroy();
    this.glows = null;
    this.elevation?.destroy();
    this.elevation = null;
    this.doc = this.editor.doc;
    const renderer = new TerrainRenderer(this.doc);
    const content = new ContentRenderer(this.doc, this.mode === 'player');
    this.terrain = renderer;
    const [background] = await Promise.all([this.loadBackground(this.doc), renderer.load(), content.load()]);
    if (this.destroyed || this.terrain !== renderer) {
      content.destroy();
      background?.destroy();
      return;
    }
    renderer.buildAll();
    renderer.onChange = () => this.invalidate();
    this.background = background;
    if (background) this.terrainHolder.addChild(background);
    this.terrainHolder.addChild(renderer.container);
    this.syncSheetTerrains();
    this.offSheets = this.doc.sheets.onChange(() => {
      this.syncSheetTerrains();
      this.invalidate();
    });
    const elevation = new ElevationRenderer(this.doc);
    elevation.buildAll();
    elevation.onChange = () => this.invalidate();
    this.elevation = elevation;
    elevation.setZoom(this.camera.zoom);
    this.elevationHolder.addChild(elevation.container);
    this.content = content;
    content.onChange = () => this.invalidate();
    content.start();
    this.contentHolder.addChild(content.objects, content.walls, content.labels, content.tokens);
    this.notesHolder.addChild(content.imageWalls, content.lightPoints, content.emptyLabels, content.links, content.notes);
    const light = new LightRenderer(this.doc, this.mode);
    light.onChange = () => this.invalidate();
    this.light = light;
    this.lightHolder.addChild(light.container);
    const weather = new WeatherRenderer(this.doc);
    weather.onChange = () => this.invalidate();
    weather.setZoom(this.camera.zoom);
    this.weather = weather;
    this.weatherHolder.addChild(weather.container);
    const glows = new GlowRenderer(this.doc, this.mode === 'player');
    glows.onChange = () => this.invalidate();
    this.glows = glows;
    this.glowHolder.addChild(glows.container);
    const fog = new FogRenderer(this.doc, this.mode);
    fog.buildAll();
    fog.onChange = () => this.invalidate();
    this.fog = fog;
    this.fogHolder.addChild(fog.container);
    this.layers = null;
    this.applyLayers();
    this.gridCache = null;
    this.mapCacheZoom = 0;
    this.hoverCell = null;
    this.keyCursor.sync();
    this.clearGhost();
    // Só reenquadra quando o mapa muda (a janela do jogador recebe o mapa a cada edição).
    const size = `${this.doc.id}:${this.doc.grid.kind}:${this.doc.grid.cols}x${this.doc.grid.rows}`;
    const focus = this.mode === 'gm' ? this.editor.takeFocus() : null;
    if (focus) this.showRect(focus);
    else if (size !== this.fittedSize || this.mode === 'gm') this.fitToMap();
    else this.afterCameraChange();
    this.fittedSize = size;
  }

  private onEditorState() {
    const s = this.editor.getState();
    if (s.docVersion !== this.docVersion) {
      this.docVersion = s.docVersion;
      void this.loadDocument();
    }
    if (s.showGrid !== this.showGrid) {
      this.showGrid = s.showGrid;
      this.gridCache = null;
    }
    this.applyLayers();
    if (s.tool !== this.lastTool) { this.lastTool = s.tool; this.keyCursor.sync(); }
    this.updateCursor();
    this.invalidate();
  }

  private invalidate() { this.dirty = true; }

  /** Cria, tira, ordena e ajusta a opacidade do terreno de cada camada. */
  private syncSheetTerrains() {
    const sheets = this.doc.sheets.ofKind('terrain');
    for (const [id, t] of this.sheetTerrains) {
      if (sheets.some((s) => s.id === id)) continue;
      t.destroy();
      this.sheetTerrains.delete(id);
    }
    for (const s of sheets) {
      if (s.id === 'terrain') { this.terrain!.container.alpha = s.opacity; continue; }
      let t = this.sheetTerrains.get(s.id);
      if (!t) {
        t = new TerrainRenderer(this.doc, this.doc.sheets.terrain(s.id));
        t.useTexturesOf(this.terrain!);
        t.buildAll();
        t.onChange = () => this.invalidate();
        t.container.visible = this.mode === 'player' || this.editor.layerState(s.id).visible;
        this.sheetTerrains.set(s.id, t);
      }
      t.container.alpha = s.opacity;
      // Volta para o fim da fila: a ordem dos filhos segue a da lista.
      this.terrainHolder.addChild(t.container);
    }
  }

  private clearSheetTerrains() {
    this.sheetTerrains.forEach((t) => t.destroy());
    this.sheetTerrains.clear();
  }

  private applyLayers() {
    const layers = this.editor.getState().layers;
    if (layers === this.layers) return;
    this.layers = layers;
    if (this.mode === 'player') {
      this.terrainHolder.visible = true;
      this.fogHolder.visible = true;
      return;
    }
    this.fogHolder.visible = layers.fog.visible;
    this.lightHolder.visible = layers.light.visible;
    this.weatherHolder.visible = this.glowHolder.visible = layers.effects.visible;
    // A imagem de fundo e as estradas acompanham o Terreno básico.
    if (this.background) this.background.visible = layers.terrain.visible;
    if (this.terrain) this.terrain.container.visible = layers.terrain.visible;
    for (const [id, t] of this.sheetTerrains) t.container.visible = this.editor.layerState(id).visible;
    this.terrain?.setPathsVisible(layers.paths.visible);
    this.elevationHolder.visible = layers.elevation.visible;
    if (this.content) {
      this.content.walls.visible = this.content.imageWalls.visible = layers.walls.visible;
      this.content.setHiddenSheets(new Set(Object.keys(layers).filter((id) => !this.editor.layerState(id).visible)));
      this.content.tokens.visible = layers.tokens.visible;
      this.content.notes.visible = layers.notes.visible;
      this.content.labels.visible = this.content.emptyLabels.visible = layers.labels.visible;
      this.content.links.visible = layers.links.visible;
    }
  }

  private afterCameraChange() {
    this.camera.clampTo(this.doc.grid.worldBounds());
    this.events.onZoomChange?.(this.camera.zoom);
    this.elevation?.setZoom(this.camera.zoom);
    this.weather?.setZoom(this.camera.zoom);
    this.invalidate();
  }

  private renderIfDirty(now: number) {
    const { width, height } = this.app.screen;
    if (width !== this.camera.viewWidth || height !== this.camera.viewHeight) {
      const f = this.fitted, c = this.camera;
      const untouched = !!f && f.x === c.x && f.y === c.y && f.zoom === c.zoom;
      c.resizeView(width, height);
      if (untouched) this.fitToMap();
      else this.afterCameraChange();
    }
    if (this.terrain?.update()) this.dirty = true;
    for (const t of this.sheetTerrains.values()) if (t.update()) this.dirty = true;
    if (this.fog?.update()) this.dirty = true;
    if (this.light?.update()) this.dirty = true;
    if (this.elevation?.update()) this.dirty = true;
    if (this.weather?.update()) this.dirty = true;
    if (this.glows?.update()) this.dirty = true;
    // O quadro seguinte a um de efeitos mostra se a máquina deu conta: os efeitos ocupam no máximo um terço do tempo.
    if (this.drewEffects) this.lag += (Math.min(500, Math.max(0, now - this.lastFrame - 20)) - this.lag) * 0.2;
    this.lastFrame = now;
    this.drewEffects = false;
    const animate = this.updateEffects(now);
    if (!this.dirty) {
      if (!animate || now < this.nextEffectsFrame) return;
      this.nextEffectsFrame = now + Math.max(EFFECTS_FRAME_MS - 4, this.lag * 3);
      this.drewEffects = true;
      this.app.render();
      return;
    }
    this.dirty = false;

    const { zoom, x, y } = this.camera;
    this.world.scale.set(zoom);
    this.world.position.set(-x * zoom, -y * zoom);

    this.drawMap();
    this.drawGrid();
    if (this.mode === 'gm') {
      this.drawHover();
      this.drawOverlay();
    } else this.overlayLayer.clear();
    this.drawGuides();
    this.drawMarks();
    this.app.render();
  }

  private hasWaterIn(r: { x: number; y: number; width: number; height: number }) {
    return [this.terrain, ...this.sheetTerrains.values()].some((t) => t?.container.visible && t.container.alpha > 0 && t.hasWaterIn(r));
  }

  /** Acerta o relógio dos efeitos; devolve true se há algo se mexendo na tela. */
  private updateEffects(now: number): boolean {
    const u = effectsClock.uniforms;
    const still = reducedMotion();
    const shown = this.mode === 'player' || !!this.layers?.effects.visible;
    const flow = shown && !still && !this.doc.weather.get().stillWater;
    if (u.uFlow !== (flow ? 1 : 0)) { u.uFlow = flow ? 1 : 0; this.dirty = true; }
    u.uTime = effectsTime(now, still);
    const animate = !still && shown && !this.effectsPaused
      && (!!this.weather?.active || !!this.glows?.active || (flow && this.hasWaterIn(this.camera.visibleWorldRect())));
    const flag = animate ? 'animados' : 'parados';
    if (this.app.canvas.dataset.effects !== flag) this.app.canvas.dataset.effects = flag;
    return animate;
  }

  private drawMap() {
    if (this.mapCacheZoom === this.camera.zoom) return;
    this.mapCacheZoom = this.camera.zoom;
    const grid = this.doc.grid;
    const b = grid.worldBounds();
    const g = this.mapLayer.clear();
    const shadow = 6 / this.camera.zoom;
    g.rect(b.x + shadow, b.y + shadow, b.width, b.height).fill({ color: theme.mapShadow, alpha: 0.35 });
    g.rect(b.x, b.y, b.width, b.height).fill(theme.mapFill);
  }

  /**
   * Desenha as linhas visíveis (mais uma margem), com espessura constante na tela.
   * Durante o pan só a transformação muda; a geometria é refeita apenas quando
   * o zoom muda ou a câmera sai da área já desenhada.
   */
  private drawGrid() {
    const grid = this.doc.grid;
    const z = this.camera.zoom;
    const view = this.camera.visibleWorldRect();
    const visible = grid.cellRangeInRect(view);
    const c = this.gridCache;
    if (
      c && c.zoom === z && c.showGrid === this.showGrid &&
      (!visible || (visible.minCol >= c.minCol && visible.maxCol <= c.maxCol && visible.minRow >= c.minRow && visible.maxRow <= c.maxRow))
    ) return;

    const g = this.gridLayer.clear();
    const b = grid.worldBounds();
    g.rect(b.x, b.y, b.width, b.height).stroke({ color: theme.gridBorder, width: 2 / z, alpha: 1 });
    const padded = { x: view.x - view.width / 2, y: view.y - view.height / 2, width: view.width * 2, height: view.height * 2 };
    const range = grid.cellRangeInRect(padded);
    this.gridCache = range
      ? { ...range, zoom: z, showGrid: this.showGrid }
      : { minCol: 0, maxCol: -1, minRow: 0, maxRow: -1, zoom: z, showGrid: this.showGrid };
    if (!this.showGrid || !range) return;
    const cellScreen = grid.cellSize * z;
    if (grid.kind === 'square') this.drawSquareGrid(g, range, cellScreen);
    else if (cellScreen >= MIN_CELL_SCREEN_PX) this.drawHexGrid(g, range, cellScreen);
  }

  private drawSquareGrid(g: Graphics, range: CellRange, cellScreen: number) {
    const grid = this.doc.grid;
    const z = this.camera.zoom;
    const s = grid.cellSize;
    const showMinor = cellScreen >= MIN_CELL_SCREEN_PX;
    const top = range.minRow * s;
    const bottom = (range.maxRow + 1) * s;
    const left = range.minCol * s;
    const right = (range.maxCol + 1) * s;
    const minor: number[][] = [];
    const major: number[][] = [];
    for (let c = range.minCol; c <= range.maxCol + 1; c++) {
      if (c === 0 || c === grid.cols) continue;
      if (c % MAJOR_EVERY === 0) major.push([c * s, top, c * s, bottom]);
      else if (showMinor) minor.push([c * s, top, c * s, bottom]);
    }
    for (let r = range.minRow; r <= range.maxRow + 1; r++) {
      if (r === 0 || r === grid.rows) continue;
      if (r % MAJOR_EVERY === 0) major.push([left, r * s, right, r * s]);
      else if (showMinor) minor.push([left, r * s, right, r * s]);
    }
    const minorAlpha = Math.min(0.4, 0.12 + (cellScreen - MIN_CELL_SCREEN_PX) / 120);
    for (const [x1, y1, x2, y2] of minor) g.moveTo(x1, y1).lineTo(x2, y2);
    if (minor.length) g.stroke({ color: theme.gridLine, width: 1 / z, alpha: minorAlpha });
    for (const [x1, y1, x2, y2] of major) g.moveTo(x1, y1).lineTo(x2, y2);
    if (major.length) g.stroke({ color: theme.gridLine, width: 1.5 / z, alpha: 0.5 });
  }

  /** Cada hexágono desenha 3 arestas (esquerda, superior esquerda, superior direita); as bordas completam o resto. */
  private drawHexGrid(g: Graphics, range: CellRange, cellScreen: number) {
    const grid = this.doc.grid;
    const z = this.camera.zoom;
    for (let row = range.minRow; row <= range.maxRow; row++) {
      for (let col = range.minCol; col <= range.maxCol; col++) {
        const p = grid.cellPolygon({ col, row });
        g.moveTo(p[2].x, p[2].y).lineTo(p[3].x, p[3].y).lineTo(p[4].x, p[4].y).lineTo(p[5].x, p[5].y);
        if (col === grid.cols - 1) g.lineTo(p[0].x, p[0].y);
        if (row === grid.rows - 1) g.moveTo(p[0].x, p[0].y).lineTo(p[1].x, p[1].y).lineTo(p[2].x, p[2].y);
      }
    }
    const alpha = Math.min(0.6, 0.2 + (cellScreen - MIN_CELL_SCREEN_PX) / 80);
    g.stroke({ color: theme.gridLine, width: 1.2 / z, alpha });
  }

  private drawHover() {
    const g = this.hoverLayer.clear();
    if (!this.hoverCell) return;
    const cells = this.editor.previewCells(this.hoverCell);
    if (!cells.length) return;
    const z = this.camera.zoom;
    for (const c of cells) g.poly(this.doc.grid.cellPolygon(c).flatMap((p) => [p.x, p.y]));
    g.fill({ color: theme.hoverFill, alpha: this.editor.getState().tool === 'eraser' ? 0.18 : 0.28 });
    for (const c of cells) g.poly(this.doc.grid.cellPolygon(c).flatMap((p) => [p.x, p.y]));
    g.stroke({ color: theme.hoverFill, width: 1.5 / z, alpha: 0.9 });
  }

  /** Prévias de parede e porta, alvo da borracha e contorno da seleção. */
  private drawOverlay() {
    const g = this.overlayLayer.clear();
    const z = this.camera.zoom;
    const cell = this.doc.grid.cellSize;
    const { wallPreview, doorPreview, eraseTarget, pathPreview, erasePath, ruler, marquee, shape, size, ghost } = this.editor.overlay;
    this.drawRuler(ruler, z);
    const area = this.editor.getState().tool === 'select' ? this.editor.getState().area : null;
    this.areaLabel.visible = false;
    if (marquee) this.drawArea(g, marquee, z, true);
    // Toque longo: o anel em volta do dedo mostra que arrastar agora seleciona.
    if (this.drag?.kind === 'hold') {
      const c = this.camera.screenToWorld(this.drag.start);
      g.circle(c.x, c.y, 34 / z).fill({ color: theme.selection, alpha: 0.15 }).stroke({ width: 3 / z, color: theme.selection });
    }
    else if (area) this.drawArea(g, area, z, false);
    this.drawGhost(g, ghost, z);
    if (shape) {
      const color = shape.erase ? theme.danger : theme.hoverFill;
      const trace = () => {
        // Formas enormes mostram só o contorno, para o arraste não engasgar.
        if (shape.cells.length <= 4000) for (const c of shape.cells) g.poly(this.doc.grid.cellPolygon(c).flatMap((p) => [p.x, p.y]));
        else if (shape.kind === 'ellipse') g.ellipse(shape.rect.x + shape.rect.width / 2, shape.rect.y + shape.rect.height / 2, shape.rect.width / 2, shape.rect.height / 2);
        else g.rect(shape.rect.x, shape.rect.y, shape.rect.width, shape.rect.height);
      };
      trace(); g.fill({ color, alpha: 0.35 });
      trace(); g.stroke({ color, width: 1.5 / z, alpha: 0.9 });
    }
    if (wallPreview) {
      for (const [a, b] of wallPreview.segments) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      if (wallPreview.segments.length) {
        g.stroke({ width: cell * 0.3, color: theme.hoverFill, alpha: 0.45, cap: 'round', join: 'round' });
        for (const [a, b] of wallPreview.segments) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ width: 1.5 / z, color: theme.hoverFill, alpha: 1 });
      }
      g.circle(wallPreview.snap.x, wallPreview.snap.y, 4 / z).fill(theme.hoverFill).stroke({ width: 1.5 / z, color: 0x000000, alpha: 0.6 });
    }
    if (size) this.drawTag(g, size.text, size.at, theme.hoverFill, z);
    if (doorPreview) {
      g.moveTo(doorPreview.a.x, doorPreview.a.y).lineTo(doorPreview.b.x, doorPreview.b.y)
        .stroke({ width: cell * 0.22, color: theme.hoverFill, alpha: 0.55, cap: 'butt' });
    }
    if (eraseTarget) {
      g.moveTo(eraseTarget.a.x, eraseTarget.a.y).lineTo(eraseTarget.b.x, eraseTarget.b.y)
        .stroke({ width: cell * 0.36, color: theme.danger, alpha: 0.6, cap: 'round' });
    }
    if (pathPreview) {
      g.circle(pathPreview.center.x, pathPreview.center.y, pathPreview.radius)
        .fill({ color: theme.hoverFill, alpha: 0.25 }).stroke({ width: 1.5 / z, color: theme.hoverFill, alpha: 1 });
    }
    if (erasePath) this.tracePath(g, erasePath, theme.danger, z);
    const path = this.editor.selectedPath();
    if (path && this.layers?.paths.visible && this.layers.terrain.visible) this.tracePath(g, path, theme.selection, z);
    const pad = 3 / z;
    const obj = this.editor.selectedObject();
    if (obj && this.editor.objectVisible(obj)) {
      const a = objectAsset(obj.asset);
      if (a) {
        const hw = (a.w * cell * obj.scale) / 2 + pad;
        const hh = (a.h * cell * obj.scale) / 2 + pad;
        const r = (obj.rot * Math.PI) / 180;
        const cos = Math.cos(r), sin = Math.sin(r);
        const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].flatMap(([x, y]) => [obj.x + x * cos - y * sin, obj.y + x * sin + y * cos]);
        g.poly(pts).stroke({ width: 2 / z, color: theme.selection, alpha: 1 });
      }
    }
    const note = this.editor.selectedNote();
    if (note && this.layers?.notes.visible) {
      const h = cell * 0.31 + pad;
      g.rect(note.x - h, note.y - h, h * 2, h * 2).stroke({ width: 2 / z, color: theme.selection, alpha: 1 });
    }
    const label = this.editor.selectedLabel();
    if (label && this.layers?.labels.visible) {
      g.poly(labelCorners(label, cell, pad).flatMap((p) => [p.x, p.y])).stroke({ width: 2 / z, color: theme.selection, alpha: 1 });
    }
    const tok = this.editor.selectedToken();
    if (tok && this.layers?.tokens.visible) {
      g.circle(tok.x, tok.y, (tok.size * cell) / 2 * 0.9 + pad).stroke({ width: 2 / z, color: theme.selection, alpha: 1 });
    }
    this.drawKeyCursor(g, z);
  }

  /** Cursor do teclado: contorno claro com borda escura, visível em qualquer terreno. */
  private drawKeyCursor(g: Graphics, z: number) {
    const cell = this.keyCursor.at, p = this.keyCursor.point;
    if (!this.keyCursor.visible || !cell || !p) return;
    const corner = this.keyCursor.kind === 'corner';
    const r = 9 / z;
    for (const [width, color] of [[6 / z, 0x000000], [3 / z, 0xffffff]] as const) {
      if (corner) g.moveTo(p.x - r, p.y).lineTo(p.x + r, p.y).moveTo(p.x, p.y - r).lineTo(p.x, p.y + r).circle(p.x, p.y, r);
      else g.poly(this.doc.grid.cellPolygon(cell).flatMap((q) => [q.x, q.y]));
      g.stroke({ width, color, alpha: 1 });
    }
    // Com Porta, uma barra grossa por cima do contorno mostra o lado escolhido.
    const { doorPreview, eraseTarget } = this.editor.overlay;
    const edge = this.keyCursor.kind === 'side' ? eraseTarget ?? doorPreview : null;
    if (edge) {
      for (const [width, color] of [[13 / z, 0x000000], [9 / z, eraseTarget ? theme.danger : theme.hoverFill]] as const) {
        g.moveTo(edge.a.x, edge.a.y).lineTo(edge.b.x, edge.b.y).stroke({ width, color, alpha: 1, cap: 'round' });
      }
    }
  }

  /** Destaca uma estrada ou rio: a linha do meio e a largura em cada ponta. */
  private tracePath(g: Graphics, path: MapPath, color: number, z: number) {
    const { samples, count } = pathShape(path, this.doc.grid.cellSize);
    for (const [width, c, alpha] of [[6 / z, 0x000000, 0.5], [3 / z, color, 1]] as const) {
      g.moveTo(samples[0], samples[1]);
      for (let i = 1; i < count; i++) g.lineTo(samples[i * 3], samples[i * 3 + 1]);
      g.stroke({ width, color: c, alpha, cap: 'round', join: 'round' });
      for (const i of [0, count - 1]) g.circle(samples[i * 3], samples[i * 3 + 1], samples[i * 3 + 2]).stroke({ width, color: c, alpha });
    }
  }

  /** Movimentos de jogadores: traço da origem ao destino, e o anel no token que este jogador controla. */
  private drawGuides() {
    const g = this.overlayLayer;
    const z = this.camera.zoom;
    const cell = this.doc.grid.cellSize;
    const radius = (id: string) => ((this.doc.tokens.get(id)?.size ?? 1) * cell) / 2 * 0.9 + 3 / z;
    const own = this.editor.ownToken ? this.doc.tokens.get(this.editor.ownToken) : undefined;
    if (own) {
      g.circle(own.x, own.y, radius(own.id)).stroke({ width: 5 / z, color: 0x000000, alpha: 0.5 });
      g.circle(own.x, own.y, radius(own.id)).stroke({ width: 2.5 / z, color: theme.selection, alpha: 1 });
    }
    for (const m of this.editor.guides) {
      if (m.map !== this.doc.id) continue;
      const color = m.bad ? theme.danger : theme.selection;
      for (const [width, c, alpha] of [[6 / z, 0x000000, 0.5], [3 / z, color, 1]] as const) {
        g.moveTo(m.from.x, m.from.y).lineTo(m.to.x, m.to.y).stroke({ width, color: c, alpha, cap: 'round' });
      }
      g.circle(m.from.x, m.from.y, 4 / z).fill(color).stroke({ width: 1.5 / z, color: 0x000000, alpha: 0.6 });
      const r = radius(m.token);
      g.circle(m.to.x, m.to.y, r).fill({ color, alpha: 0.2 });
      dashedCircle(g, m.to.x, m.to.y, r, 6 / z, 4 / z);
      g.stroke({ width: 2.5 / z, color, alpha: 1 });
      // Além da cor, um X marca o destino impossível.
      if (m.bad) {
        const k = r * 0.5;
        g.moveTo(m.to.x - k, m.to.y - k).lineTo(m.to.x + k, m.to.y + k).moveTo(m.to.x + k, m.to.y - k).lineTo(m.to.x - k, m.to.y + k)
          .stroke({ width: 3 / z, color, alpha: 1, cap: 'round' });
      }
    }
  }

  /** Pontos e réguas dos jogadores, com o nome de cada um. */
  private drawMarks() {
    const g = this.marksShape.clear();
    const marks = this.editor.marks.filter((m) => m.map === this.doc.id);
    while (this.markLabels.length < marks.length) {
      const t = new Text({ text: '', resolution: 3, style: { fontFamily: 'system-ui, sans-serif', fontWeight: '700', fontSize: 14, fill: 0xffffff } });
      t.anchor.set(0.5);
      this.markLabels.push(t);
      this.marksLayer.addChild(t);
    }
    this.markLabels.forEach((t, i) => { t.visible = i < marks.length; });
    marks.forEach((m, i) => {
      const gm = m.author === GM_MARK;
      const color = playerColor(m.name, gm ? 'mestre' : 'jogador');
      this.markLabels[i].style.fill = gm ? 0x1b1e26 : 0xffffff;
      if (m.kind === 'ping') this.drawPing(g, m, color, this.markLabels[i]);
      else this.drawPlayerRuler(g, m, color, this.markLabels[i]);
    });
    // As ondas do ponto continuam no próximo quadro.
    if (marks.some((m) => m.kind === 'ping') && !reducedMotion()) this.dirty = true;
  }

  private drawPing(g: Graphics, m: MapMark, color: string, label: Text) {
    const z = this.camera.zoom;
    const v = this.camera.visibleWorldRect();
    const pad = 34 / z;
    const clamp = (n: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, n)));
    const p = { x: clamp(m.a.x, v.x + pad, v.x + v.width - pad), y: clamp(m.a.y, v.y + pad, v.y + v.height - pad) };
    const outside = m.a.x < v.x || m.a.x > v.x + v.width || m.a.y < v.y || m.a.y > v.y + v.height;
    if (outside) {
      // Fora da tela: uma seta na borda mostra a direção.
      const ang = Math.atan2(m.a.y - p.y, m.a.x - p.x);
      const at = (r: number, da: number) => [p.x + (Math.cos(ang + da) * r) / z, p.y + (Math.sin(ang + da) * r) / z];
      g.poly([...at(24, 0), ...at(15, 2.3), ...at(6, Math.PI), ...at(15, -2.3)]).fill(color).stroke({ width: 2.5 / z, color: 0xffffff, join: 'round' });
    } else {
      const age = (Date.now() - m.at) / 1000;
      const waves = reducedMotion() ? [0.45] : [age % 1.2, (age + 0.6) % 1.2].map((t) => t / 1.2);
      for (const t of waves) {
        const r = (10 + 30 * t) / z;
        g.circle(m.a.x, m.a.y, r).stroke({ width: 6 / z, color: 0xffffff, alpha: 0.9 * (1 - t) });
        g.circle(m.a.x, m.a.y, r).stroke({ width: 3 / z, color, alpha: 1 - t });
      }
      g.circle(m.a.x, m.a.y, 7 / z).fill(color).stroke({ width: 2.5 / z, color: 0xffffff });
    }
    // O nome fica para dentro da tela.
    const up = p.y - v.y > 60 / z;
    this.markLabel(g, label, m.mine ? '' : m.name, color, { x: p.x, y: p.y + ((up ? -1 : 1) * 32) / z });
  }

  private drawPlayerRuler(g: Graphics, m: MapMark, color: string, label: Text) {
    const z = this.camera.zoom;
    const { a, b } = m;
    const area = m.shape ? this.drawAreaOfEffect(g, m.shape, a, b, color) : null;
    if (!area) for (const [width, c] of [[7 / z, 0xffffff], [3.5 / z, color]] as const) g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color: c, cap: 'round' });
    for (const p of [a, b]) g.circle(p.x, p.y, 6 / z).fill(color).stroke({ width: 2 / z, color: 0xffffff });
    const { cells, meters } = this.editor.measure(a, b);
    const size = area?.text ?? `${cells} ${cells === 1 ? 'célula' : 'células'} · ${meters.toLocaleString('pt-BR')} m`;
    const text = `${m.mine ? '' : `${m.name} · `}${size}`;
    // Longe do dedo e fora do traço: acima ou abaixo da ponta, para onde a régua aponta.
    this.markLabel(g, label, text, color, area?.at ?? { x: b.x, y: b.y + ((b.y > a.y ? 1 : -1) * 26) / z });
  }

  /** Etiqueta com a cor do jogador; sem texto (o próprio ponto), some. */
  private markLabel(g: Graphics, label: Text, text: string, color: string, at: Point) {
    const z = this.camera.zoom;
    label.visible = !!text;
    if (!text) return;
    label.text = text;
    label.scale.set(1 / z);
    const w = label.width + 14 / z, h = label.height + 6 / z;
    const v = this.camera.visibleWorldRect();
    const lo = v.x + w / 2 + 4 / z, hi = v.x + v.width - w / 2 - 4 / z;
    label.position.set(lo > hi ? at.x : Math.min(hi, Math.max(lo, at.x)), at.y);
    g.roundRect(label.x - w / 2, label.y - h / 2, w, h, 5 / z).fill(color).stroke({ width: 1.5 / z, color: 0xffffff });
  }

  /**
   * Seleção em área: escurece o resto do mapa, pinta as células e contorna
   * cada item pego com a cor do seu tipo, mais uma etiqueta com a contagem.
   */
  private drawArea(g: Graphics, area: AreaSelection, z: number, dragging: boolean) {
    const grid = this.doc.grid;
    const cell = grid.cellSize;
    const { rect } = area;
    const filter = this.editor.getState().areaFilter;
    const cells = this.editor.activeCells(area);
    // 1. Fora da seleção fica mais escuro.
    const b = grid.worldBounds();
    const pad = cell * 4;
    if (getA11y().dimOutsideSelection) {
    const x0 = b.x - pad, y0 = b.y - pad, x1 = b.x + b.width + pad, y1 = b.y + b.height + pad;
    const rx1 = rect.x + rect.width, ry1 = rect.y + rect.height;
    g.rect(x0, y0, x1 - x0, rect.y - y0).rect(x0, ry1, x1 - x0, y1 - ry1)
      .rect(x0, rect.y, rect.x - x0, rect.height).rect(rx1, rect.y, x1 - rx1, rect.height)
      .fill({ color: 0x000000, alpha: dragging ? 0.3 : 0.5 });
    }
    // 2. Células pegas: preenchimento leve e contorno fino.
    if (cells.length && cells.length <= 8000) {
      for (const c of cells) g.poly(grid.cellPolygon(c).flatMap((p) => [p.x, p.y]));
      g.fill({ color: AREA_COLORS.terrain, alpha: 0.2 });
      if (cells.length <= 3000) {
        for (const c of cells) g.poly(grid.cellPolygon(c).flatMap((p) => [p.x, p.y]));
        g.stroke({ color: AREA_COLORS.terrain, width: 1 / z, alpha: 0.55 });
      }
    } else if (cells.length) {
      g.rect(rect.x, rect.y, rect.width, rect.height).fill({ color: AREA_COLORS.terrain, alpha: 0.2 });
    }
    // Relevo: um triângulo pequeno no meio de cada célula com altura.
    const relief = this.layers?.elevation.visible ? this.editor.activeElevation(area) : [];
    if (relief.length && relief.length <= 3000) {
      const h = cell * 0.2;
      for (const c of relief) { const m = grid.cellToWorld(c); g.poly([m.x, m.y - h, m.x + h, m.y + h * 0.8, m.x - h, m.y + h * 0.8]); }
      g.fill({ color: AREA_COLORS.elevation, alpha: 0.85 }).stroke({ width: 1 / z, color: 0x000000, alpha: 0.6 });
    }
    // Paredes e portas: traço na cor do tipo por cima do segmento.
    const walls = this.layers?.walls.visible ? this.editor.activeWalls(area).map((id) => this.doc.walls.get(id)).filter((w) => !!w) : [];
    if (walls.length) {
      for (const [width, color, alpha] of [[8 / z, 0x000000, 0.5], [4 / z, AREA_COLORS.walls, 1]] as const) {
        for (const w of walls) g.moveTo(w.a.x, w.a.y).lineTo(w.b.x, w.b.y);
        g.stroke({ width, color, alpha, cap: 'round' });
      }
    }
    // Estradas e rios inteiros dentro da caixa.
    const paths = this.layers?.paths.visible ? this.editor.activeIds(area, 'paths').map((id) => this.doc.paths.get(id)).filter((p) => !!p) : [];
    for (const p of paths) this.tracePath(g, p, AREA_COLORS.paths, z);
    // 3. Borda da caixa: traço escuro por baixo e tracejado claro por cima.
    g.rect(rect.x, rect.y, rect.width, rect.height).stroke({ width: 4 / z, color: 0x000000, alpha: 0.55 });
    dashedRect(g, rect, 8 / z, 5 / z);
    g.stroke({ width: 2 / z, color: AREA_COLORS.terrain, alpha: 1 });
    // 4. Itens: halo e anel na cor do tipo, com um selo de "pego".
    const ring = (kind: keyof typeof AREA_COLORS, draw: () => void, badge: Point) => {
      draw(); g.stroke({ width: 7 / z, color: kind === 'terrain' ? 0 : AREA_COLORS[kind], alpha: 0.35 });
      draw(); g.stroke({ width: 2.5 / z, color: AREA_COLORS[kind], alpha: 1 });
      const r = 7 / z;
      g.circle(badge.x, badge.y, r).fill(AREA_COLORS[kind]).stroke({ width: 1.5 / z, color: 0x000000, alpha: 0.7 });
      g.moveTo(badge.x - r * 0.45, badge.y + r * 0.02).lineTo(badge.x - r * 0.1, badge.y + r * 0.4).lineTo(badge.x + r * 0.5, badge.y - r * 0.38)
        .stroke({ width: 2 / z, color: 0x0b1620, alpha: 1, cap: 'round', join: 'round' });
    };
    const gap = 4 / z;
    const counts = { objects: 0, tokens: 0, notes: 0, labels: 0, links: 0 };
    if (filter.objects) {
      for (const id of area.objects) {
        const o = this.doc.objects.get(id);
        const a = o && objectAsset(o.asset);
        if (!o || !a || !this.editor.objectVisible(o)) continue;
        counts.objects++;
        const hw = (a.w * cell * o.scale) / 2 + gap, hh = (a.h * cell * o.scale) / 2 + gap;
        const r = (o.rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
        const pts = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: o.x + x * cos - y * sin, y: o.y + x * sin + y * cos }));
        ring('objects', () => g.poly(pts.flatMap((p) => [p.x, p.y])), pts[1]);
      }
    }
    if (filter.tokens && this.layers?.tokens.visible) {
      for (const id of area.tokens) {
        const t = this.doc.tokens.get(id);
        if (!t) continue;
        counts.tokens++;
        const rr = (t.size * cell) / 2 * 0.9 + gap;
        ring('tokens', () => g.circle(t.x, t.y, rr), { x: t.x + rr * 0.72, y: t.y - rr * 0.72 });
      }
    }
    if (filter.notes && this.layers?.notes.visible && this.mode === 'gm') {
      for (const id of area.notes) {
        const n = this.doc.notes.get(id);
        if (!n) continue;
        counts.notes++;
        const h = cell * 0.31 + gap;
        ring('notes', () => g.rect(n.x - h, n.y - h, h * 2, h * 2), { x: n.x + h, y: n.y - h });
      }
    }
    if (filter.labels && this.layers?.labels.visible) {
      for (const id of area.labels) {
        const l = this.doc.labels.get(id);
        if (!l) continue;
        counts.labels++;
        const pts = labelCorners(l, cell, gap);
        ring('labels', () => g.poly(pts.flatMap((p) => [p.x, p.y])), pts[1]);
      }
    }
    if (filter.links && this.layers?.links.visible) {
      for (const id of area.links) {
        const l = this.doc.links.get(id);
        if (!l) continue;
        counts.links++;
        const rr = cell * 0.45 + gap;
        ring('links', () => g.circle(l.x, l.y, rr), { x: l.x + rr * 0.72, y: l.y - rr * 0.72 });
      }
    }
    // Itens que já estavam onde a área foi solta: tracejado branco e selo "!".
    for (const c of area.covered ?? []) {
      const it = this.doc[c.layer].get(c.id);
      if (!it || !(c.layer === 'objects' ? this.editor.objectVisible(it as MapObject) : this.layers?.[c.layer].visible)) continue;
      const rr = c.layer === 'tokens' ? ((it as { size: number }).size * cell) / 2 * 0.9 + gap : cell * 0.5 + gap;
      dashedCircle(g, it.x, it.y, rr, 6 / z, 4 / z);
      g.stroke({ width: 2.5 / z, color: 0xffffff, alpha: 0.95 });
      const bx = it.x + rr * 0.72, by = it.y - rr * 0.72, r = 7 / z;
      g.circle(bx, by, r).fill(0xffffff).stroke({ width: 1.5 / z, color: 0x000000, alpha: 0.7 });
      g.moveTo(bx, by - r * 0.5).lineTo(bx, by + r * 0.1).stroke({ width: 2 / z, color: 0x0b1620, cap: 'round' });
      g.circle(bx, by + r * 0.45, 1.1 / z).fill(0x0b1620);
    }
    // 5. Etiqueta acima do canto superior esquerdo.
    const parts: string[] = [];
    if (cells.length) parts.push(plural(cells.length, 'célula', 'células'));
    if (relief.length) parts.push(`${relief.length.toLocaleString('pt-BR')} de relevo`);
    if (paths.length) parts.push(plural(paths.length, 'estrada ou rio', 'estradas e rios'));
    if (walls.length) parts.push(plural(walls.length, 'parede', 'paredes'));
    if (counts.objects) parts.push(plural(counts.objects, 'objeto', 'objetos'));
    if (counts.tokens) parts.push(plural(counts.tokens, 'token', 'tokens'));
    if (counts.notes) parts.push(plural(counts.notes, 'nota', 'notas'));
    if (counts.labels) parts.push(plural(counts.labels, 'rótulo', 'rótulos'));
    if (counts.links) parts.push(plural(counts.links, 'passagem', 'passagens'));
    this.drawTag(g, parts.length ? parts.join(' · ') : 'Nada selecionado', rect, AREA_COLORS.terrain, z);
  }

  /** Etiqueta logo acima de um canto superior esquerdo. */
  private drawTag(g: Graphics, text: string, at: Point, color: number, z: number) {
    const label = this.areaLabel;
    label.text = text;
    label.visible = true;
    label.scale.set(1 / z);
    label.anchor.set(0, 1);
    label.position.set(at.x + 6 / z, at.y - 8 / z);
    const lw = label.width + 12 / z, lh = label.height + 6 / z;
    g.roundRect(at.x, at.y - 5 / z - lh, lw, lh, 5 / z).fill({ color }).stroke({ width: 1 / z, color: 0x000000, alpha: 0.6 });
  }

  private clearGhost() {
    this.ghost?.root.destroy({ children: true });
    this.ghost = null;
  }

  /** O que está sendo colado, translúcido, no lugar onde vai cair. */
  private drawGhost(g: Graphics, ghost: { clip: Clip; delta: Point } | null, z: number) {
    if (this.ghost && this.ghost.clip !== ghost?.clip) this.clearGhost();
    if (!ghost) return;
    const { clip, delta } = ghost;
    this.ghost ??= { clip, root: this.ghostHolder.addChild(this.buildGhost(clip)) };
    this.ghost.root.position.set(delta.x, delta.y);
    if (clip.rect) {
      const r = { ...clip.rect, x: clip.rect.x + delta.x, y: clip.rect.y + delta.y };
      g.rect(r.x, r.y, r.width, r.height).stroke({ width: 4 / z, color: 0x000000, alpha: 0.55 });
      dashedRect(g, r, 8 / z, 5 / z);
      g.stroke({ width: 2 / z, color: AREA_COLORS.terrain, alpha: 1 });
    } else {
      const at = { x: clip.ref.x + delta.x, y: clip.ref.y + delta.y };
      dashedCircle(g, at.x, at.y, this.doc.grid.cellSize * 0.6, 6 / z, 4 / z);
      g.stroke({ width: 2 / z, color: AREA_COLORS.terrain, alpha: 1 });
    }
  }

  private buildGhost(clip: Clip): Container {
    const root = new Container();
    const { grid } = this.doc;
    const cell = grid.cellSize;
    const g = root.addChild(new Graphics());
    const of = <T>(layer: string) => clip.items.filter((i) => i.layer === layer).map((i) => i.item as T);
    // Terreno, relevo e paredes não passam de um tipo de grid para o outro.
    if (clip.grid === grid.kind) {
      if (clip.cells.length > 6000 && clip.rect) {
        g.rect(clip.rect.x, clip.rect.y, clip.rect.width, clip.rect.height).fill({ color: AREA_COLORS.terrain, alpha: 0.35 });
      } else {
        // Todas as células têm o mesmo contorno em volta do centro.
        const o = grid.cellToWorld({ col: 0, row: 0 });
        const outline = grid.cellPolygon({ col: 0, row: 0 }).map((p) => ({ x: p.x - o.x, y: p.y - o.y }));
        for (const v of new Set(clip.cells.map((c) => c.v))) {
          for (const c of clip.cells) if (c.v === v) g.poly(outline.flatMap((p) => [c.x + p.x, c.y + p.y]));
          g.fill({ color: terrainById(v)?.color ?? 0x888888 });
        }
      }
    }
    for (const p of of<MapPath>('paths')) {
      const { samples, count } = pathShape(p, cell);
      // Uma faixa só (ida por uma margem, volta pela outra), para a transparência não acumular nas emendas.
      const left: number[] = [], right: number[] = [];
      for (let i = 0; i < count; i++) {
        const a = Math.max(0, i - 1) * 3, b = Math.min(count - 1, i + 1) * 3;
        const dx = samples[b] - samples[a], dy = samples[b + 1] - samples[a + 1], k = samples[i * 3 + 2] / (Math.hypot(dx, dy) || 1);
        left.push(samples[i * 3] - dy * k, samples[i * 3 + 1] + dx * k);
        right.unshift(samples[i * 3] + dy * k, samples[i * 3 + 1] - dx * k);
      }
      g.poly([...left, ...right]).fill(terrainById(p.terrain)?.color ?? 0x888888);
    }
    if (clip.grid === grid.kind) {
      for (const w of clip.walls) {
        g.moveTo(w.a.x, w.a.y).lineTo(w.b.x, w.b.y).stroke({ width: cell * 0.3, color: w.kind === 'door' ? 0x8a5a2b : 0x3b3833, cap: 'round' });
      }
    }
    if (this.content) root.addChild(this.content.buildGhost(of<MapObject>('objects'), of<Token>('tokens'), of<MapLabel>('labels')));
    const marks = root.addChild(new Graphics());
    for (const n of of<Point>('notes')) marks.rect(n.x - cell * 0.31, n.y - cell * 0.31, cell * 0.62, cell * 0.62).fill(AREA_COLORS.notes);
    for (const l of of<Point>('links')) marks.circle(l.x, l.y, cell * 0.36).fill(AREA_COLORS.links);
    root.alpha = 0.75;
    return root;
  }

  private drawRuler(ruler: import('../editor/Editor').Ruler | null, z: number) {
    const g = this.rulerBg.clear();
    this.rulerLabel.visible = !!ruler;
    if (!ruler) return;
    const { a, b } = ruler;
    const area = ruler.shape ? this.drawAreaOfEffect(g, ruler.shape, a, b, theme.hoverFill) : null;
    if (!area) {
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 5 / z, color: 0x000000, alpha: 0.5, cap: 'round' });
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2.5 / z, color: theme.hoverFill, alpha: 1, cap: 'round' });
    }
    for (const p of [a, b]) g.circle(p.x, p.y, 5 / z).fill(theme.hoverFill).stroke({ width: 1.5 / z, color: 0x000000, alpha: 0.6 });
    const label = this.rulerLabel;
    label.text = area?.text ?? `${ruler.cells} ${ruler.cells === 1 ? 'célula' : 'células'} · ${ruler.meters.toLocaleString('pt-BR')} m`;
    label.scale.set(1 / z);
    // Etiqueta logo acima do ponto final.
    label.position.set(area?.at.x ?? b.x, area?.at.y ?? b.y - 18 / z);
    const w = label.width + 12 / z;
    const h = label.height + 6 / z;
    g.roundRect(label.x - w / 2, label.y - h / 2, w, h, 5 / z).fill({ color: theme.hoverFill }).stroke({ width: 1 / z, color: 0x000000, alpha: 0.5 });
  }

  /** Desenha a área com os tokens atingidos e devolve a etiqueta, que fica fora da área (null sem tamanho ainda). */
  private drawAreaOfEffect(g: Graphics, shape: AreaShape, a: Point, b: Point, color: number | string): { text: string; at: Point } | null {
    const visible = this.editor.getState().layers.tokens.visible;
    const hits = describeArea(this.doc, shape, a, b, this.mode, (t) => {
      if (!visible || this.mode !== 'player') return visible;
      // O destaque não pode entregar um inimigo escondido. O mapa do jogador é recriado a cada edição.
      if (this.sight?.doc !== this.doc) this.sight = { doc: this.doc, shown: shownToPlayers(this.doc) };
      return this.sight.shown(t);
    });
    if (!hits) return null;
    const { area, tokens, text } = hits;
    drawEffectArea(g, this.doc.grid, area, tokens, color, this.camera.zoom);
    // Em cima da área; se não couber na tela, embaixo; se nem assim, na borda da tela.
    const { x, y, width, height } = area.bounds;
    const v = this.camera.visibleWorldRect();
    const gap = 20 / this.camera.zoom;
    const lo = v.y + gap, hi = v.y + v.height - gap;
    const top = y - gap, bottom = y + height + gap;
    const at = { x: x + width / 2, y: top >= lo && top <= hi ? top : bottom >= lo && bottom <= hi ? bottom : Math.min(hi, Math.max(lo, top)) };
    return { text, at };
  }

  private setHover(cell: Cell | null) {
    if (sameCell(this.hoverCell, cell)) return;
    this.hoverCell = cell;
    this.events.onHoverCell?.(cell);
    this.invalidate();
  }

  private localPoint(e: PointerEvent | WheelEvent): Point {
    const r = this.app.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /** O cursor do teclado andou, apareceu ou sumiu. */
  private onKeyCursor() {
    const { visible, at, point } = this.keyCursor;
    this.setHover(visible ? at : null);
    if (visible && point) this.reveal(point);
    this.invalidate();
  }

  /** Anda com a câmera só o bastante para o ponto, e uma célula e meia em volta, caberem na tela. */
  private reveal(p: Point) {
    const v = this.camera.visibleWorldRect();
    const b = this.doc.grid.worldBounds();
    const m = Math.min(this.doc.grid.cellSize * 1.5, v.width / 3, v.height / 3);
    const shift = (at: number, view: number, size: number, lo: number, hi: number) =>
      Math.min(0, Math.max(at - m, lo) - view) + Math.max(0, Math.min(at + m, hi) - (view + size));
    const dx = shift(p.x, v.x, v.width, b.x, b.x + b.width), dy = shift(p.y, v.y, v.height, b.y, b.y + b.height);
    if (!dx && !dy) return;
    this.camera.x += dx;
    this.camera.y += dy;
    this.afterCameraChange();
  }

  /** Teclas do mapa com foco: andar, usar a ferramenta e esticar a seleção. */
  private bindKeyCursor(on: (target: HTMLElement, type: 'keydown' | 'keyup' | 'focus' | 'blur', fn: (e: Event) => void) => void) {
    const canvas = this.app.canvas;
    const cursor = this.keyCursor;
    on(canvas, 'keydown', (ev) => {
      const e = ev as KeyboardEvent;
      // Colando, setas e Enter são do que está sendo colado. Com o 3D na frente, ninguém veria o cursor.
      if (e.metaKey || this.effectsPaused || this.drag || this.editor.getState().placing) return;
      const dir = ARROWS[e.key];
      const panTool = !this.editor.toolEdits;
      const mods = { shift: e.shiftKey, alt: e.altKey };
      if (dir) {
        // Ctrl + setas (ou a ferramenta Mover mapa) movem a câmera, como quando o foco está fora do mapa.
        if (e.altKey) return;
        if (e.ctrlKey || (panTool && !e.shiftKey)) { this.camera.panBy(-dir.x * PAN_STEP, -dir.y * PAN_STEP); this.afterCameraChange(); }
        else cursor.move(dir, mods);
      } else if (e.key === 'Enter' && !e.ctrlKey && !panTool) { if (!e.repeat) cursor.press(mods); }
      else if (!(e.key === 'Escape' && cursor.cancel())) return;
      e.preventDefault();
      // Os atalhos da janela não podem usar a mesma tecla de novo.
      e.stopPropagation();
    });
    on(canvas, 'keyup', (e) => { if ((e as KeyboardEvent).key === 'Enter') cursor.release(); });
    on(canvas, 'focus', () => { if (!this.drag && this.editor.toolEdits && canvas.matches(':focus-visible')) cursor.show(); });
    on(canvas, 'blur', () => cursor.leave());
  }

  /** A ferramenta do jogador mudou. */
  refreshCursor() { this.updateCursor(); }

  private updateCursor() {
    // Antes de o PixiJS iniciar, ler app.canvas dá erro (o mapa da sala pode chegar antes).
    if (!(this.app as { renderer?: unknown }).renderer) return;
    const canvas = this.app.canvas;
    if (this.drag?.kind === 'pan' || this.drag?.kind === 'token') canvas.style.cursor = 'grabbing';
    else if (!this.spaceDown && this.marker && this.marker.mode !== 'mover') canvas.style.cursor = 'crosshair';
    else if (!this.spaceDown && this.lastPointer && this.mover?.hit(this.lastPointer)) canvas.style.cursor = 'move';
    else if (this.spaceDown || !this.toolEdits) canvas.style.cursor = 'grab';
    else if (this.editor.getState().placing) canvas.style.cursor = 'copy';
    else if (this.editor.getState().tool === 'select') canvas.style.cursor = 'default';
    else if (this.altDown && this.editor.eyedropper) canvas.style.cursor = EYEDROPPER_CURSOR;
    else if (!this.editor.toolLayerEditable) canvas.style.cursor = 'not-allowed';
    else canvas.style.cursor = 'crosshair';
  }

  /** Com Selecionar (e sem nada para colar), o dedo no vazio arrasta o mapa e o toque longo abre o menu. */
  private get selecting() {
    const { tool, placing } = this.editor.getState();
    return tool === 'select' && !placing;
  }

  private startHold() {
    const d = this.drag;
    if (d?.kind !== 'press' || !this.selecting) return;
    this.drag = { kind: 'hold', pointerId: d.pointerId, start: d.start };
    const at = this.camera.screenToWorld(d.start);
    const target = this.editor.holdAt(at);
    const r = this.app.canvas.getBoundingClientRect();
    navigator.vibrate?.(15);
    this.events.onHoldMenu?.({ x: r.left + d.start.x, y: r.top + d.start.y, at, target });
    this.invalidate();
  }

  /** O dedo saiu do lugar: decide se arrasta o mapa, usa a ferramenta ou começa uma seleção em área. */
  private startTouchDrag(d: { kind: 'press' | 'hold'; pointerId: number; start: Point }, p: Point, e: PointerEvent) {
    window.clearTimeout(this.holdTimer);
    const from = this.camera.screenToWorld(d.start);
    if (d.kind === 'press' && this.selecting && !this.editor.grabs(from)) {
      this.drag = { kind: 'pan', pointerId: d.pointerId, last: p };
      this.camera.panBy(p.x - d.start.x, p.y - d.start.y);
      this.afterCameraChange();
      this.updateCursor();
      return;
    }
    if (d.kind === 'hold') {
      this.events.onHoldMenu?.(null);
      this.editor.startBox(from);
    } else this.editor.pointerDown(from, mods(e));
    this.drag = { kind: 'tool', pointerId: d.pointerId, since: e.timeStamp };
    this.editor.pointerMove(this.camera.screenToWorld(p), mods(e));
  }

  private bindInput() {
    const canvas = this.app.canvas;
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.cleanup.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };

    on(canvas, 'wheel', (e) => {
      e.preventDefault();
      const intensity = e.ctrlKey ? 0.01 : 0.0015;
      this.camera.zoomAt(this.localPoint(e), Math.exp(-e.deltaY * intensity));
      this.afterCameraChange();
    }, { passive: false });

    if (this.mode === 'gm') this.bindKeyCursor(on);

    on(canvas, 'pointerdown', (e) => {
      const p = this.localPoint(e);
      if (this.mode === 'gm' && !this.drag) this.keyCursor.follow(this.camera.screenToWorld(p));
      canvas.focus();
      // O segundo dedo começa a pinça (na tela do jogador, larga o token no lugar de antes).
      const d = this.drag;
      if (d && this.dragTouch && e.pointerType === 'touch' && d.kind !== 'pinch') {
        window.clearTimeout(this.holdTimer);
        if (d.kind === 'hold') this.events.onHoldMenu?.(null);
        if (d.kind === 'tool') {
          // Um traço já longo fica como está (dá para desfazer).
          if (e.timeStamp - d.since < PINCH_GRACE_MS) this.editor.cancelGesture(); else this.editor.pointerUp();
        }
        if (d.kind === 'token') this.mover?.cancelDrag();
        if (d.kind === 'measure') this.marker?.cancel();
        this.drag = { kind: 'pinch', pointerId: d.pointerId, a: d.kind === 'pan' ? d.last : this.tokenTouch, b: p, other: e.pointerId };
        canvas.setPointerCapture(e.pointerId);
        this.updateCursor();
        return;
      }
      if (d) return;
      this.dragTouch = e.pointerType === 'touch';
      // Botão esquerdo usa a ferramenta; meio/direito, Espaço ou a ferramenta Mover arrastam o mapa.
      // Apontando (marker), o dedo não usa a ferramenta.
      const useTool = e.button === 0 && this.toolEdits && !this.spaceDown && (this.marker?.mode ?? 'mover') === 'mover';
      canvas.setPointerCapture(e.pointerId);
      if (useTool && this.dragTouch) {
        this.drag = { kind: 'press', pointerId: e.pointerId, start: p };
        this.tokenTouch = p;
        window.clearTimeout(this.holdTimer);
        if (this.selecting) this.holdTimer = window.setTimeout(() => this.startHold(), HOLD_MS);
      } else if (useTool) {
        this.drag = { kind: 'tool', pointerId: e.pointerId, since: e.timeStamp };
        this.editor.pointerDown(this.camera.screenToWorld(p), mods(e));
      } else if (e.button === 0 && !this.spaceDown && this.marker?.mode === 'apontar') {
        this.drag = { kind: 'tap', pointerId: e.pointerId, start: p };
        this.tokenTouch = p;
      } else if (e.button === 0 && !this.spaceDown && this.marker?.mode === 'medir' && this.marker.start(this.camera.screenToWorld(p))) {
        this.drag = { kind: 'measure', pointerId: e.pointerId };
        this.tokenTouch = p;
      } else if (e.button === 0 && !this.spaceDown && this.mover?.grab(this.camera.screenToWorld(p), e.pointerType === 'touch' ? TOUCH_RADIUS_PX / this.camera.zoom : 0)) {
        this.drag = { kind: 'token', pointerId: e.pointerId };
        this.tokenTouch = p;
      } else {
        this.drag = { kind: 'pan', pointerId: e.pointerId, last: p };
      }
      this.updateCursor();
    });

    on(canvas, 'pointermove', (e) => {
      const p = this.localPoint(e);
      const d = this.drag;
      if (d?.kind === 'pinch') {
        if (e.pointerId !== d.pointerId && e.pointerId !== d.other) return;
        const a = e.pointerId === d.pointerId ? p : d.a, b = e.pointerId === d.other ? p : d.b;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        this.camera.panBy(mid.x - (d.a.x + d.b.x) / 2, mid.y - (d.a.y + d.b.y) / 2);
        this.camera.zoomAt(mid, Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, Math.hypot(d.a.x - d.b.x, d.a.y - d.b.y)));
        d.a = a;
        d.b = b;
        this.afterCameraChange();
        return;
      }
      if (d && d.pointerId === e.pointerId) {
        if (d.kind === 'pan') {
          this.camera.panBy(p.x - d.last.x, p.y - d.last.y);
          d.last = p;
          this.afterCameraChange();
        } else if (d.kind === 'token') {
          this.tokenTouch = p;
          this.mover?.dragTo(this.camera.screenToWorld(p));
        } else if (d.kind === 'measure') {
          this.tokenTouch = p;
          this.marker?.dragTo(this.camera.screenToWorld(p));
        } else if (d.kind === 'tap') {
          this.tokenTouch = p;
          if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > TAP_SLOP_PX) {
            this.drag = { kind: 'pan', pointerId: d.pointerId, last: p };
            this.updateCursor();
          }
        }
        else if (d.kind === 'press' || d.kind === 'hold') {
          this.tokenTouch = p;
          if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > TAP_SLOP_PX) this.startTouchDrag(d, p, e);
        }
        else {
          this.tokenTouch = p;
          this.editor.pointerMove(this.camera.screenToWorld(p), mods(e));
        }
      }
      const world = this.camera.screenToWorld(p);
      // O navegador repete o último pointermove quando a tela muda: só um movimento de verdade tira o cursor do teclado.
      const still = e.clientX === this.lastClient.x && e.clientY === this.lastClient.y;
      this.lastClient = { x: e.clientX, y: e.clientY };
      if (this.keyCursor.visible && !this.drag) {
        if (still || this.keyCursor.busy) return;
        this.keyCursor.hide();
      }
      this.lastPointer = world;
      this.altDown = e.altKey;
      if (!this.drag && (this.marker?.mode ?? 'mover') === 'mover') this.editor.hover(world, { alt: e.altKey });
      this.setHover(this.doc.grid.worldToCell(this.camera.screenToWorld(p)));
      if (this.mover && !this.drag) this.updateCursor();
    });

    const endDrag = (e: PointerEvent) => {
      const pinch = this.drag;
      if (pinch?.kind === 'pinch' && (e.pointerId === pinch.pointerId || e.pointerId === pinch.other)) {
        // Sobrou um dedo: continua arrastando o mapa com ele.
        const first = e.pointerId === pinch.other;
        this.drag = { kind: 'pan', pointerId: first ? pinch.pointerId : pinch.other, last: first ? pinch.a : pinch.b };
        return;
      }
      if (this.drag?.pointerId !== e.pointerId) return;
      window.clearTimeout(this.holdTimer);
      if (this.drag.kind === 'tool') this.editor.pointerUp(mods(e));
      if (this.drag.kind === 'press' && e.type !== 'pointercancel') {
        this.editor.pointerDown(this.camera.screenToWorld(this.drag.start), mods(e));
        this.editor.pointerUp(mods(e));
      }
      if (this.drag.kind === 'hold') this.invalidate();
      if (this.drag.kind === 'token') { if (e.type === 'pointercancel') this.mover?.cancelDrag(); else this.mover?.drop(); }
      if (this.drag.kind === 'measure') { if (e.type === 'pointercancel') this.marker?.cancel(); else this.marker?.drop(); }
      if (this.drag.kind === 'tap' && e.type !== 'pointercancel') this.marker?.ping(this.camera.screenToWorld(this.drag.start));
      this.drag = null;
      this.updateCursor();
    };
    on(canvas, 'pointerup', endDrag);
    on(canvas, 'pointercancel', endDrag);
    on(canvas, 'pointerleave', () => {
      if (this.drag) return;
      this.lastPointer = null;
      if (this.keyCursor.visible) return;
      this.setHover(null);
      this.editor.hover(null);
    });
    on(canvas, 'contextmenu', (e) => e.preventDefault());

    // Alt muda a prévia de parede para "apagar"; Shift muda a parede para sala.
    const modKey = (e: KeyboardEvent) => {
      if (e.key !== 'Alt') return;
      e.preventDefault();
      const alt = e.type === 'keydown';
      if (alt === this.altDown) return;
      this.altDown = alt;
      this.updateCursor();
      if (this.keyCursor.visible) this.keyCursor.setAlt(alt);
      else if (!this.drag) this.editor.hover(this.lastPointer, { alt });
    };
    on(window, 'keydown', modKey);
    on(window, 'keyup', modKey);
    on(window, 'blur', () => { this.altDown = false; this.spaceDown = false; this.updateCursor(); });

    on(window, 'keydown', (e) => {
      if (isTypingTarget(e.target) || e.ctrlKey || e.metaKey || e.altKey) return;
      const pan = PAN_STEP;
      if (!getA11y().letterShortcuts && ['+', '=', '-', '_', '0'].includes(e.key)) return;
      // Tela do jogador: as setas andam com o personagem (com Shift, movem o mapa).
      const dir = e.shiftKey ? undefined : ARROWS[e.key];
      if (dir && this.mode === 'gm' && this.editor.nudgePaste(dir)) {
        e.preventDefault();
        return;
      }
      if (dir && this.mover?.step(dir)) {
        const own = this.editor.ownToken ? this.doc.tokens.get(this.editor.ownToken) : undefined;
        if (own) this.keepInView(own);
        e.preventDefault();
        return;
      }
      switch (e.key) {
        case '+': case '=': this.zoomIn(); break;
        case '-': case '_': this.zoomOut(); break;
        case '0': this.fitToMap(); break;
        case 'ArrowLeft': this.camera.panBy(pan, 0); this.afterCameraChange(); break;
        case 'ArrowRight': this.camera.panBy(-pan, 0); this.afterCameraChange(); break;
        case 'ArrowUp': this.camera.panBy(0, pan); this.afterCameraChange(); break;
        case 'ArrowDown': this.camera.panBy(0, -pan); this.afterCameraChange(); break;
        case ' ': this.spaceDown = true; this.updateCursor(); break;
        default: return;
      }
      e.preventDefault();
    });
    on(window, 'keyup', (e) => {
      if (e.key === ' ') { this.spaceDown = false; this.updateCursor(); }
    });
    this.updateCursor();
  }
}

const ARROWS: Record<string, Point | undefined> = {
  ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 },
};

function mods(e: PointerEvent) {
  return { shift: e.shiftKey, alt: e.altKey, ...(e.pointerType === 'pen' ? { pressure: e.pressure } : {}) };
}

function isTypingTarget(t: EventTarget | null) {
  return t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName));
}

export function canvasToBlob(canvas: HTMLCanvasElement, type: 'image/png' | 'image/jpeg' | 'image/webp', quality?: number) {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Falha ao gerar a imagem'))), type, quality),
  );
}

/** Cores da seleção em área por tipo (também usadas no painel). */
export const AREA_COLORS = {
  terrain: theme.selection,
  elevation: 0xc8a06a,
  paths: 0x5fd4c4,
  walls: 0xa6e34b,
  objects: 0xffa24a,
  tokens: 0xff5fa2,
  notes: 0xc59bff,
  labels: 0xfff1c9,
  links: 0xffe066,
} as const;

function plural(n: number, one: string, many: string) {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
}

function dashedRect(g: Graphics, r: { x: number; y: number; width: number; height: number }, dash: number, gap: number) {
  const side = (x0: number, y0: number, x1: number, y1: number) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    if (!len) return;
    const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
    for (let d = 0; d < len; d += dash + gap) {
      const e = Math.min(len, d + dash);
      g.moveTo(x0 + ux * d, y0 + uy * d).lineTo(x0 + ux * e, y0 + uy * e);
    }
  };
  side(r.x, r.y, r.x + r.width, r.y);
  side(r.x + r.width, r.y, r.x + r.width, r.y + r.height);
  side(r.x + r.width, r.y + r.height, r.x, r.y + r.height);
  side(r.x, r.y + r.height, r.x, r.y);
}

function dashedCircle(g: Graphics, cx: number, cy: number, r: number, dash: number, gap: number) {
  const steps = Math.max(8, Math.floor((2 * Math.PI * r) / (dash + gap)));
  const da = (2 * Math.PI) / steps;
  const on = da * (dash / (dash + gap));
  for (let i = 0; i < steps; i++) {
    const a0 = i * da;
    g.moveTo(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r).arc(cx, cy, r, a0, a0 + on);
  }
}
