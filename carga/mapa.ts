import { MapDocument } from '../src/core/doc/MapDocument';
import { OBJECT_ASSETS, TOKEN_COLORS } from '../src/core/doc/objects';
import { docToJson } from '../src/core/doc/serialize';

export const LADO = 1000;
export const OBJETOS = 2000;
export const TOKENS = 50;

/**
 * O mapa do teste de carga: 1000×1000 com manchas de terreno, 2000 objetos,
 * 50 tokens e algumas paredes. Sempre igual, para as medições se compararem.
 */
export function mapaEnorme(): string {
  const doc = new MapDocument({ name: 'Carga', gridKind: 'square', cols: LADO, rows: LADO, fill: 1, cellMeters: 1.5 });
  const celula = doc.grid.worldBounds().width / LADO;
  let semente = 1;
  const sorteio = () => (semente = (semente * 48271) % 2147483647) / 2147483647;

  const terreno = new Uint8Array(LADO * LADO);
  for (let r = 0; r < LADO; r++) {
    for (let c = 0; c < LADO; c++) terreno[r * LADO + c] = 1 + ((Math.floor(c / 37) + Math.floor(r / 29)) % 4);
  }
  doc.terrain.loadArray(terreno);

  // Espalhados pelo mapa inteiro, com uma parte no meio, onde a câmera trabalha.
  const lugar = (i: number) => {
    const faixa = i % 4 === 0 ? 60 : LADO - 2;
    const borda = (LADO - faixa) / 2;
    return { x: (borda + sorteio() * faixa) * celula, y: (borda + sorteio() * faixa) * celula };
  };
  for (let i = 0; i < OBJETOS; i++) {
    const id = `o${i}`;
    doc.objects.put(id, { id, asset: OBJECT_ASSETS[i % OBJECT_ASSETS.length].key, ...lugar(i), rot: 0, scale: 1 });
  }
  for (let i = 0; i < TOKENS; i++) {
    const id = `t${i}`;
    doc.tokens.put(id, { id, name: `Token ${i}`, size: 1, color: TOKEN_COLORS[i % TOKEN_COLORS.length], ...lugar(i) });
  }
  for (let i = 0; i < 400; i++) {
    const id = `p${i}`;
    const a = lugar(i);
    doc.walls.put(id, { id, kind: 'wall', a, b: { x: a.x + celula * 4, y: a.y } });
  }
  return docToJson(doc);
}
