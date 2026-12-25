import { Assets, BufferImageSource, Container, Geometry, Mesh, Shader, Texture } from 'pixi.js';
import type { MapDocument } from '../core/doc/MapDocument';
import { TERRAINS, WATER_ID } from '../core/doc/terrain';
import { pathShape, type MapPath } from '../core/doc/paths';
import type { Rect } from '../core/grid/GridSystem';
import { CHUNK_SIZE, chunkKey, type ChunkKey, type DirtyCells, type TerrainLayer } from '../core/doc/TerrainLayer';
import { buildChunkMask, cellRangeRect, MASK_BLUR, MASK_LAYERS, MASK_MARGIN_CELLS, MASK_SLOTS, type ChunkMask } from './terrainMask';
import { effectsClock } from './effectsShader';
import { terrainFragment, TERRAIN_VERTEX } from './terrainShader';
import { TERRAIN_TEXTURE_URLS, TEXTURE_CELLS } from './terrainTextures';

interface ChunkView {
  mesh: Mesh<Geometry, Shader>;
  sources: BufferImageSource[];
  data: Uint8Array;
  /** Terrenos ligados aos slots do shader (muda quando um terreno novo entra no chunk). */
  slotsKey: string;
  water: boolean;
  quad: Rect;
}

/**
 * Desenha a camada de terreno com transição suave entre terrenos.
 * Cada chunk de 32×32 células é um quad com um shader que mistura as texturas
 * conforme uma máscara de baixa resolução (ver terrainMask.ts). Quando o
 * usuário pinta, só as máscaras dos chunks próximos são refeitas, uma vez
 * por quadro.
 */
export class TerrainRenderer {
  readonly container = new Container();
  private chunks = new Map<ChunkKey, ChunkView>();
  private textures = new Map<number, Texture>();
  private fragment = terrainFragment(MASK_SLOTS);
  private pending = new Set<ChunkKey>();
  private unsubscribe: (() => void) | null = null;
  /** Estradas e rios já desenhados, para refazer só os chunks dos que mudaram. */
  private drawn: MapPath[] = [];
  private showPaths = true;
  onChange: (() => void) | null = null;

  /** `layer` é o terreno básico (com as estradas e os rios) ou o de uma camada criada pelo mestre. */
  constructor(private doc: MapDocument, private layer: TerrainLayer = doc.terrain) {}

  async load() {
    const loaded = await Promise.all(
      TERRAINS.map(async (t) => {
        const tex = await Assets.load<Texture>(TERRAIN_TEXTURE_URLS[t.key]);
        tex.source.addressMode = 'repeat';
        tex.source.scaleMode = 'linear';
        tex.source.autoGenerateMipmaps = true;
        tex.source.updateMipmaps();
        return [t.id, tex] as const;
      }),
    );
    this.textures = new Map(loaded);
  }

  /** Usa as texturas que outro renderizador já carregou. */
  useTexturesOf(other: TerrainRenderer) { this.textures = other.textures; }

  buildAll() {
    const t = this.layer;
    this.drawn = this.visiblePaths();
    for (let cy = 0; cy < t.chunksY; cy++) for (let cx = 0; cx < t.chunksX; cx++) this.buildChunk(cx, cy);
    const offTerrain = t.onChange((_chunks, cells) => this.markDirty(cells));
    const offPaths = this.doc.paths.onChange(() => this.syncPaths());
    this.unsubscribe = () => { offTerrain(); offPaths(); };
  }

  /** Mostra ou esconde as estradas e os rios (camada própria no editor). */
  setPathsVisible(on: boolean) {
    if (on === this.showPaths) return;
    this.showPaths = on;
    this.syncPaths();
  }

  private visiblePaths() { return this.showPaths && this.layer === this.doc.terrain ? this.doc.paths.all() : []; }

  /** Marca os chunks dos caminhos que entraram, saíram ou mudaram. */
  private syncPaths() {
    const next = this.visiblePaths();
    const before = new Set(this.drawn), after = new Set(next);
    for (const p of [...this.drawn.filter((p) => !after.has(p)), ...next.filter((p) => !before.has(p))]) this.markPath(p);
    this.drawn = next;
    this.onChange?.();
  }

