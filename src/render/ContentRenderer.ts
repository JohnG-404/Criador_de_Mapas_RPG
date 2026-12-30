import { Assets, Container, FillPattern, Graphics, GraphicsPath, Matrix, Sprite, Text, Texture } from 'pixi.js';
import type { MapDocument } from '../core/doc/MapDocument';
import { objectAsset, type MapObject, type Token } from '../core/doc/objects';
import { sheetOf } from '../core/doc/layers';
import { LIGHT_POINT, objectLight } from '../core/doc/lighting';
import { EMPTY_LABEL_TEXT, labelBox, labelsForPlayers, setLabelMeasurer, type MapLabel } from '../core/doc/labels';
import { shownToPlayers } from '../core/doc/playerSight';
import { subscribeA11y } from '../ui/a11y/settings';
import { LABEL_FILL, LABEL_STROKE, LABEL_WEIGHT, labelFont } from './labelStyle';
import { IMAGE_WALL_STYLE, wallStyleOf, type WallSegment } from '../core/doc/walls';
import { FLAT_OBJECTS, OBJECT_TEXTURE_URLS, WALL_TEXTURE_URLS } from './objectTextures';
import { TOKEN_ART_URLS, tokenArtKey } from './tokenArt';
import { conditionBadges, conditionIcon, shownConditions, type ConditionBadge } from '../core/sheets/conditionIcons';

const SHADOW = { x: 3, y: 4, alpha: 0.38 };

/**
 * Desenha paredes, portas, objetos e tokens. Cada camada é um Container
 * (para ligar/desligar a visibilidade) e é refeita quando a camada do
 * documento avisa que mudou.
 */
export class ContentRenderer {
  readonly objects = new Container();
  readonly walls = new Container();
  readonly tokens = new Container();
  readonly notes = new Container();
  /** Nomes de salas, ruas e regiões: os jogadores também veem. */
  readonly labels = new Container();
  /** Lugar dos rótulos ainda sem texto (só o mestre vê). */
  readonly emptyLabels = new Container();
  /** Passagens para outros mapas (só o mestre vê). */
  readonly links = new Container();
  /** O que não tem desenho no mapa: paredes da imagem de fundo e pontos de luz (só o mestre vê). */
  readonly imageWalls = new Graphics();
  readonly lightPoints = new Graphics();
  private linkViews = new Map<string, { root: Container; key: string }>();
  private labelViews = new Map<string, { view: Text; key: string }>();
  private noteViews = new Map<string, { root: Container; key: string }>();
  private wallGfx = new Graphics();
  private objectTextures = new Map<string, Texture>();
  private tokenTextures = new Map<string, Texture>();
  private wallPatterns = new Map<string, FillPattern>();
  /** Um container por camada de objetos, com a opacidade e a ordem dela. */
  private sheetViews = new Map<string, Container>();
  private hiddenSheets: ReadonlySet<string> = new Set();
  private objectSprites = new Map<string, { sprite: Sprite; shadow: Sprite | null; key: string }>();
  private tokenViews = new Map<string, { root: Container; key: string }>();
  private unsub: Array<() => void> = [];
  /** Anel dourado sob o token da vez na iniciativa. */
  private turnRing = new Graphics();
  onChange: (() => void) | null = null;

  /** Na janela dos jogadores, só os personagens de jogador mostram a barra de PV. */
  constructor(private doc: MapDocument, private playerView = false) {
    this.walls.addChild(this.wallGfx);
  }

  async load() {
    await loadLabelFonts();
    await Promise.all(
      Object.entries(TOKEN_ART_URLS).map(async ([key, url]) => {
        const tex = await Assets.load<Texture>(url);
        tex.source.scaleMode = 'linear';
        tex.source.autoGenerateMipmaps = true;
        tex.source.updateMipmaps();
        this.tokenTextures.set(key, tex);
      }),
    );
    await Promise.all(
      Object.entries(OBJECT_TEXTURE_URLS).map(async ([key, url]) => {
        const tex = await Assets.load<Texture>(url);
        tex.source.scaleMode = 'linear';
        tex.source.autoGenerateMipmaps = true;
        tex.source.updateMipmaps();
        this.objectTextures.set(key, tex);
      }),
    );
    await Promise.all(
      Object.entries(WALL_TEXTURE_URLS).map(async ([key, url]) => {
        const wallTex = await Assets.load<Texture>(url);
        const pattern = new FillPattern(wallTex, 'repeat');
        const s = (this.doc.grid.cellSize * 2) / wallTex.width;
        pattern.setTransform(new Matrix().scale(s, s));
        this.wallPatterns.set(key, pattern);
      }),
    );
  }

