import { Color, Container, Mesh, MeshGeometry, Shader } from 'pixi.js';
import { mapGlows, type GlowSource } from '../core/doc/effects';
import type { MapDocument } from '../core/doc/MapDocument';
import { effectsClock, EFFECTS_VERTEX, GLOW_FRAGMENT } from './effectsShader';

type GlowMesh = Mesh<MeshGeometry, Shader>;

/**
 * Brilhos de magia presos a objetos e tokens. Ficam por cima da escuridão
 * (brilham no escuro) e por baixo da névoa de guerra.
 */
export class GlowRenderer {
  readonly container = new Container();
  private meshes = new Map<string, { mesh: GlowMesh; color: string }>();
  private geometry = new MeshGeometry({
    positions: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
    uvs: new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  });
  private pending = true;
  private unsub: Array<() => void> = [];
  onChange: (() => void) | null = null;

  constructor(private doc: MapDocument, private playerView: boolean) {
    const mark = () => { this.pending = true; this.onChange?.(); };
    this.unsub.push(doc.objects.onChange(mark), doc.tokens.onChange(mark));
    // Para os jogadores, o que está escondido também decide quem brilha.
    if (playerView) this.unsub.push(doc.fog.onChange(mark), doc.walls.onChange(mark), doc.ambient.onChange(mark));
  }

  get active() { return this.meshes.size > 0; }

  update(): boolean {
    if (!this.pending) return false;
    this.pending = false;
    const seen = new Set<string>();
    for (const g of mapGlows(this.doc, this.playerView)) {
      seen.add(g.id);
      let view = this.meshes.get(g.id);
      if (view && view.color !== g.color) { this.remove(g.id); view = undefined; }
      if (!view) {
        view = { mesh: this.build(g), color: g.color };
        this.meshes.set(g.id, view);
        this.container.addChild(view.mesh);
      }
      view.mesh.position.set(g.x, g.y);
      view.mesh.scale.set(g.radius * this.doc.grid.cellSize);
    }
    for (const id of [...this.meshes.keys()]) if (!seen.has(id)) this.remove(id);
    return true;
  }

  destroy() {
    this.unsub.forEach((fn) => fn());
    for (const id of [...this.meshes.keys()]) this.remove(id);
    this.container.destroy({ children: true });
    this.geometry.destroy(true);
  }

  private build(g: GlowSource): GlowMesh {
    // A semente sai do id: dois brilhos lado a lado não pulsam juntos, e o mesmo brilho é igual em todas as telas.
    let seed = 0;
    for (const ch of g.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
    const shader = Shader.from({
      gl: { vertex: EFFECTS_VERTEX, fragment: GLOW_FRAGMENT, name: 'brilho-magico' },
      resources: {
        effectsClock,
        glowUniforms: {
          uGlow: { value: new Float32Array(Color.shared.setValue(g.color).toArray().slice(0, 3)), type: 'vec3<f32>' },
          uSeed: { value: seed / 997, type: 'f32' },
        },
      },
    });
    return new Mesh({ geometry: this.geometry, shader });
  }

  private remove(id: string) {
    const view = this.meshes.get(id);
    if (!view) return;
    const { shader } = view.mesh;
    view.mesh.destroy();
    shader?.destroy();
    this.meshes.delete(id);
  }
}
