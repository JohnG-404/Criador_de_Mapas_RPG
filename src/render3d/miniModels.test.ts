import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TOKEN_TEMPLATES } from '../core/doc/tokenTemplates';
import { MINI_URLS, tokenBodyKey } from './miniModels';

/** Altura e triângulos lidos do cabeçalho JSON do GLB. */
function measure(key: string) {
  const file = readFileSync(new URL(`../../assets/miniaturas/${key}.glb`, import.meta.url));
  const json = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
  const node = json.nodes.find((n: { mesh?: number }) => n.mesh !== undefined);
  const { attributes, indices } = json.meshes[node.mesh].primitives[0];
  const { min, max, normalized } = json.accessors[attributes.POSITION];
  const y = (v: number) => (normalized ? v / 32767 : v) * (node.scale?.[1] ?? 1) + (node.translation?.[1] ?? 0);
  return { bottom: y(min[1]), top: y(max[1]), triangles: json.accessors[indices].count / 3, bytes: file.length };
}

describe('miniaturas com corpo', () => {
  it('todo modelo de token tem a sua, e não sobra nenhuma', () => {
    expect(Object.keys(MINI_URLS).sort()).toEqual(TOKEN_TEMPLATES.map((t) => t.key).sort());
  });

  it.each(TOKEN_TEMPLATES.map((t) => t.key))('%s fica em pé no chão, cabe na célula e é leve', (key) => {
    const m = measure(key);
    expect(m.bottom).toBeGreaterThan(-0.01);
    expect(m.bottom).toBeLessThan(0.15);
    expect(m.top).toBeGreaterThan(0.2);
    expect(m.top).toBeLessThan(1.2);
    expect(m.triangles).toBeLessThan(9500);
    expect(m.bytes).toBeLessThan(420 * 1024);
  });

  it('token sem modelo pronto fica no peão', () => {
    expect(tokenBodyKey({})).toBeUndefined();
    expect(tokenBodyKey({ template: 'nao-existe' })).toBeUndefined();
    expect(tokenBodyKey({ template: 'mago' })).toBe('mago');
  });
});