  start() {
    this.drawWalls();
    this.objects.sortableChildren = true;
    this.syncSheets();
    this.syncTokens();
    this.syncNotes();
    this.syncLabels();
    this.syncLinks();
    this.unsub.push(this.doc.labels.onChange(() => { this.syncLabels(); this.onChange?.(); }));
    // A fonte dos rótulos segue a escolha de Acessibilidade.
    this.unsub.push(subscribeA11y(() => { this.syncLabels(); this.onChange?.(); }));
    this.unsub.push(this.doc.notes.onChange(() => { this.syncNotes(); this.onChange?.(); }));
    this.unsub.push(this.doc.links.onChange(() => { this.syncLinks(); this.onChange?.(); }));
    this.unsub.push(this.doc.walls.onChange(() => { this.drawWalls(); this.onChange?.(); }));
    this.unsub.push(this.doc.objects.onChange(() => { this.syncObjects(); this.onChange?.(); }));
    this.unsub.push(this.doc.sheets.onChange(() => { this.syncSheets(); this.onChange?.(); }));
    this.unsub.push(this.doc.assets.onChange(() => this.loadCustomAssets()));
    this.loadCustomAssets();
    this.unsub.push(this.doc.tokens.onChange(() => { this.syncTokens(); this.onChange?.(); }));
    this.unsub.push(this.doc.initiative.onChange(() => { this.drawTurnRing(); this.onChange?.(); }));
  }

  destroy() {
    this.unsub.forEach((fn) => fn());
    this.objects.destroy({ children: true });
    this.walls.destroy({ children: true });
    this.tokens.destroy({ children: true });
    this.notes.destroy({ children: true });
    this.labels.destroy({ children: true });
    this.emptyLabels.destroy({ children: true });
    this.links.destroy({ children: true });
    this.imageWalls.destroy();
    this.lightPoints.destroy();
  }

  /** Troca entre o que o mestre vê e o que os jogadores veem (imagem exportada para eles). */
  setPlayerView(on: boolean) {
    if (on === this.playerView) return;
    this.playerView = on;
    this.syncTokens();
    this.syncLabels();
  }

  /** Decodifica as imagens importadas pelo usuário e cria as texturas. */
  private loadingCustom = new Set<string>();
  private loadCustomAssets() {
    for (const a of this.doc.assets.all()) {
      if (this.objectTextures.has(a.id) || this.loadingCustom.has(a.id)) continue;
      this.loadingCustom.add(a.id);
      const img = new Image();
      img.src = a.data;
      img.decode().then(() => {
        const tex = Texture.from(img);
        tex.source.scaleMode = 'linear';
        this.objectTextures.set(a.id, tex);
        this.loadingCustom.delete(a.id);
        this.syncObjects();
        // Tokens com esta imagem própria foram desenhados antes da textura existir: redesenha.
        for (const t of this.doc.tokens.all()) {
          const v = t.art === a.id ? this.tokenViews.get(t.id) : undefined;
          if (v) { v.root.destroy({ children: true }); this.tokenViews.delete(t.id); }
        }
        this.syncTokens();
        this.onChange?.();
      }).catch(() => this.loadingCustom.delete(a.id));
    }
  }

