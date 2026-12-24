import { describe, expect, it } from 'vitest';
import { bonus, describeRoll, isValidExpression, MAX_DADOS_POR_TERMO, MAX_DADOS_TOTAL, rollExpression, secureRandom, termLabel, type DieTerm } from './dice';

/** Gerador previsível: devolve os valores em sequência. */
const seq = (...vals: number[]) => { let i = 0; return () => vals[i++ % vals.length]; };

describe('rollExpression', () => {
  it('soma dados e modificadores', () => {
    const r = rollExpression('2d6 + 3', seq(4, 2));
    expect(r.total).toBe(9);
    expect(r.expressao).toBe('2d6+3');
    expect(describeRoll(r)).toBe('[4, 2] + 3');
  });

  it('mantém os maiores ou menores', () => {
    const r = rollExpression('4d6kh3', seq(1, 5, 3, 6));
    expect(r.total).toBe(14);
    expect(describeRoll(r)).toBe('[(1), 5, 3, 6]');
    expect(rollExpression('2d20kl1', seq(15, 4)).total).toBe(4);
  });

  it('subtrai e entende d%', () => {
    expect(rollExpression('1d8-1d4-2', seq(8, 3)).total).toBe(3);
    expect(rollExpression('d%', seq(42)).termos[0]).toMatchObject({ lados: 100, valores: [42] });
  });

  it('marca crítico e falha num d20', () => {
    expect(rollExpression('d20+5', seq(20)).destaque).toBe('critico');
    expect(rollExpression('d20+5', seq(1)).destaque).toBe('falha');
    expect(rollExpression('2d20kh1', seq(1, 20)).destaque).toBe('critico');
    expect(rollExpression('2d20', seq(20, 20)).destaque).toBeNull();
    expect(rollExpression('d20+d4', seq(20, 1)).destaque).toBeNull();
  });

  it('recusa o que não é rolagem', () => {
    for (const bad of ['', 'abc', '2d', 'd1', '2d6++3', '101d6', '3d6kh4', '5', '1d1001', '1d6+1001', '1+1+1+1+1+1+1+1+1+1+d6']) {
      expect(isValidExpression(bad), bad).toBe(false);
    }
    expect(() => rollExpression('2d6++3')).toThrow('Expressão inválida.');
  });

  it('mantém ou descarta os maiores e menores, com 1 como padrão', () => {
    expect(rollExpression('4d6dl1', seq(1, 5, 3, 6)).termos[0]).toMatchObject({ mantidos: [false, true, true, true], subtotal: 14 });
    expect(rollExpression('3d6dh', seq(1, 5, 3)).total).toBe(4);
    expect(rollExpression('2d20kh', seq(7, 12)).total).toBe(12);
    expect(rollExpression('4d6k3', seq(1, 5, 3, 6)).termos[0]).toMatchObject({ manter: 'kh3', subtotal: 14 });
  });

  it('explode no máximo e rola de novo enquanto sair o máximo', () => {
    const r = rollExpression('2d6!+1', seq(6, 6, 2, 4));
    expect(r.termos[0]).toMatchObject({ qtd: 2, valores: [6, 6, 2, 4], explodiu: [true, true, false, false], subtotal: 18 });
    expect(r.total).toBe(19);
    expect(describeRoll(r)).toBe('[6!, 6!, 2, 4] + 1');
  });

  it('explode a partir de um valor escolhido', () => {
    expect(rollExpression('1d10!>=9', seq(9, 10, 8)).termos[0]).toMatchObject({ explode: 9, valores: [9, 10, 8] });
  });

  it('junta explosão e manter em qualquer ordem, contando os dados extras', () => {
    for (const e of ['3d6!kh2', '3d6kh2!']) {
      expect(rollExpression(e, seq(6, 5, 2, 1)).termos[0], e).toMatchObject({ valores: [6, 5, 2, 1], mantidos: [true, true, false, false], subtotal: 11 });
    }
  });

  it('a explosão para no limite de dados, mesmo que nunca saia outro valor', () => {
    const [t] = rollExpression('30d6!', () => 6).termos;
    expect(t.tipo === 'dado' && t.valores.length).toBe(MAX_DADOS_POR_TERMO);
    const r = rollExpression('20d6!+20d6!+20d6!', () => 6);
    expect(r.termos.reduce((n, x) => n + (x.tipo === 'dado' ? x.valores.length : 0), 0)).toBe(MAX_DADOS_TOTAL);
  });

  it('entende vantagem e desvantagem por escrito', () => {
    for (const e of ['vantagem', 'd20 vantagem', '1d20 com vantagem', 'd20 + vantagem', 'Vantagem d20', 'd20 adv']) {
      const r = rollExpression(e, seq(5, 17));
      expect(r.expressao, e).toBe('2d20kh1');
      expect(r.total, e).toBe(17);
    }
    for (const e of ['desvantagem+3', 'd20+3 desvantagem', 'd20 desvantagem + 3', 'd20+3 dis']) {
      expect(rollExpression(e, seq(5, 17)), e).toMatchObject({ expressao: '2d20kl1+3', total: 8 });
    }
    expect(rollExpression('d20+d4 vantagem', seq(5, 17, 2)).expressao).toBe('2d20kh1+d4');
    expect(rollExpression('vantagem', seq(20, 3)).destaque).toBe('critico');
  });

  it('explica o erro nas fórmulas novas', () => {
    expect(() => rollExpression('2d6 vantagem')).toThrow(/um d20/);
    expect(() => rollExpression('2d20 vantagem')).toThrow(/um d20/);
    expect(() => rollExpression('d20+d20 vantagem')).toThrow(/um d20/);
    expect(() => rollExpression('d6!>5')).toThrow(/!>=5/);
    expect(() => rollExpression('d6!>=2')).toThrow(/metade/);
    expect(() => rollExpression('31d6!')).toThrow(/30/);
    for (const bad of ['vantagem5', 'd20 vantagem 5', 'd20-vantagem', 'vantagem desvantagem', 'd6!!', 'd6!>=7', '4d6dl4', '4d6kh3dl1', '4d6kh0']) {
      expect(isValidExpression(bad), bad).toBe(false);
    }
  });

  it('o gerador fica dentro do intervalo', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(secureRandom(6));
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

it('bonus com sinal', () => {
  expect([bonus(3), bonus(-1), bonus(0)]).toEqual(['+3', '-1', '']);
});

it('escreve o termo como foi pedido', () => {
  const label = (e: string) => termLabel(rollExpression(e, () => 1).termos[0] as DieTerm);
  expect(['d20', '4d6dl1', '3d6!', '2d10kh1!>=9'].map(label)).toEqual(['1d20', '4d6dl1', '3d6!', '2d10!>=9kh1']);
});
