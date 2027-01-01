import { describe, expect, it } from 'vitest';
import { avaliar, melhor, type Medidas } from './comparar';

const normal: Medidas = { abrir: 5000, mover: 200, pintar: 300, tresD: 8000 };

describe('teste de carga: decidir se ficou lento', () => {
  it('passa quando nada piorou', () => {
    expect(avaliar(normal, normal)).toEqual([]);
  });

  it('acusa a medida que piorou mais de 20% em relação à base', () => {
    const falhas = avaliar({ ...normal, abrir: 6500 }, normal);
    expect(falhas).toHaveLength(1);
    expect(falhas[0]).toContain('Abrir');
    expect(falhas[0]).toContain('30%');
  });

  it('tolera até 20% a mais', () => {
    expect(avaliar({ ...normal, abrir: 6000, tresD: 9600 }, normal)).toEqual([]);
  });

  it('ignora diferença pequena em milissegundos, que é ruído da máquina', () => {
    expect(avaliar({ ...normal, mover: 48 }, { ...normal, mover: 32 })).toEqual([]);
  });

  it('sem base, só acusa o que passar do teto', () => {
    expect(avaliar({ ...normal, abrir: 12000 })).toEqual([]);
    const falhas = avaliar({ ...normal, tresD: 150_000 });
    expect(falhas).toHaveLength(1);
    expect(falhas[0]).toContain('3D');
  });

  it('o teto vale mesmo com a base igualmente lenta', () => {
    const lento = { ...normal, abrir: 60_000 };
    expect(avaliar(lento, lento)).toHaveLength(1);
  });

  it('fica com o melhor tempo de cada medida entre as rodadas', () => {
    expect(melhor([normal, { abrir: 4000, mover: 260, pintar: 290, tresD: 9000 }])).toEqual({ abrir: 4000, mover: 200, pintar: 290, tresD: 8000 });
  });
});