  // ---- passagens para outros mapas
  private syncLinks() {
    const seen = new Set<string>();
    const cell = this.doc.grid.cellSize;
    for (const l of this.doc.links.all()) {
      seen.add(l.id);
      const key = JSON.stringify(l);
      const existing = this.linkViews.get(l.id);
      if (existing?.key === key) continue;
      existing?.root.destroy({ children: true });
      const root = new Container();
      root.position.set(l.x, l.y);
      const r = cell * 0.36;
      const color = l.target ? 0x2a8f86 : 0x8a8f99;
      const g = new Graphics();
      g.circle(1.5, 2, r).fill({ color: 0x000000, alpha: 0.35 });
      g.circle(0, 0, r).fill(color).stroke({ width: 1.5, color: 0xffffff, alpha: 0.9 });
      // degraus descendo para a direita, com uma seta: "leva a outro lugar"
      const s = r * 0.5;
      g.moveTo(-s * 1.1, -s * 0.9).lineTo(-s * 0.4, -s * 0.9).lineTo(-s * 0.4, -s * 0.2).lineTo(s * 0.3, -s * 0.2).lineTo(s * 0.3, s * 0.5).lineTo(s * 1.1, s * 0.5);
      g.moveTo(-s * 0.9, s * 0.95).lineTo(s * 0.2, s * 0.95).moveTo(-0.1 * s, s * 0.65).lineTo(s * 0.2, s * 0.95).lineTo(-0.1 * s, s * 1.25);
      g.stroke({ width: Math.max(1, cell * 0.05), color: 0xffffff, cap: 'round', join: 'round' });
      root.addChild(g);
      const text = l.label.trim() || (l.target ? 'Passagem' : 'Passagem sem destino');
      const label = new Text({
        text: text.length > 28 ? text.slice(0, 27) + '…' : text,
        resolution: 4,
        style: { fontFamily: 'system-ui, sans-serif', fontWeight: '600', fontSize: Math.max(7, cell * 0.26), fill: 0xd9fff9, stroke: { color: 0x000000, width: 3, join: 'round' } },
      });
      label.anchor.set(0.5, 0);
      label.position.set(0, r + 2);
      root.addChild(label);
      this.links.addChild(root);
      this.linkViews.set(l.id, { root, key });
    }
    for (const [id, v] of this.linkViews) {
      if (seen.has(id)) continue;
      v.root.destroy({ children: true });
      this.linkViews.delete(id);
    }
  }

  // ---- notas do mestre
  private syncNotes() {
    const seen = new Set<string>();
    const cell = this.doc.grid.cellSize;
    for (const n of this.doc.notes.all()) {
      seen.add(n.id);
      const key = JSON.stringify(n);
      const existing = this.noteViews.get(n.id);
      if (existing?.key === key) continue;
      existing?.root.destroy({ children: true });
      const root = new Container();
      root.position.set(n.x, n.y);
      const s = cell * 0.62;
      const g = new Graphics();
      // papel com a ponta dobrada e um alfinete
      g.poly([-s / 2 + 2, -s / 2 + 3, s / 2 + 2, -s / 2 + 3, s / 2 + 2, s / 2 + 3, -s / 2 + 2, s / 2 + 3]).fill({ color: 0x000000, alpha: 0.35 });
      g.poly([-s / 2, -s / 2, s / 2, -s / 2, s / 2, s / 4, s / 4, s / 2, -s / 2, s / 2]).fill(0xf3e2a4).stroke({ width: 1, color: 0x6b5a2a });
      g.poly([s / 2, s / 4, s / 4, s / 4, s / 4, s / 2]).fill(0xd8c27a).stroke({ width: 1, color: 0x6b5a2a });
      for (let i = 0; i < 3; i++) g.moveTo(-s * 0.32, -s * 0.18 + i * s * 0.18).lineTo(s * (i === 2 ? 0.05 : 0.3), -s * 0.18 + i * s * 0.18);
      g.stroke({ width: 1, color: 0x8a7640, alpha: 0.8 });
      g.circle(0, -s / 2, s * 0.11).fill(0xb8322c).stroke({ width: 0.8, color: 0x4a1210 });
      root.addChild(g);
      const title = n.text.split('\n')[0].trim();
      if (title) {
        const label = new Text({
          text: title.length > 28 ? title.slice(0, 27) + '…' : title,
          resolution: 4,
          style: { fontFamily: 'system-ui, sans-serif', fontWeight: '600', fontSize: Math.max(7, cell * 0.26), fill: 0xfff4cf, stroke: { color: 0x000000, width: 3, join: 'round' } },
        });
        label.anchor.set(0.5, 0);
        label.position.set(0, s / 2 + 2);
        root.addChild(label);
      }
      this.notes.addChild(root);
      this.noteViews.set(n.id, { root, key });
    }
    for (const [id, v] of this.noteViews) {
      if (seen.has(id)) continue;
      v.root.destroy({ children: true });
      this.noteViews.delete(id);
    }
  }

