import { afterEach, describe, expect, it } from 'vitest';
import { buildReport, clean, clearErrors, frames, recordError, recordedErrors, setPrivateWords } from './errorReport';

afterEach(() => { clearErrors(); setPrivateWords(() => []); });

describe('limpeza do relatório', () => {
  it.each([
    ['ana.silva@exemplo.com já existe', '[e-mail] já existe'],
    ['Falhou GET https://abc.supabase.co/rest/v1/maps?id=eq.1', 'Falhou GET [endereço]'],
    ['em https://site.io/sala#k=segredo', 'em [endereço]'],
    ['em http://localhost:4173/assets/index-Ab12.js:3:9', 'em index-Ab12.js:3:9'],
    ['chave sb_publishable_Ab3dEf9 recusada', 'chave [chave] recusada'],
    ['token eyJhbGciOiJ9.eyJzdWIi.abc-123', 'token [chave]'],
    ['mapa 7f3e9a10-1c2b-4d5e-8f90-123456789abc sumiu', 'mapa [chave] sumiu'],
    ['abrir C:\\Users\\Ana Silva\\mapa.rpgmap', 'abrir [caminho]'],
    ['abrir /home/ana/mapa.rpgmap', 'abrir [caminho]'],
    ['servidor 192.168.0.10 caiu', 'servidor [ip] caiu'],
    ['Token "Lyra, a barda" inválido', 'Token "…" inválido'],
    ['Unexpected token \'a\', "{"nome":"Lyra"}" is not valid JSON', 'Texto JSON inválido'],
  ])('%s', (input, expected) => {
    expect(clean(input)).toBe(expected);
  });

  it('mantém o nome da propriedade, que ajuda a achar o erro', () => {
    expect(clean("Cannot read properties of undefined (reading 'x')")).toBe("Cannot read properties of undefined (reading 'x')");
  });

  it('troca os nomes que a pessoa escreveu, só como palavra inteira', () => {
    setPrivateWords(() => ['Lyra', 'Cripta de Vel', 'ab']);
    expect(clean('Lyra saiu de Cripta de Vel; Lyrando fica, ab também')).toBe('[nome] saiu de [nome]; Lyrando fica, ab também');
  });

  it('se ler os nomes falhar, vale a última lista', () => {
    setPrivateWords(() => ['Lyra']);
    expect(clean('Lyra')).toBe('[nome]');
    setPrivateWords(() => { throw new Error('app travado'); });
    expect(clean('Lyra')).toBe('[nome]');
  });

  it('da pilha, só função, arquivo e linha', () => {
    const stack = [
      'Error: segredo de ana@exemplo.com',
      '    at Editor.paint (https://site.io/assets/index-Ab12.js:10:5)',
      '    at https://site.io/assets/index-Ab12.js:11:6',
      'draw@file:///C:/Users/Ana/app/view.js:2:3',
    ].join('\n');
    expect(frames(stack)).toEqual(['Editor.paint (index-Ab12.js:10:5)', '? (index-Ab12.js:11:6)', 'draw (view.js:2:3)']);
  });
});

describe('relatório', () => {
  it('diz quando não houve erro', () => {
    const text = buildReport([['Mapas na campanha', 2]]);
    expect(text).toContain('Versão: ');
    expect(text).toContain('Mapas na campanha: 2');
    expect(text).toContain('Nenhum erro registrado');
  });

  it('lista os erros, junta repetidos e não despeja objetos', () => {
    recordError('erro', new TypeError('quebrou'));
    recordError('console.warn', 'aviso', { senha: 'segredo' });
    recordError('console.warn', 'aviso', { senha: 'outro' });
    const text = buildReport();
    expect(text).toContain('[erro] TypeError: quebrou');
    expect(text).toContain('(2×) aviso [objeto]');
    expect(text).not.toContain('segredo');
  });

  it('guarda só os 20 últimos', () => {
    for (let i = 0; i < 30; i++) recordError('erro', `falha ${i}`);
    expect(recordedErrors()).toHaveLength(20);
    expect(recordedErrors()[0].message).toBe('falha 10');
  });
});
