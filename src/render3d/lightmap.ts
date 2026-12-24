import { CanvasTexture, SRGBColorSpace, Texture, Vector2, type Material, type Mesh, type Object3D } from 'three';

/**
 * Aplica o mapa de luz do 2D em todos os materiais da cena: cada ponto é
 * multiplicado pela luz que existe na posição dele no plano. Assim as paredes
 * bloqueiam igual ao 2D e a quantidade de tochas não pesa (não há luzes de
 * verdade nem sombras extras no three.js).
 */
export class SceneLightmap {
  private white = whiteTexture();
  /** Também lidos pelos shaders dos efeitos (chuva e névoa escurecem junto com o mapa). */
  readonly uniforms = { uLightmap: { value: this.white as Texture }, uLightSize: { value: new Vector2(1, 1) } };

  /** Troca o mapa de luz (null = mapa claro, sem efeito). Tamanho do mundo em células. */
  set(canvas: HTMLCanvasElement | null, width: number, depth: number) {
    const old = this.uniforms.uLightmap.value;
    if (old !== this.white) old.dispose();
    let tex: Texture = this.white;
    if (canvas) {
      tex = new CanvasTexture(canvas);
      tex.colorSpace = SRGBColorSpace;
      tex.flipY = false;
    }
    this.uniforms.uLightmap.value = tex;
    this.uniforms.uLightSize.value.set(width, depth);
  }

  /** Prepara os materiais de um grupo (cada um só uma vez). As etiquetas (sprites) ficam de fora. */
  patch(root: Object3D) {
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) this.patchMaterial(m);
    });
  }

  dispose() {
    this.set(null, 1, 1);
    this.white.dispose();
  }

  private patchMaterial(m: Material) {
    if (m.userData.lightmapped) return;
    m.userData.lightmapped = true;
    const before = m.onBeforeCompile;
    const key = m.customProgramCacheKey();
    m.onBeforeCompile = (shader, renderer) => {
      before.call(m, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uLightSize;\nvarying vec2 vLightUv;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec4 lightPos = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            lightPos = instanceMatrix * lightPos;
          #endif
          vLightUv = (modelMatrix * lightPos).xz / uLightSize;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uLightmap;\nvarying vec2 vLightUv;')
        .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb *= texture2D(uLightmap, vLightUv).rgb;');
    };
    m.customProgramCacheKey = () => `luz:${key}`;
    m.needsUpdate = true;
  }
}

function whiteTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 1, 1);
  return new CanvasTexture(c);
}