  // ---- rótulos
  private syncLabels() {
    const seen = new Set<string>();
    const family = labelFont();
    // Um nome sob a névoa ou no escuro contaria o que há ali.
    for (const l of this.playerView ? labelsForPlayers(this.doc) : this.doc.labels.all()) {
      seen.add(l.id);
      const key = family + JSON.stringify(l);
      const existing = this.labelViews.get(l.id);
      if (existing?.key === key) continue;
      existing?.view.destroy();
      const view = buildLabel(l, this.doc.grid.cellSize, family);
      (l.text ? this.labels : this.emptyLabels).addChild(view);
      this.labelViews.set(l.id, { view, key });
    }
    for (const [id, v] of this.labelViews) {
      if (seen.has(id)) continue;
      v.view.destroy();
      this.labelViews.delete(id);
    }
  }

  // ---- paredes e portas
  private drawWalls() {
    const g = this.wallGfx.clear();
    const cell = this.doc.grid.cellSize;
    const w = cell * 0.3;
    const all = this.doc.walls.all();
    const walls = all.filter((s) => s.kind === 'wall' && wallStyleOf(s) !== IMAGE_WALL_STYLE);
    this.drawImageWalls(all.filter((s) => s.kind === 'wall' && wallStyleOf(s) === IMAGE_WALL_STYLE));
    const doors = all.filter((s) => s.kind === 'door');
    const path = (segs: WallSegment[], dx: number, dy: number) => { for (const s of segs) g.moveTo(s.a.x + dx, s.a.y + dy).lineTo(s.b.x + dx, s.b.y + dy); };
    if (walls.length) {
      path(walls, SHADOW.x, SHADOW.y);
      g.stroke({ width: w + 3, color: 0x000000, alpha: SHADOW.alpha, cap: 'round', join: 'round' });
      path(walls, 0, 0);
      g.stroke({ width: w + 3, color: 0x221d18, cap: 'round', join: 'round' });
      // Um traço por tema, cada um com a sua textura.
      const byStyle = new Map<string, WallSegment[]>();
      for (const s of walls) {
        const k = wallStyleOf(s);
        byStyle.set(k, [...(byStyle.get(k) ?? []), s]);
      }
      for (const [style, segs] of byStyle) {
        path(segs, 0, 0);
        const pattern = this.wallPatterns.get(style);
        if (pattern) g.stroke({ width: w, fill: pattern, cap: 'round', join: 'round' });
        else g.stroke({ width: w, color: 0x6d6a63, cap: 'round', join: 'round' });
      }
      path(walls, 0, 0);
      g.stroke({ width: w, color: 0x000000, alpha: 0.12, cap: 'round', join: 'round' });
    }
    for (const d of doors) this.drawDoor(g, d, cell);
  }

  /** Linha fina sobre a parede que já está desenhada na imagem. */
  private drawImageWalls(walls: WallSegment[]) {
    const g = this.imageWalls.clear();
    if (this.playerView || !walls.length) return;
    const cell = this.doc.grid.cellSize;
    for (const [width, color, alpha] of [[0.12, 0x0b1620, 0.55], [0.05, 0x5fd4ff, 0.95]]) {
      for (const s of walls) g.moveTo(s.a.x, s.a.y).lineTo(s.b.x, s.b.y);
      g.stroke({ width: cell * width, color, alpha, cap: 'round', join: 'round' });
    }
  }

  private drawLightPoints() {
    const g = this.lightPoints.clear();
    if (this.playerView) return;
    const r = this.doc.grid.cellSize * 0.13;
    for (const o of this.doc.objects.all()) {
      if (o.asset !== LIGHT_POINT || this.hiddenSheets.has(sheetOf(this.doc.sheets, o))) continue;
      const light = objectLight(o)!;
      const color = light.off ? 0x8a8f99 : light.color;
      for (let i = 0; i < 8; i++) {
        const c = Math.cos((i * Math.PI) / 4), s = Math.sin((i * Math.PI) / 4);
        g.moveTo(o.x + c * r * 1.45, o.y + s * r * 1.45).lineTo(o.x + c * r * 2.1, o.y + s * r * 2.1);
      }
      g.stroke({ width: r * 0.7, color: 0x000000, alpha: 0.7, cap: 'round' });
      for (let i = 0; i < 8; i++) {
        const c = Math.cos((i * Math.PI) / 4), s = Math.sin((i * Math.PI) / 4);
        g.moveTo(o.x + c * r * 1.45, o.y + s * r * 1.45).lineTo(o.x + c * r * 2.1, o.y + s * r * 2.1);
      }
      g.stroke({ width: r * 0.35, color, cap: 'round' });
      g.circle(o.x, o.y, r).fill(color).stroke({ width: r * 0.25, color: 0x000000, alpha: 0.8 });
    }
  }

