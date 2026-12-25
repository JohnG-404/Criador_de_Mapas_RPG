import {
  BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, GreaterDepth, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial,
  PlaneGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector3, type Material, type PerspectiveCamera, type Texture,
} from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import { ELEV_ZERO } from '../core/doc/elevation';
import type { MapLabel } from '../core/doc/labels';
import type { MapDocument } from '../core/doc/MapDocument';
import type { Point } from '../core/grid/GridSystem';
import { describeArea } from '../core/tools/areaHits';
import type { AreaShape, EffectArea } from '../core/tools/effectArea';
import { LABEL_FILL, LABEL_STROKE, LABEL_WEIGHT, labelFont } from '../render/labelStyle';
import { makeSurface } from './sceneData';

/** Área de efeito a desenhar: a do mestre ou a de um jogador (com o nome dele). */
export interface AreaMark {
  shape: AreaShape;
  a: Point;
  b: Point;
  color: string;
  /** Cor do texto da etiqueta. */
  ink: string;
  name?: string;
}

/** Altura do chão, em células, num ponto em células. */
type Height = (x: number, z: number) => number;

/** Folga acima do chão, em células: evita que o desenho pisque com ele. */
const LIFT = 0.05;
/** Quanto do desenho aparece através das paredes, objetos e miniaturas. */
const GHOST = 0.3;
const FILL_ALPHA = 0.32;
/** Acima disto, as células saem sem contorno próprio e com menos vértices. */
const MAX_DETAILED = 3000;
/** Lado da letra na textura (px) e largura máxima dela. */
const LABEL_PX = 128;
const LABEL_TEX_MAX = 4096;
/** Folga em volta do texto, em alturas de letra (cabe o contorno e os acentos). */
const LABEL_PAD = 0.3;
const LABEL_LINE = 1.25;

/**
 * Rótulos e áreas de efeito, deitados sobre o chão da vista 3D. O que uma
 * parede ou miniatura encobre continua visível, mais fraco. Não recebem luz:
 * num mapa escuro o mestre ainda precisa ler.
 */
export class Overlays3D {
  readonly group = new Group();
  private labels = new Group();
  private areas = new Group();
  private texts: { label: MapLabel; tex: Texture; flipped: boolean }[] = [];
  private pixelSprites: { sprite: Sprite; w: number; h: number }[] = [];
  private marks: readonly AreaMark[] = [];
  private showLabels = true;
  private showTokens = true;
  private stale = { labels: true, areas: true };
  private height: Height | null = null;
  private flat = true;
  private up = new Vector3();

  constructor(private anisotropy: number) { this.group.add(this.labels, this.areas); }

  /** Camadas ligadas no 2D: rótulos, e tokens (sem ela os atingidos não são destacados). */
  setVisible(labels: boolean, tokens: boolean) {
    this.showLabels = labels;
    this.showTokens = tokens;
    this.stale.labels = this.stale.areas = true;
  }
  setAreas(marks: readonly AreaMark[]) { this.marks = marks; this.stale.areas = true; }
  labelsChanged() { this.stale.labels = true; }
  areasChanged() { this.stale.areas = true; }
  /** O relevo mudou, ou o mapa é outro. */
  groundChanged() { this.height = null; this.stale.labels = this.stale.areas = true; }

