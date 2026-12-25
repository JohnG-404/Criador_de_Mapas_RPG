import { normalizeRotation, type MapLabel } from '../core/doc/labels';
import type { MapObject } from '../core/doc/objects';
import type { MapPath } from '../core/doc/paths';
import type { WallSegment } from '../core/doc/walls';
import { boundsOf, isFlip, makeTransform, transformRect, type Transform, type TransformOp } from '../core/tools/transform';
import type { Clip } from './clipboard';
import type { AreaItem, SelectableLayer } from './Editor';

/** O item já no lugar novo, girado ou espelhado. */
export function transformItem(layer: SelectableLayer, item: AreaItem, t: Transform): AreaItem {
  const next = { ...item, ...t.map(item) };
  if (layer === 'objects') return { ...next, ...turnObject(item as MapObject, t) } as MapObject;
  if (layer === 'labels') {
    // O texto acompanha a inclinação, mas nunca sai espelhado, e quem estava de pé não fica de cabeça para baixo.
    const { rot } = item as MapLabel;
    let to = normalizeRotation(isFlip(t.op) ? -rot : rot + t.angle);
    if (upright(rot) && !upright(to)) to = normalizeRotation(to + 180);
    return { ...next, rot: to } as MapLabel;
  }
  if (layer === 'paths') {
    const { pts } = item as MapPath;
    const out: number[] = [];
    for (let i = 0; i + 2 < pts.length; i += 3) {
      const v = t.vector({ x: pts[i], y: pts[i + 1] });
      out.push(Math.round(v.x * 10) / 10 + 0, Math.round(v.y * 10) / 10 + 0, pts[i + 2]);
    }
    return { ...next, pts: out } as MapPath;
  }
  return next;
}

const upright = (rot: number) => rot <= 90 || rot >= 270;

/** Rotação e espelho de um objeto. O desenho espelha na largura; de cima para baixo é isso mais meia volta. */
export function turnObject(o: MapObject, t: Pick<Transform, 'op' | 'angle'>): Pick<MapObject, 'rot' | 'flip'> {
  if (!isFlip(t.op)) return { rot: (((o.rot + t.angle) % 360) + 360) % 360 };
  const rot = (((t.op === 'flip-x' ? -o.rot : 180 - o.rot) % 360) + 360) % 360;
  return { rot, flip: o.flip ? undefined : true };
}

export function transformWall(w: WallSegment, move: (p: WallSegment['a']) => WallSegment['a'], op: TransformOp): WallSegment {
  const a = move(w.a), b = move(w.b);
  // A folha da porta abre para um lado de a→b: trocar as pontas mantém o lado certo no espelho.
  return w.kind === 'door' && isFlip(op) ? { ...w, a: b, b: a } : { ...w, a, b };
}

/** O que vai ser colado, girado ou espelhado em volta da célula que segue o mouse. */
export function transformClip(clip: Clip, op: TransformOp, cellSize: number): Clip {
  const t = makeTransform(clip.grid, op, clip.ref);
  const cells = clip.cells.map((c) => ({ ...t.map(c), v: c.v }));
  const elevation = clip.elevation.map((c) => ({ ...t.map(c), v: c.v }));
  const walls = clip.walls.map((w) => transformWall(w, t.map, op));
  const items = clip.items.map(({ layer, item }) => ({ layer, item: transformItem(layer, item, t) }));
  let rect = clip.rect && transformRect(t, clip.rect);
  if (rect && clip.grid === 'hex' && !isFlip(op)) {
    // Uma caixa girada 60° não é mais uma caixa: vale a que envolve o conteúdo.
    rect = boundsOf([...cells, ...elevation, ...walls.flatMap((w) => [w.a, w.b]), ...items.map((i) => i.item)], cellSize * 0.4);
  }
  return { ...clip, rect, cells, elevation, walls, items };
}