  private drawDoor(g: Graphics, d: WallSegment, cell: number) {
    const dx = d.b.x - d.a.x;
    const dy = d.b.y - d.a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1) return;
    const ux = dx / len, uy = dy / len;  // ao longo da porta
    const nx = -uy, ny = ux;             // perpendicular
    const t = cell * 0.17;               // espessura
    const jamb = cell * 0.12;
    const quad = (s0: number, s1: number, half: number) => [
      d.a.x + ux * s0 + nx * half, d.a.y + uy * s0 + ny * half,
      d.a.x + ux * s1 + nx * half, d.a.y + uy * s1 + ny * half,
      d.a.x + ux * s1 - nx * half, d.a.y + uy * s1 - ny * half,
      d.a.x + ux * s0 - nx * half, d.a.y + uy * s0 - ny * half,
    ];
    if (d.open) {
      // Porta aberta: a folha gira ~80° em torno da dobradiça (lado "a"), para dentro do lado +n.
      const ang = (80 * Math.PI) / 180;
      const vx = ux * Math.cos(ang) + nx * Math.sin(ang);
      const vy = uy * Math.cos(ang) + ny * Math.sin(ang);
      const wx = -vy, wy = vx;
      const hx = d.a.x + ux * jamb, hy = d.a.y + uy * jamb;
      const L = len - jamb * 2;
      const leaf = [
        hx + wx * t / 2, hy + wy * t / 2, hx + vx * L + wx * t / 2, hy + vy * L + wy * t / 2,
        hx + vx * L - wx * t / 2, hy + vy * L - wy * t / 2, hx - wx * t / 2, hy - wy * t / 2,
      ];
      g.poly(leaf.map((v, i) => v + (i % 2 ? SHADOW.y : SHADOW.x))).fill({ color: 0x000000, alpha: SHADOW.alpha });
      g.poly(leaf).fill(0x7a5230).stroke({ width: 1.2, color: 0x2b1a0e });
      // arco tracejado indicando o giro
      g.moveTo(hx + ux * L, hy + uy * L)
        .arc(hx, hy, L, Math.atan2(uy, ux), Math.atan2(vy, vx))
        .stroke({ width: 0.8, color: 0x2b1a0e, alpha: 0.35 });
    } else {
      const shadowed = quad(jamb, len - jamb, t / 2).map((v, i) => v + (i % 2 ? SHADOW.y : SHADOW.x));
      g.poly(shadowed).fill({ color: 0x000000, alpha: SHADOW.alpha });
      g.poly(quad(jamb, len - jamb, t / 2)).fill(0x7a5230).stroke({ width: 1.2, color: 0x2b1a0e });
      // tábuas
      const planks = 3;
      for (let i = 1; i < planks; i++) {
        const off = -t / 2 + (t * i) / planks;
        g.moveTo(d.a.x + ux * jamb + nx * off, d.a.y + uy * jamb + ny * off)
          .lineTo(d.a.x + ux * (len - jamb) + nx * off, d.a.y + uy * (len - jamb) + ny * off);
      }
      g.stroke({ width: 0.8, color: 0x3d2614, alpha: 0.8 });
    }
    // batentes de pedra nas pontas
    for (const [s0, s1] of [[0, jamb], [len - jamb, len]]) {
      g.poly(quad(s0, s1, cell * 0.18)).fill(0x5d5953).stroke({ width: 1.2, color: 0x221d18 });
    }
    // maçaneta
    if (!d.open) {
      const k = len - jamb - cell * 0.18;
      g.circle(d.a.x + ux * k + nx * t * 0.25, d.a.y + uy * k + ny * t * 0.25, cell * 0.035).fill(0xc9a548);
    }
  }

  // ---- camadas de objetos
  /** Opacidade e ordem das camadas; os objetos de uma que sumiu vão para outra. */
  private syncSheets() {
    const sheets = this.doc.sheets.ofKind('objects');
    sheets.forEach((s, i) => {
      let view = this.sheetViews.get(s.id);
      if (!view) {
        view = new Container();
        view.sortableChildren = true;
        view.visible = !this.hiddenSheets.has(s.id);
        this.objects.addChild(view);
        this.sheetViews.set(s.id, view);
      }
      view.alpha = s.opacity;
      view.zIndex = i;
    });
    this.syncObjects();
    for (const [id, view] of this.sheetViews) {
      if (sheets.some((s) => s.id === id)) continue;
      view.destroy();
      this.sheetViews.delete(id);
    }
  }

  /** Camadas de objetos que o mestre ocultou na tela dele. */
  setHiddenSheets(hidden: ReadonlySet<string>) {
    this.hiddenSheets = hidden;
    for (const [id, view] of this.sheetViews) view.visible = !hidden.has(id);
    this.drawLightPoints();
  }

  // ---- objetos
  private syncObjects() {
    this.drawLightPoints();
    const items = this.doc.objects.all();
    const seen = new Set<string>();
    items.forEach((o, index) => {
      seen.add(o.id);
      const key = JSON.stringify(o);
      let view = this.objectSprites.get(o.id);
      if (!view) {
        const tex = this.objectTextures.get(o.asset);
        if (!tex) return;
        const shadow = FLAT_OBJECTS.has(o.asset) ? null : new Sprite(tex);
        if (shadow) { shadow.tint = 0x000000; shadow.alpha = SHADOW.alpha; shadow.anchor.set(0.5); }
        const sprite = new Sprite(tex);
        sprite.anchor.set(0.5);
        view = { sprite, shadow, key: '' };
        this.objectSprites.set(o.id, view);
      }
      const host = this.sheetViews.get(sheetOf(this.doc.sheets, o));
      if (host && view.sprite.parent !== host) {
        if (view.shadow) host.addChild(view.shadow);
        host.addChild(view.sprite);
      }
      if (view.key !== key) this.placeObject(view, o);
      view.key = key;
      // ordem de desenho: tapetes no fundo, depois a ordem de criação
      const z = (FLAT_OBJECTS.has(o.asset) ? 0 : 10_000) + index * 2;
      if (view.shadow) view.shadow.zIndex = z;
      view.sprite.zIndex = z + 1;
    });
    for (const [id, view] of this.objectSprites) {
      if (seen.has(id)) continue;
      view.sprite.destroy();
      view.shadow?.destroy();
      this.objectSprites.delete(id);
    }
  }

  private placeObject(view: { sprite: Sprite; shadow: Sprite | null }, o: MapObject) {
    const a = objectAsset(o.asset);
    if (!a) return;
    const cell = this.doc.grid.cellSize;
    for (const s of [view.sprite, view.shadow]) {
      if (!s) continue;
      s.width = a.w * cell * o.scale;
      s.height = a.h * cell * o.scale;
      s.scale.x = Math.abs(s.scale.x) * (o.flip ? -1 : 1);
      s.rotation = (o.rot * Math.PI) / 180;
      s.position.set(o.x, o.y);
    }
    if (view.shadow) view.shadow.position.set(o.x + SHADOW.x * o.scale * 1.4, o.y + SHADOW.y * o.scale * 1.4);
  }

  /** Desenho solto dos objetos, tokens e rótulos que estão sendo colados. Quem chama destrói. */
  buildGhost(objects: MapObject[], tokens: Token[], labels: MapLabel[]): Container {
    const root = new Container();
    const cell = this.doc.grid.cellSize;
    for (const o of [...objects].sort((a, b) => Number(FLAT_OBJECTS.has(b.asset)) - Number(FLAT_OBJECTS.has(a.asset)))) {
      const a = objectAsset(o.asset);
      const tex = this.objectTextures.get(o.asset);
      if (!a) continue;
      if (tex) {
        const sprite = new Sprite(tex);
        sprite.anchor.set(0.5);
        this.placeObject({ sprite, shadow: null }, o);
        root.addChild(sprite);
      } else {
        // Sem desenho no mapa (ponto de luz) ou imagem própria que este mapa ainda não tem: só o lugar.
        const w = a.w * cell * o.scale, h = a.h * cell * o.scale;
        const g = new Graphics().rect(-w / 2, -h / 2, w, h).fill({ color: 0xffffff, alpha: 0.35 }).stroke({ width: 2, color: 0xffffff });
        g.position.set(o.x, o.y);
        g.rotation = (o.rot * Math.PI) / 180;
        root.addChild(g);
      }
    }
    for (const t of tokens) root.addChild(this.buildToken(t));
    for (const l of labels) root.addChild(buildLabel(l, cell, labelFont()));
    return root;
  }

  // ---- tokens
  private syncTokens() {
    const seen = new Set<string>();
    // Os jogadores não veem quem está na névoa ou no escuro (a janela deles recebe o mapa de novo a cada edição).
    const shown = this.playerView ? shownToPlayers(this.doc) : () => true;
    for (const t of this.doc.tokens.all()) {
      if (!shown(t)) continue;
      seen.add(t.id);
      // A barra de PV depende de quem está vendo.
      const key = `${this.playerView}${JSON.stringify(t)}`;
      const existing = this.tokenViews.get(t.id);
      if (existing?.key === key) continue;
      existing?.root.destroy({ children: true });
      const root = this.buildToken(t);
      this.tokens.addChild(root);
      this.tokenViews.set(t.id, { root, key });
    }
    for (const [id, v] of this.tokenViews) {
      if (seen.has(id)) continue;
      v.root.destroy({ children: true });
      this.tokenViews.delete(id);
    }
    this.drawTurnRing();
  }

  private drawTurnRing() {
    const g = this.turnRing;
    g.clear();
    if (g.parent !== this.tokens) this.tokens.addChildAt(g, 0);
    const ini = this.doc.initiative.get();
    const t = ini.entries.length > 1 || ini.round > 1 ? this.doc.tokens.get(ini.entries[ini.turn]?.id ?? '') : undefined;
    // O anel de um inimigo escondido contaria onde ele está.
    if (!t || !this.tokenViews.has(t.id)) return;
    const r = (t.size * this.doc.grid.cellSize) / 2 * 0.9;
    g.circle(t.x, t.y, r + 5).stroke({ color: 0x000000, width: 5, alpha: 0.5 });
    g.circle(t.x, t.y, r + 5).stroke({ color: 0xf2c14e, width: 3 });
  }

  private buildToken(t: Token) {
    const cell = this.doc.grid.cellSize;
    const r = (t.size * cell) / 2 * 0.9;
    const root = new Container();
    root.position.set(t.x, t.y);
    const g = new Graphics();
    g.circle(SHADOW.x, SHADOW.y, r).fill({ color: 0x000000, alpha: 0.4 });
    g.circle(0, 0, r).fill(0x1b1712);
    g.circle(0, 0, r - 1.5).fill(0xd8c38a);
    const artKey = tokenArtKey(t);
    const art = artKey ? (this.tokenTextures.get(artKey) ?? this.objectTextures.get(artKey)) : undefined;
    if (art) {
      // Retrato: anel na cor do token e fundo escuro, arte recortada no círculo.
      g.circle(0, 0, r - 1.5).fill(t.color);
      g.circle(0, 0, r - Math.max(3, r * 0.14)).fill(0x2b3324);
      root.addChild(g);
      const inner = r - Math.max(3, r * 0.14);
      const sprite = new Sprite(art);
      sprite.anchor.set(0.5);
      sprite.width = sprite.height = inner * 2 * 1.04;
      const mask = new Graphics().circle(0, 0, inner).fill(0xffffff);
      sprite.mask = mask;
      root.addChild(sprite, mask);
    } else {
      g.circle(0, 0, r - 3.5).fill(t.color);
      // brilho sutil em cima à esquerda, para parecer uma ficha
      g.circle(-r * 0.3, -r * 0.35, r * 0.45).fill({ color: 0xffffff, alpha: 0.12 });
      root.addChild(g);
    }
    if (t.sheet && (!this.playerView || t.pc)) root.addChild(hpBar(t.sheet.hp, t.sheet.hpMax, r));
    const badges = conditionBadges(shownConditions(t, this.playerView), r, cell);
    // Os selos passam um pouco da borda de baixo: o nome desce junto.
    const under = badges[0]?.r ?? 0;
    const addBadges = () => { for (const b of badges) root.addChild(conditionBadge(b)); };
    if (art) {
      addBadges();
      if (t.name.length) {
        const name = nameLabel(t.name, cell, r);
        name.y += under;
        root.addChild(name);
      }
      return root;
    }
    const label = new Text({
      text: initials(t.name),
      resolution: 4,
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontWeight: '700',
        fontSize: Math.max(8, r * 0.85),
        fill: 0xffffff,
        stroke: { color: 0x000000, width: 2, join: 'round' },
      },
    });
    label.anchor.set(0.5);
    root.addChild(label);
    addBadges();
    if (t.name.length > 2) {
      const name = new Text({
        text: t.name,
        resolution: 4,
        style: { fontFamily: 'system-ui, sans-serif', fontWeight: '600', fontSize: Math.max(7, cell * 0.28), fill: 0xffffff, stroke: { color: 0x000000, width: 3, join: 'round' } },
      });
      name.anchor.set(0.5, 0);
      name.position.set(0, r + 2 + under);
      root.addChild(name);
    }
    return root;
  }
}