  /** Refaz o que mudou e acerta o que depende da câmera. Chamado antes de cada quadro. */
  update(doc: MapDocument, camera: PerspectiveCamera, viewHeight: number, dataset: DOMStringMap) {
    if (this.stale.labels || this.stale.areas) this.height ??= this.ground(doc);
    if (this.stale.labels) {
      clear(this.labels);
      this.texts = [];
      // Só o mestre abre a vista 3D, então valem as regras da tela dele: todos os rótulos. Os vazios são só um lembrete do editor 2D.
      const list = this.showLabels ? doc.labels.all().filter((l) => l.text) : [];
      for (const l of list) this.addLabel(l, doc.grid.cellSize);
      dataset.labels = list.map((l) => l.text).join('|');
    }
    if (this.stale.areas) {
      clear(this.areas);
      this.pixelSprites = [];
      dataset.areas = this.marks.map((m) => this.addArea(doc, m)).filter(Boolean).join('|');
    }
    this.stale.labels = this.stale.areas = false;

    // Etiquetas e selos têm tamanho fixo na tela, como no 2D.
    const k = (2 * Math.tan((camera.fov * Math.PI) / 360)) / viewHeight;
    for (const s of this.pixelSprites) s.sprite.scale.set(s.w * k, s.h * k, 1);
    // O three.js só atualiza a matriz da câmera ao desenhar, e o giro do texto é decidido antes.
    camera.updateMatrixWorld();
    this.up.setFromMatrixColumn(camera.matrixWorld, 1).setY(0).normalize();
    for (const t of this.texts) {
      const flipped = labelFlipped(t.label.rot, this.up, t.flipped);
      if (flipped === t.flipped) continue;
      t.flipped = flipped;
      t.tex.rotation = flipped ? Math.PI : 0;
    }
  }

  dispose() { clear(this.labels); clear(this.areas); }

  private ground(doc: MapDocument): Height {
    const { grid, elevation } = doc;
    this.flat = true;
    for (let r = 0; r < grid.rows && this.flat; r++) {
      for (let c = 0; c < grid.cols; c++) if (elevation.get(c, r) !== ELEV_ZERO) { this.flat = false; break; }
    }
    if (this.flat) return () => LIFT;
    // Sem descontar a água: o desenho passa por cima dela.
    const surface = makeSurface(doc, true);
    return (x, z) => surface(x * grid.cellSize, z * grid.cellSize) + LIFT;
  }

  private addLabel(l: MapLabel, cell: number) {
    const { tex, w, h } = labelTexture(l.text);
    tex.anisotropy = this.anisotropy;
    const width = w * l.size, depth = h * l.size;
    const seg = (n: number) => (this.flat ? 1 : Math.min(200, Math.ceil(n * 2)));
    const g = new PlaneGeometry(width, depth, seg(width), seg(depth));
    g.rotateX(-Math.PI / 2);
    g.rotateY((-l.rot * Math.PI) / 180);
    g.translate(l.x / cell, 0, l.y / cell);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.height!(pos.getX(i), pos.getZ(i)));
    this.addTwice(this.labels, 6, (extra) => new Mesh(g, new MeshBasicMaterial({ map: tex, toneMapped: false, fog: false, ...extra })), 1);
    this.texts.push({ label: l, tex, flipped: false });
  }

  /** Desenha a área e devolve o texto da etiqueta (null sem tamanho ainda). */
  private addArea(doc: MapDocument, m: AreaMark): string | null {
    const hits = describeArea(doc, m.shape, m.a, m.b, 'gm', () => this.showTokens);
    if (!hits) return null;
    const { area, tokens } = hits;
    const cell = doc.grid.cellSize;
    const height = this.height!;
    const color = new Color(m.color);
    const { fill, edges } = areaCells(doc, area, height, !this.flat);
    const flat = { color, toneMapped: false, fog: false };
    this.addTwice(this.areas, 4, (extra) => new Mesh(fill, new MeshBasicMaterial({ ...flat, ...extra })), FILL_ALPHA);
    if (edges) this.addTwice(this.areas, 4, (extra) => new LineSegments(edges, new LineBasicMaterial({ ...flat, ...extra })), 0.8);

    const ring = (path: Point[], widths: [number, number], alpha: [number, number] = [1, 1]) => {
      const g = new LineSegmentsGeometry();
      g.setPositions(drapeLoop(path.map((p) => ({ x: p.x / cell, y: p.y / cell })), height, !this.flat));
      for (const [i, c] of [new Color(0xffffff), color].entries()) {
        this.addTwice(this.areas, 5, (extra) => new LineSegments2(g, new LineMaterial({ color: c, linewidth: widths[i], toneMapped: false, ...extra })), alpha[i]);
      }
    };
    // Cortada por paredes, o contorno fica mais leve: ele mostra o alcance, e as células, o que é atingido.
    const outline = 'points' in area.outline ? area.outline.points : circle(area.outline.center, area.outline.radius);
    if (area.cut) ring(outline, [4, 2], [0.5, 0.7]); else ring(outline, [6, 3]);
    for (const t of tokens) {
      const r = t.size * cell * 0.5;
      ring(circle(t, r, 40), [7, 3.5]);
      // Além do anel colorido, um selo "!" marca o token atingido.
      const x = (t.x + r * 0.72) / cell, z = (t.y + r * 0.72) / cell;
      this.addSprite(badgeTexture(m.color), new Vector3(x, height(x, z), z), 0.5);
    }
    const text = m.name ? `${m.name} · ${hits.text}` : hits.text;
    const { x, y, width } = area.bounds;
    const lx = (x + width / 2) / cell, lz = y / cell;
    this.addSprite(tagTexture(text, m.color, m.ink), new Vector3(lx, height(lx, lz) + 0.3, lz), 0);
    return text;
  }

  /** Uma vez o que está à vista e outra, mais fraco, o que algo encobre. */
  private addTwice(to: Group, order: number, make: (extra: { transparent: true; opacity: number; depthWrite: false; polygonOffset: true; polygonOffsetFactor: number; polygonOffsetUnits: number; depthFunc?: typeof GreaterDepth }) => Mesh | LineSegments, opacity: number) {
    // O deslocamento evita que o chão, dividido em triângulos diferentes, fure o desenho nas encostas.
    const common = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 } as const;
    const seen = make({ ...common, opacity });
    const hidden = make({ ...common, opacity: opacity * GHOST, depthFunc: GreaterDepth });
    seen.renderOrder = hidden.renderOrder = order;
    // As ordens de desenho já separam as peças; a ordem de criação desempata dentro de cada uma.
    to.add(hidden, seen);
  }

  /** Imagem de tamanho fixo na tela, por cima de tudo. `anchorY`: 0 = a base fica no ponto. */
  private addSprite({ tex, w, h }: PixelTexture, at: Vector3, anchorY: number) {
    const sprite = new Sprite(new SpriteMaterial({ map: tex, depthTest: false, sizeAttenuation: false, toneMapped: false, fog: false }));
    sprite.center.set(0.5, anchorY);
    sprite.position.copy(at);
    sprite.renderOrder = 11;
    this.areas.add(sprite);
    this.pixelSprites.push({ sprite, w, h });
  }
}