  private markPath(path: MapPath) {
    const { chunksX, chunksY } = this.layer;
    const grid = this.doc.grid;
    const { samples, count } = pathShape(path, grid.cellSize);
    // No hexágono a coluna e a linha têm passos diferentes do lado da célula.
    const b = grid.worldBounds();
    const stepX = (b.width / grid.cols) * CHUNK_SIZE, stepY = (b.height / grid.rows) * CHUNK_SIZE;
    const margin = (MASK_MARGIN_CELLS + 2) * grid.cellSize;
    for (let i = 0; i < count; i++) {
      const x = samples[i * 3] - b.x, y = samples[i * 3 + 1] - b.y, r = samples[i * 3 + 2] + margin;
      const cx1 = Math.min(chunksX - 1, Math.floor((x + r) / stepX)), cy1 = Math.min(chunksY - 1, Math.floor((y + r) / stepY));
      for (let cy = Math.max(0, Math.floor((y - r) / stepY)); cy <= cy1; cy++) {
        for (let cx = Math.max(0, Math.floor((x - r) / stepX)); cx <= cx1; cx++) this.pending.add(chunkKey(cx, cy));
      }
    }
  }

  /** Caminhos que passam pela área do chunk (com a margem da máscara). */
  private pathsIn(cx: number, cy: number): MapPath[] {
    if (!this.drawn.length) return [];
    const grid = this.doc.grid;
    const b = this.layer.chunkBounds(cx, cy);
    const q = cellRangeRect(grid, b.minCol, b.maxCol, b.minRow, b.maxRow);
    const m = (MASK_MARGIN_CELLS + 1) * grid.cellSize;
    return this.drawn.filter((p) => {
      const r = pathShape(p, grid.cellSize).bounds;
      return r.x < q.x + q.width + m && r.x + r.width > q.x - m && r.y < q.y + q.height + m && r.y + r.height > q.y - m;
    });
  }

  /** Refaz as máscaras pendentes. Chamado pela visualização antes de desenhar. */
  update(): boolean {
    if (!this.pending.size) return false;
    for (const key of this.pending) {
      const [cx, cy] = key.split(',').map(Number);
      this.buildChunk(cx, cy);
    }
    this.pending.clear();
    return true;
  }

  destroy() {
    this.unsubscribe?.();
    for (const c of this.chunks.values()) {
      c.mesh.shader?.destroy();
      for (const s of c.sources) s.destroy();
    }
    this.container.destroy({ children: true });
  }

  /** Há água nesta área? (por chunk, com folga) */
  hasWaterIn(r: Rect): boolean {
    for (const { water, quad: q } of this.chunks.values()) {
      if (water && q.x < r.x + r.width && q.x + q.width > r.x && q.y < r.y + r.height && q.y + q.height > r.y) return true;
    }
    return false;
  }

