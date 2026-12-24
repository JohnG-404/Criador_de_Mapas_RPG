import { Container, Mesh, MeshGeometry, Shader, Texture } from 'pixi.js';
import { shelteredCells } from '../core/doc/effects';
import type { MapDocument } from '../core/doc/MapDocument';
import { effectsClock, EFFECTS_VERTEX, WEATHER_FRAGMENT } from './effectsShader';

/** Tamanho aproximado, na tela, de uma unidade do desenho da chuva. */
const RAIN_UNIT_PX = 56;
/** Resolução da máscara das salas fechadas: pixels por célula e lado máximo. */
const SHELTER_PX = 8;
const SHELTER_MAX = 4096;

/**
 * Chuva e névoa do clima: um retângulo do tamanho do mapa com um shader. Fica
 * por baixo da luz (à noite escurece junto) e da névoa de guerra.
 */
export class WeatherRenderer {
  readonly container = new Container();
  private mesh: Mesh<MeshGeometry, Shader>;
  private shelter: Texture | null = null;
  private pending = true;
  private wallsChanged = true;
  private unsub: Array<() => void> = [];
  onChange: (() => void) | null = null;

  constructor(private doc: MapDocument) {
    const { x, y, width, height } = doc.grid.worldBounds();
    const geometry = new MeshGeometry({
      positions: new Float32Array([x, y, x + width, y, x + width, y + height, x, y + height]),
      uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    const shader = Shader.from({
      gl: { vertex: EFFECTS_VERTEX, fragment: WEATHER_FRAGMENT, name: 'clima' },
      resources: {
        uShelter: Texture.EMPTY.source,
        effectsClock,
        weatherUniforms: {
          uCell: { value: doc.grid.cellSize, type: 'f32' },
          uRain: { value: 0, type: 'f32' },
          uMist: { value: 0, type: 'f32' },
          uRainUnit: { value: RAIN_UNIT_PX, type: 'f32' },
          uSplash: { value: 1, type: 'f32' },
        },
      },
    });
    this.mesh = new Mesh({ geometry, shader });
    this.container.addChild(this.mesh);
    const mark = () => { this.pending = true; this.onChange?.(); };
    this.unsub.push(
      doc.weather.onChange(mark),
      doc.walls.onChange(() => { this.wallsChanged = true; mark(); }),
    );
  }

  /** Há chuva ou névoa para desenhar? */
  get active() {
    const w = this.doc.weather.get();
    return w.rain > 0 || w.mist > 0;
  }

  setZoom(zoom: number) {
    const u = this.uniforms;
    // Em degraus de 2×: durante o zoom a chuva não fica esticando.
    u.uRainUnit = RAIN_UNIT_PX / 2 ** Math.round(Math.log2(zoom));
    u.uSplash = Math.min(1, Math.max(0, (this.doc.grid.cellSize * zoom - 10) / 14));
  }

  update(): boolean {
    if (!this.pending) return false;
    this.pending = false;
    const w = this.doc.weather.get();
    this.mesh.visible = this.active;
    this.uniforms.uRain = w.rain;
    this.uniforms.uMist = w.mist;
    if (!this.active) return true;
    if (this.wallsChanged) {
      this.wallsChanged = false;
      this.shelter?.destroy(true);
      this.shelter = this.drawShelter();
    }
    this.mesh.shader!.resources.uShelter = (w.indoors || !this.shelter ? Texture.EMPTY : this.shelter).source;
    return true;
  }

  destroy() {
    this.unsub.forEach((fn) => fn());
    const { geometry, shader } = this.mesh;
    this.container.destroy({ children: true });
    geometry.destroy(true);
    shader?.destroy();
    this.shelter?.destroy(true);
  }

  private get uniforms() {
    return this.mesh.shader!.resources.weatherUniforms.uniforms as { uRain: number; uMist: number; uRainUnit: number; uSplash: number };
  }

  /** Imagem com as salas fechadas em branco. */
  private drawShelter(): Texture | null {
    const { grid } = this.doc;
    const cells = shelteredCells(grid, this.doc.walls.all());
    if (!cells) return null;
    const b = grid.worldBounds();
    const k = Math.min(SHELTER_PX / grid.cellSize, SHELTER_MAX / b.width, SHELTER_MAX / b.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(b.width * k));
    canvas.height = Math.max(1, Math.round(b.height * k));
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#000';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(canvas.width / b.width, 0, 0, canvas.height / b.height, (-b.x * canvas.width) / b.width, (-b.y * canvas.height) / b.height);
    g.fillStyle = g.strokeStyle = '#fff';
    // O contorno fino fecha as emendas entre células vizinhas.
    g.lineWidth = 0.5 / k;
    g.beginPath();
    cells.forEach((v, i) => {
      if (!v) return;
      grid.cellPolygon({ col: i % grid.cols, row: Math.floor(i / grid.cols) }).forEach((p, j) => (j ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      g.closePath();
    });
    g.fill();
    g.stroke();
    return Texture.from(canvas, true);
  }
}
