import { describe, expect, it } from 'vitest';
import { exampleCampaign } from './exampleMap';
import { FOG_CLEAR, FOG_HIDDEN } from './MapDocument';
import { objectAsset } from './objects';
import { campaignToJson, parseCampaign, serializeCampaign } from './serialize';
import { terrainById } from './terrain';
import { tokenTemplate } from './tokenTemplates';

describe('mapa de exemplo', () => {
  it('salva e abre no formato .rpgmap sem perder nada', () => {
    const c = exampleCampaign();
    const back = parseCampaign(campaignToJson(c));
    expect(serializeCampaign(back)).toEqual(serializeCampaign(c));
    expect(back.maps.map((m) => m.options.name)).toEqual(['Estalagem da Estrada', 'Adega']);
    expect(back.active).toBe(back.players);
  });

  it('usa só terrenos, objetos e modelos de token que existem, dentro do mapa', () => {
    for (const m of exampleCampaign().maps) {
      const { cols, rows } = m.options;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const t = m.terrain.get(c, r);
        if (t) expect(terrainById(t)).toBeDefined();
      }
      for (const o of m.objects.all()) expect(objectAsset(o.asset), o.asset).toBeDefined();
      for (const t of m.tokens.all()) expect(tokenTemplate(t.template), t.name).toBeDefined();
      for (const p of [...m.objects.all(), ...m.tokens.all(), ...m.notes.all(), ...m.links.all()]) expect(m.grid.worldToCell(p)).not.toBeNull();
    }
  });

  it('as passagens ligam os dois mapas e a iniciativa aponta para tokens do mapa', () => {
    const [inn, cellar] = exampleCampaign().maps;
    expect(inn.links.all().map((l) => l.target)).toEqual([cellar.id]);
    expect(cellar.links.all().map((l) => l.target)).toEqual([inn.id]);
    const { entries } = inn.initiative.get();
    expect(entries).toHaveLength(inn.tokens.size);
    expect(entries.every((e) => inn.tokens.get(e.id))).toBe(true);
  });

  it('a névoa mostra a estrada e esconde a cozinha e a adega', () => {
    const [inn, cellar] = exampleCampaign().maps;
    expect(inn.fog.get(13, 17)).toBe(FOG_CLEAR);
    expect(inn.fog.get(21, 7)).toBe(FOG_HIDDEN);
    expect(cellar.fog.get(6, 7)).toBe(FOG_HIDDEN);
  });
});
