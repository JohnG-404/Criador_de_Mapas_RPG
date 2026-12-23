import { BoxGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Texture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { ModelPart } from './models3d';
import { PropBuilder } from './props3d';
import type { Prop } from './sceneData';

const prop = (asset: string, over: Partial<Prop> = {}): Prop => ({ id: asset, asset, x: 0, z: 0, w: 1, d: 1, rotY: 0, height: 0.5, base: 0, ground: 0, ...over });
const part = (): ModelPart => ({ geometry: new BoxGeometry(), material: new MeshStandardMaterial(), matrix: new Matrix4().makeTranslation(0, 0.5, 0) });

describe('PropBuilder', () => {
  it('usa o modelo 3D quando existe, com uma malha para todos os iguais', () => {
    const model = part();
    const out = new PropBuilder().build([prop('barril', { x: 3, w: 2, ground: 1 }), prop('barril')], new Map(), new Map([['barril', [model]]]));
    expect(out).toHaveLength(1);
    const mesh = out[0] as InstancedMesh;
    expect(mesh.geometry).toBe(model.geometry);
    expect(mesh.count).toBe(2);
    // Posição do objeto + peça do modelo multiplicada pela largura.
    const m = new Matrix4();
    mesh.getMatrixAt(0, m);
    expect(new Vector3().setFromMatrixPosition(m).toArray()).toEqual([3, 2, 0]);
    expect(new Vector3().setFromMatrixScale(m).toArray()).toEqual([2, 2, 2]);
  });

  it('continua com as fatias quando não há modelo', () => {
    const out = new PropBuilder().build([prop('barril')], new Map([['barril', new Texture()]]), new Map());
    expect(out).toHaveLength(2);
  });
});