/** Maior lado (px) da textura de um rótulo: acima disso muitas GPUs falham. */
const MAX_LABEL_TEXTURE = 4096;

/** O PixiJS desenha o texto uma vez só: a fonte precisa estar pronta antes. */
async function loadLabelFonts() {
  await Promise.all(['Cinzel', '"Atkinson Hyperlegible"'].map((f) => document.fonts.load(`${LABEL_WEIGHT} 32px ${f}`, 'Aãç').catch(() => [])));
}

let measureCtx: CanvasRenderingContext2D | null = null;
setLabelMeasurer((text) => {
  measureCtx ??= document.createElement('canvas').getContext('2d')!;
  measureCtx.font = `${LABEL_WEIGHT} 100px ${labelFont()}`;
  return measureCtx.measureText(text).width / 100;
});

/** Texto claro com contorno escuro: dá para ler sobre qualquer terreno. */
function buildLabel(l: MapLabel, cell: number, fontFamily: string) {
  const fontSize = l.size * cell;
  const { w } = labelBox(l, cell);
  const text = new Text({
    text: l.text || EMPTY_LABEL_TEXT,
    resolution: Math.min(4, MAX_LABEL_TEXTURE / (w + fontSize)),
    style: { fontFamily, fontWeight: LABEL_WEIGHT, fontSize, padding: fontSize * 0.2, fill: LABEL_FILL, stroke: { color: LABEL_STROKE.color, width: fontSize * LABEL_STROKE.width, join: 'round' } },
  });
  text.anchor.set(0.5);
  text.position.set(l.x, l.y);
  text.rotation = (l.rot * Math.PI) / 180;
  if (!l.text) text.alpha = 0.55;
  return text;
}

