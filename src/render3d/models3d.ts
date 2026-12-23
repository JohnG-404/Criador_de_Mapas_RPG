import { Mesh, type BufferGeometry, type Material, type Matrix4 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Modelos 3D dos objetos, um arquivo por objeto (assets/modelos/<objeto>.glb),
 * gerados por tools/modelos-3d.mjs. Cada um só é baixado quando aparece na
 * vista 3D pela primeira vez.
 */
const MODEL_URLS: Record<string, string> = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../../assets/modelos/*.glb', { eager: true, query: '?url', import: 'default' }))
    .map(([path, url]) => [path.slice(path.lastIndexOf('/') + 1, -'.glb'.length), url]),
);

/** Uma malha do modelo, com a posição dela dentro dele. */
export interface ModelPart {
  geometry: BufferGeometry;
  material: Material;
  matrix: Matrix4;
}

export const hasModel = (asset: string) => Object.hasOwn(MODEL_URLS, asset);

export class ModelLibrary {
  private loader = new GLTFLoader();
  private models = new Map<string, Promise<ModelPart[] | null>>();

  /** O modelo do objeto, ou null se não existe ou não deu para baixar (aí o objeto usa as fatias). */
  load(asset: string): Promise<ModelPart[] | null> {
    if (!hasModel(asset)) return Promise.resolve(null);
    let p = this.models.get(asset);
    if (!p) {
      p = this.loader.loadAsync(MODEL_URLS[asset]).then(({ scene }) => {
        scene.updateMatrixWorld(true);
        const parts: ModelPart[] = [];
        scene.traverse((o) => {
          if (!(o instanceof Mesh)) return;
          const material = o.material as Material;
          // Guardados entre reconstruções da cena.
          o.geometry.userData.shared = material.userData.shared = true;
          parts.push({ geometry: o.geometry, material, matrix: o.matrixWorld });
        });
        return parts;
      }).catch(() => {
        // Sem rede: tenta de novo na próxima reconstrução.
        this.models.delete(asset);
        return null;
      });
      this.models.set(asset, p);
    }
    return p;
  }

  dispose() {
    for (const p of this.models.values()) {
      void p.then((parts) => parts?.forEach(({ geometry, material }) => {
        geometry.dispose();
        for (const v of Object.values(material)) if (v?.isTexture) v.dispose();
        material.dispose();
      }));
    }
    this.models.clear();
  }
}