/**
 * O texto está de cabeça para baixo para quem olha? `up` é o "para cima" da
 * tela projetado no chão. A folga evita que um texto de lado fique trocando.
 */
export function labelFlipped(rot: number, up: { x: number; z: number }, was: boolean): boolean {
  const r = (rot * Math.PI) / 180;
  const d = Math.sin(r) * up.x - Math.cos(r) * up.z;
  return Math.abs(d) < 0.15 ? was : d < 0;
}

/** Malha das células atingidas, acompanhando o relevo, e as linhas entre elas. */
export function areaCells(doc: MapDocument, area: EffectArea, height: Height, relief: boolean): { fill: BufferGeometry; edges: BufferGeometry | null } {
  const s = doc.grid.cellSize;
  const detailed = area.cells.length <= MAX_DETAILED;
  const fill: number[] = [], edges: number[] = [];
  for (const c of area.cells) {
    const corners = doc.grid.cellPolygon(c).map((p) => ({ x: p.x / s, y: p.y / s }));
    // Com relevo, o meio de cada lado também acompanha o chão (que tem dois passos por célula).
    const rim = relief && detailed ? corners.flatMap((p, i) => { const q = corners[(i + 1) % corners.length]; return [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }]; }) : corners;
    const pts = rim.map((p) => [p.x, height(p.x, p.y), p.y]);
    const mid = doc.grid.cellToWorld(c);
    const m = [mid.x / s, height(mid.x / s, mid.y / s), mid.y / s];
    // Virada para cima qualquer que seja o sentido do polígono.
    const [p, q] = [corners[0], corners[1]];
    const ccw = (p.x - m[0]) * (q.y - m[2]) - (p.y - m[2]) * (q.x - m[0]) < 0;
    pts.forEach((a, i) => {
      const b = pts[(i + 1) % pts.length];
      fill.push(...m, ...(ccw ? a : b), ...(ccw ? b : a));
      if (detailed) edges.push(...a, ...b);
    });
  }
  return { fill: geometry(fill), edges: detailed ? geometry(edges) : null };
}

