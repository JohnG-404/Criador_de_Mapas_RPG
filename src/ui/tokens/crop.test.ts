import { describe, expect, it } from 'vitest';
import { CENTERED, cropRect } from './crop';

describe('enquadramento do retrato', () => {
  it('sem zoom, pega o maior quadrado do centro', () => {
    expect(cropRect(CENTERED, 300, 200)).toEqual({ x: 50, y: 0, side: 200 });
  });

  it('com zoom, o recorte não sai da imagem', () => {
    expect(cropRect({ zoom: 2, cx: 0, cy: 1 }, 300, 200)).toEqual({ x: 0, y: 100, side: 100 });
    const r = cropRect({ zoom: 0.1, cx: 2, cy: 0.5 }, 300, 200);
    expect([r.x, r.y, r.side].map(Math.round)).toEqual([100, 0, 200]);
  });
});