  /** Marca os chunks cuja máscara inclui as células alteradas (contando a margem e o desfoque). */
  private markDirty(cells: DirtyCells) {
    const reach = MASK_MARGIN_CELLS + Math.ceil(MASK_BLUR / 2) + 1;
    const t = this.layer;
    const cx0 = Math.max(0, Math.floor((cells.minCol - reach) / CHUNK_SIZE));
    const cx1 = Math.min(t.chunksX - 1, Math.floor((cells.maxCol + reach) / CHUNK_SIZE));
    const cy0 = Math.max(0, Math.floor((cells.minRow - reach) / CHUNK_SIZE));
    const cy1 = Math.min(t.chunksY - 1, Math.floor((cells.maxRow + reach) / CHUNK_SIZE));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) this.pending.add(chunkKey(cx, cy));
    this.onChange?.();
  }

  private buildChunk(cx: number, cy: number) {
    const key = chunkKey(cx, cy);
    const existing = this.chunks.get(key);
    const mask = buildChunkMask(this.doc.grid, this.layer, cx, cy, existing?.data, this.pathsIn(cx, cy));
    const layerSize = mask.width * mask.height * 4;
    const layer = (l: number) => mask.data.subarray(l * layerSize, (l + 1) * layerSize);
    const slotsKey = mask.slots.join(',');
    const water = mask.slots.includes(WATER_ID);
    if (existing) {
      existing.water = water;
      existing.sources.forEach((s, l) => { s.resource = layer(l); s.update(); });
      if (existing.slotsKey !== slotsKey) {
        const old = existing.mesh.shader;
        existing.mesh.shader = this.makeShader(existing.sources, mask);
        old?.destroy();
        existing.slotsKey = slotsKey;
      }
      return;
    }
    const sources = Array.from({ length: MASK_LAYERS }, (_, l) => new BufferImageSource({
      resource: layer(l),
      width: mask.width,
      height: mask.height,
      format: 'rgba8unorm',
      alphaMode: 'no-premultiply-alpha',
      scaleMode: 'linear',
    }));
    const { maskRect } = mask;
    const quad = this.trimQuad(mask.quad, cx, cy);
    const u0 = (quad.x - maskRect.x) / maskRect.width;
    const v0 = (quad.y - maskRect.y) / maskRect.height;
    const u1 = (quad.x + quad.width - maskRect.x) / maskRect.width;
    const v1 = (quad.y + quad.height - maskRect.y) / maskRect.height;
    const geometry = new Geometry({
      attributes: {
        aPosition: [quad.x, quad.y, quad.x + quad.width, quad.y, quad.x + quad.width, quad.y + quad.height, quad.x, quad.y + quad.height],
        aUV: [u0, v0, u1, v0, u1, v1, u0, v1],
      },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    const shader = this.makeShader(sources, mask);
    const mesh = new Mesh({ geometry, shader });
    this.container.addChild(mesh);
    this.chunks.set(key, { mesh, sources, data: mask.data, slotsKey, water, quad });
  }

  /**
   * No hexágono os blocos vizinhos se sobrepõem meia célula. Cada um começa
   * onde o anterior termina, para a emenda não aparecer numa camada transparente.
   */
  private trimQuad(quad: Rect, cx: number, cy: number): Rect {
    const end = (x: number, y: number) => {
      const b = this.layer.chunkBounds(x, y);
      return cellRangeRect(this.doc.grid, b.minCol, b.maxCol, b.minRow, b.maxRow);
    };
    const left = cx ? end(cx - 1, cy) : null, top = cy ? end(cx, cy - 1) : null;
    const x = left ? Math.max(quad.x, left.x + left.width) : quad.x;
    const y = top ? Math.max(quad.y, top.y + top.height) : quad.y;
    return { x, y, width: quad.x + quad.width - x, height: quad.y + quad.height - y };
  }

  /** Shader do chunk: as máscaras dele e as texturas dos terrenos de cada slot. */
  private makeShader(sources: BufferImageSource[], mask: ChunkMask) {
    const cell = this.doc.grid.cellSize;
    const water = WATER_ID;
    const waterVec = (l: number) => [0, 1, 2, 3].map((c) => (mask.slots[l * 4 + c] === water ? 1 : 0));
    return Shader.from({
      gl: { vertex: TERRAIN_VERTEX, fragment: this.fragment, name: 'terrain-blend' },
      resources: {
        ...Object.fromEntries(sources.map((s, l) => [`uMask${l + 1}`, s])),
        ...Object.fromEntries(Array.from({ length: MASK_SLOTS }, (_, k) => {
          const tex = this.textures.get(mask.slots[k]) ?? Texture.WHITE;
          return [`uTex${k + 1}`, tex.source];
        })),
        effectsClock,
        terrainUniforms: {
          uTexScale: { value: TEXTURE_CELLS * cell, type: 'f32' },
          uCell: { value: cell, type: 'f32' },
          ...Object.fromEntries(Array.from({ length: MASK_LAYERS }, (_, l) => [`uWater${l + 1}`, { value: new Float32Array(waterVec(l)), type: 'vec4<f32>' }])),
        },
      },
    });
  }
}