/** Contorno fechado em pares de pontos (x, y, z) sobre o chão; com relevo, em passos de meia célula. */
export function drapeLoop(path: Point[], height: Height, relief: boolean): number[] {
  const out: number[] = [];
  path.forEach((a, i) => {
    const b = path[(i + 1) % path.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) return;
    const n = relief ? Math.ceil(len * 2) : 1;
    const at = (k: number) => { const x = a.x + ((b.x - a.x) * k) / n, z = a.y + ((b.y - a.y) * k) / n; return [x, height(x, z), z]; };
    for (let k = 0; k < n; k++) out.push(...at(k), ...at(k + 1));
  });
  return out;
}

function circle(c: Point, r: number, n = 96): Point[] {
  return Array.from({ length: n }, (_, i) => ({ x: c.x + r * Math.cos((i / n) * 2 * Math.PI), y: c.y + r * Math.sin((i / n) * 2 * Math.PI) }));
}

function geometry(position: number[]) {
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(position, 3));
}

function clear(g: Group) {
  for (const o of g.children as (Mesh | Sprite)[]) {
    // A geometria dos sprites é única e global no three.js.
    if (!(o instanceof Sprite)) o.geometry.dispose();
    const m = o.material as Material & { map?: Texture | null };
    m.map?.dispose();
    m.dispose();
  }
  g.clear();
}

// ---- texturas

interface PixelTexture { tex: CanvasTexture; w: number; h: number }

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return { c, g: c.getContext('2d')! };
}

function texture(c: HTMLCanvasElement) {
  const tex = new CanvasTexture(c);
  tex.colorSpace = SRGBColorSpace;
  return tex;
}

/** Texto com a letra e as cores do 2D. `w` e `h` são o tamanho da imagem em alturas de letra. */
function labelTexture(text: string): PixelTexture {
  const font = (px: number) => `${LABEL_WEIGHT} ${px}px ${labelFont()}`;
  const probe = canvas(1, 1).g;
  probe.font = font(100);
  const w = probe.measureText(text).width / 100 + LABEL_PAD * 2, h = LABEL_LINE + LABEL_PAD * 2;
  const px = Math.min(LABEL_PX, LABEL_TEX_MAX / w);
  const { c, g } = canvas(w * px, h * px);
  g.font = font(px);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = px * LABEL_STROKE.width;
  g.strokeStyle = LABEL_STROKE.color;
  g.fillStyle = LABEL_FILL;
  g.strokeText(text, c.width / 2, c.height / 2);
  g.fillText(text, c.width / 2, c.height / 2);
  const tex = texture(c);
  tex.center.set(0.5, 0.5);
  return { tex, w, h };
}

/** Etiqueta da área, com a cor de quem a desenhou. `w` e `h` em pixels da tela. */
function tagTexture(text: string, color: string, ink: string): PixelTexture {
  const font = '700 28px system-ui, sans-serif';
  const probe = canvas(1, 1).g;
  probe.font = font;
  const { c, g } = canvas(probe.measureText(text).width + 32, 50);
  g.beginPath();
  g.roundRect(2, 2, c.width - 4, c.height - 4, 10);
  g.fillStyle = color;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = '#fff';
  g.stroke();
  g.font = font;
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, c.width / 2, c.height / 2 + 1);
  return { tex: texture(c), w: c.width / 2, h: c.height / 2 };
}

/** Selo "!" do token atingido, em pixels da tela. */
function badgeTexture(color: string): PixelTexture {
  const { c, g } = canvas(40, 40);
  g.beginPath();
  g.arc(20, 20, 17, 0, Math.PI * 2);
  g.fillStyle = '#fff';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = color;
  g.stroke();
  g.font = '800 26px system-ui, sans-serif';
  g.fillStyle = '#1b1e26';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('!', 20, 21);
  return { tex: texture(c), w: 20, h: 20 };
}
