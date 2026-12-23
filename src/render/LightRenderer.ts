import { AlphaFilter, Color, Container, Graphics, Mesh, MeshGeometry, Texture } from 'pixi.js';
import type { MapDocument } from '../core/doc/MapDocument';
import { mapLights, type Ambient } from '../core/doc/lighting';
import { visibilityPolygon } from '../core/doc/vision';
import { rectangleSegments, type WallSegment } from '../core/doc/walls';

export type LightStyle = 'gm' | 'player';

/** Cor que multiplica o mapa onde não há luz. O mestre precisa continuar enxergando para editar. */
const BASE: Record<LightStyle, Record<Exclude<Ambient, 'claro'>, number>> = {
  gm: { penumbra: 0x9aa0b4, escuro: 0x565c72 },
  player: { penumbra: 0x858ba2, escuro: 0x07080d },
};
/** Visão no escuro: cinza e mais fraca que uma tocha. */
const DARKVISION_COLOR = '#6d7688';
/** Claridade mínima em volta do personagem, para o jogador achar o próprio token no escuro. */
const SELF_COLOR = '#5a5f6c';
/** Quanto a cor da luz clareia ao multiplicar o mapa, para os desenhos não ficarem de uma cor só. */
const WHITEN = 0.35;
/** Sobra além do alcance, a mesma da contagem de células (ver cellsInRadius). */
const REACH_EXTRA = 0.35;

interface Glow { x: number; y: number; radius: number; color: string }

/**
 * Luz e escuridão do 2D: um mapa de luz (cor ambiente + um clarão por fonte,
 * recortado pelas paredes) que multiplica o que está desenhado embaixo.
 * No mapa claro não desenha nada.
 */
export class LightRenderer {
  readonly container = new Container();
  /** O mapa de luz em si, sem a multiplicação (também vira textura na vista 3D). */
  private map = new Container();
  private base = new Graphics();
  private glows = new Map<string, Mesh>();
  private unsub: Array<() => void> = [];
  private pending = true;
  private wallsChanged = false;
  onChange: (() => void) | null = null;

  constructor(private doc: MapDocument, private style: LightStyle) {
    const multiply = new AlphaFilter({ alpha: 1 });
    multiply.blendMode = 'multiply';
    this.container.filters = [multiply];
    this.map.addChild(this.base);
    this.container.addChild(this.map);
    const mark = () => { this.pending = true; this.onChange?.(); };
    this.unsub.push(
      doc.ambient.onChange(mark),
      doc.objects.onChange(mark),
      doc.tokens.onChange(mark),
      doc.walls.onChange(() => { this.wallsChanged = true; mark(); }),
    );
  }

  /** Refaz o que mudou; devolve true se algo precisa ser redesenhado. */
  update(): boolean {
    if (!this.pending) return false;
    this.pending = false;
    const ambient = this.doc.ambient.get();
    this.container.visible = ambient !== 'claro';
    if (ambient === 'claro') { this.clearGlows(); return true; }
    const b = this.doc.grid.worldBounds();
    this.base.clear().rect(b.x, b.y, b.width, b.height).fill(BASE[this.style][ambient]);
    if (this.wallsChanged) this.clearGlows();
    this.wallsChanged = false;

    // Só a fonte que mudou é recalculada (arrastar um token com tocha mexe em uma).
    const count = new Map<string, number>();
    const seen = new Set<string>();
    for (const g of this.sources(ambient)) {
      const id = `${g.x},${g.y},${g.radius},${g.color}`;
      const n = count.get(id) ?? 0;
      count.set(id, n + 1);
      const key = `${id}#${n}`;
      seen.add(key);
      if (this.glows.has(key)) continue;
      const mesh = this.buildGlow(g);
      this.glows.set(key, mesh);
      this.map.addChild(mesh);
    }
    for (const [key, mesh] of this.glows) {
      if (seen.has(key)) continue;
      destroyGlow(mesh);
      this.glows.delete(key);
    }
    return true;
  }

  /** Solta o mapa de luz do filtro, para extrair como imagem (o container fica vazio). */
  takeLightmap(): Container {
    this.container.removeChild(this.map);
    return this.map;
  }

  destroy() {
    this.unsub.forEach((fn) => fn());
    this.clearGlows();
    this.map.destroy({ children: true });
    this.container.destroy({ children: true });
  }

  private sources(ambient: Ambient): Glow[] {
    const out: Glow[] = mapLights(this.doc);
    if (ambient !== 'escuro') return out;
    for (const t of this.doc.tokens.all()) {
      if (!t.pc) continue;
      out.push({ x: t.x, y: t.y, radius: Math.max(0.5, t.size / 2), color: SELF_COLOR });
      if (t.darkvision) out.push({ x: t.x, y: t.y, radius: t.darkvision, color: DARKVISION_COLOR });
    }
    return out;
  }

  private buildGlow(g: Glow): Mesh {
    const reach = (g.radius + REACH_EXTRA) * this.doc.grid.cellSize;
    // A borda do mapa também segura a luz, para ela não vazar no fundo da tela.
    const poly = visibilityPolygon(g, reach, [...this.doc.walls.all(), ...this.border()]);
    const positions = new Float32Array((poly.length + 1) * 2);
    const uvs = new Float32Array((poly.length + 1) * 2);
    const indices = new Uint32Array(poly.length * 3);
    positions.set([g.x, g.y]);
    uvs.set([0.5, 0.5]);
    poly.forEach((p, i) => {
      positions.set([p.x, p.y], (i + 1) * 2);
      uvs.set([(p.x - g.x) / (2 * reach) + 0.5, (p.y - g.y) / (2 * reach) + 0.5], (i + 1) * 2);
      indices.set([0, i + 1, ((i + 1) % poly.length) + 1], i * 3);
    });
    const mesh = new Mesh({ geometry: new MeshGeometry({ positions, uvs, indices }), texture: falloff() });
    mesh.tint = Color.shared.setValue(g.color).toArray().slice(0, 3).map((v) => v + (1 - v) * WHITEN);
    // 'screen' soma sem estourar: onde duas tochas se cruzam a cor não vira esverdeada.
    mesh.blendMode = 'screen';
    return mesh;
  }

  private border(): WallSegment[] {
    const b = this.doc.grid.worldBounds();
    return rectangleSegments({ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y + b.height }).map(([a, c], i) => ({ id: `borda${i}`, a, b: c, kind: 'wall' }));
  }

  private clearGlows() {
    for (const m of this.glows.values()) destroyGlow(m);
    this.glows.clear();
  }
}

function destroyGlow(mesh: Mesh) {
  const { geometry } = mesh;
  mesh.destroy();
  geometry.destroy(true);
}

let falloffTexture: Texture | null = null;
/** Clarão redondo: forte até a metade do alcance e fraco dali até a borda. */
function falloff(): Texture {
  if (falloffTexture) return falloffTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
  for (const [at, a] of [[0, 1], [0.35, 0.95], [0.6, 0.66], [0.8, 0.4], [0.93, 0.24], [1, 0]]) g.addColorStop(at, `rgba(255,255,255,${a})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  falloffTexture = Texture.from(c);
  return falloffTexture;
}
