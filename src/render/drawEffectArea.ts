import type { Graphics } from 'pixi.js';
import type { EffectArea } from '../core/tools/effectArea';
import type { Token } from '../core/doc/objects';
import type { GridSystem } from '../core/grid/GridSystem';

/** Acima disto, as células saem sem contorno próprio (mapa inteiro coberto). */
const MAX_OUTLINED = 3000;

/** Área de efeito: células atingidas, contorno da forma e um anel com selo em cada token atingido. */
export function drawEffectArea(g: Graphics, grid: GridSystem, area: EffectArea, tokens: readonly Token[], color: number | string, z: number) {
  const { cells, outline, cut } = area;
  const trace = () => {
    if ('points' in outline) g.poly(outline.points.flatMap((p) => [p.x, p.y]));
    else g.circle(outline.center.x, outline.center.y, outline.radius);
  };
  if (cut || (cells.length && cells.length <= MAX_OUTLINED)) {
    const polys = () => { for (const c of cells) g.poly(grid.cellPolygon(c).flatMap((p) => [p.x, p.y])); };
    if (cells.length) { polys(); g.fill({ color, alpha: 0.32 }); }
    if (cells.length && cells.length <= MAX_OUTLINED) { polys(); g.stroke({ width: 1 / z, color, alpha: 0.8 }); }
  } else {
    trace(); g.fill({ color, alpha: 0.32 });
  }
  // Cortada, o contorno fica mais leve: ele mostra o alcance, e as células, o que é atingido.
  trace(); g.stroke({ width: (cut ? 4 : 6) / z, color: 0xffffff, alpha: cut ? 0.5 : 0.85, join: 'round' });
  trace(); g.stroke({ width: (cut ? 2 : 3) / z, color, alpha: cut ? 0.7 : 1, join: 'round' });
  for (const t of tokens) {
    const r = (t.size * grid.cellSize * 0.9) / 2 + 3 / z;
    g.circle(t.x, t.y, r).stroke({ width: 7 / z, color: 0xffffff, alpha: 0.95 });
    g.circle(t.x, t.y, r).stroke({ width: 3.5 / z, color });
    // Além do anel colorido, um selo "!" marca o token atingido.
    const x = t.x + r * 0.72, y = t.y - r * 0.72;
    g.circle(x, y, 8 / z).fill(0xffffff).stroke({ width: 2 / z, color });
    g.moveTo(x, y - 4 / z).lineTo(x, y + 0.8 / z).stroke({ width: 2.4 / z, color: 0x1b1e26, cap: 'round' });
    g.circle(x, y + 4 / z, 1.4 / z).fill(0x1b1e26);
  }
}
