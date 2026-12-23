import { describe, expect, it } from 'vitest';
import old from './fixtures/campanha-v0.5.0.rpgmap?raw';
import { mapLights } from './lighting';
import { parseCampaign, serializeCampaign } from './serialize';

/** Arquivo de verdade, salvo pela versão 0.5.0 (antes da luz). Não atualizar: ele existe para provar que mapas antigos abrem. */
describe('arquivos .rpgmap antigos', () => {
  it('abre, fica claro e volta a ser salvo exatamente igual', () => {
    const c = parseCampaign(old);
    expect(c.maps.map((m) => m.options.name)).toEqual(['Estalagem da Estrada', 'Adega']);
    expect(c.maps.every((m) => m.ambient.get() === 'claro')).toBe(true);
    // As tochas antigas já viram fonte de luz se o mestre escurecer o mapa.
    expect(mapLights(c.maps[1])).toHaveLength(2);
    expect(JSON.parse(JSON.stringify(serializeCampaign(c)))).toEqual(JSON.parse(old));
  });
});