/** Selo redondo escuro com o desenho da condição em branco (ou "+N"). */
function conditionBadge(b: ConditionBadge) {
  const root = new Container();
  root.position.set(b.x, b.y);
  root.addChild(new Graphics().circle(0, 0, b.r).fill(0x14110e).stroke({ color: 0xf1e8d0, width: b.r * 0.14 }));
  if (b.name === undefined) {
    const more = new Text({ text: `+${b.more}`, resolution: 8, style: { fontFamily: 'system-ui, sans-serif', fontWeight: '700', fontSize: b.r * 1.15, fill: 0xffffff } });
    more.anchor.set(0.5);
    root.addChild(more);
    return root;
  }
  // O caminho é desenhado numa caixa de 24×24 centrada no selo.
  const icon = new Graphics().path(new GraphicsPath(conditionIcon(b.name))).stroke({ color: 0xffffff, width: 2.6, cap: 'round', join: 'round' });
  icon.pivot.set(12, 12);
  icon.scale.set((b.r * 1.4) / 24);
  root.addChild(icon);
  return root;
}

/** Barra de PV logo acima do token: verde, amarela e vermelha conforme cai. */
function hpBar(hp: number, max: number, r: number) {
  const k = Math.max(0, Math.min(1, hp / Math.max(1, max)));
  const w = r * 1.5, h = Math.max(3, r * 0.16);
  const g = new Graphics();
  g.roundRect(-w / 2 - 1, -r - h - 3, w + 2, h + 2, 2).fill({ color: 0x000000, alpha: 0.75 });
  if (k > 0) g.roundRect(-w / 2, -r - h - 2, w * k, h, 1.5).fill(k > 0.5 ? 0x4caf50 : k > 0.25 ? 0xe0b030 : 0xd9412f);
  return g;
}

function nameLabel(text: string, cell: number, r: number) {
  const name = new Text({
    text,
    resolution: 4,
    style: { fontFamily: 'system-ui, sans-serif', fontWeight: '600', fontSize: Math.max(7, cell * 0.28), fill: 0xffffff, stroke: { color: 0x000000, width: 3, join: 'round' } },
  });
  name.anchor.set(0.5, 0);
  name.position.set(0, r + 2);
  return name;
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.length <= 2 ? name.toUpperCase() : name[0].toUpperCase();
}
