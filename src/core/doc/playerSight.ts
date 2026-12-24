import { darknessHides } from './lighting';
import { FOG_HIDDEN, type MapDocument } from './MapDocument';
import type { Token } from './objects';

/** Os jogadores podem saber deste token? Inimigos na névoa ou no escuro, não. */
export function shownToPlayers(doc: MapDocument): (t: Token) => boolean {
  const inDark = darknessHides(doc);
  return (t) => {
    if (t.pc) return true;
    const c = doc.grid.worldToCell(t);
    return !(c && doc.fog.get(c.col, c.row) === FOG_HIDDEN) && !inDark(t);
  };
}
