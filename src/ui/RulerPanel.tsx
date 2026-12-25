import { useSyncExternalStore } from 'react';
import { areaOnMap } from '../core/tools/areaOnMap';
import { AREA_SHAPES, areaLabel, tokensInArea, type AreaShape } from '../core/tools/effectArea';
import type { Editor, EditorState } from '../editor/Editor';
import { TOOL_ICONS, ToolIcon } from './toolIcons';

/** Formatos da régua: medir distância ou desenhar uma área de efeito. */
export const RULER_SHAPES: { id: AreaShape | null; name: string; icon: string }[] = [
  { id: null, name: 'Distância', icon: TOOL_ICONS.ruler },
  ...AREA_SHAPES.map((s) => ({ ...s, icon: { cone: 'M4 12 20 4v16z', circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', line: 'M5 21l-2-2L19 3l2 2z', square: 'M5 5h14v14H5z' }[s.id] })),
];

export function RulerPanel({ editor, state }: { editor: Editor; state: EditorState }) {
  const shape = state.rulerShape;
  return (
    <section>
      <h2>Régua</h2>
      <div className="ruler-shapes" role="radiogroup" aria-label="Formato da régua">
        {RULER_SHAPES.map((s) => (
          <button key={s.name} type="button" role="radio" aria-checked={shape === s.id} className={shape === s.id ? 'active' : ''} onClick={() => editor.setRulerShape(s.id)}>
            <ToolIcon d={s.icon} size={18} />{s.name}
          </button>
        ))}
      </div>
      {shape === null ? (
        <p className="help">Arraste de uma célula a outra para medir. A diagonal conta como 1 célula. <kbd>Esc</kbd> apaga a medida.</p>
      ) : (
        <>
          <AreaHits editor={editor} />
          <label className="check">
            <input type="checkbox" checked={state.shareAreas} onChange={(e) => editor.setShareAreas(e.target.checked)} />
            Mostrar aos jogadores
          </label>
          {state.shareAreas && editor.doc !== editor.playerDoc && <p className="help">Os jogadores estão em outro mapa e não veem esta área.</p>}
          <p className="help">
            {shape === 'circle' ? 'Arraste do centro até a borda. Comece num canto do grid ou no meio de uma célula.'
              : shape === 'square' ? 'Arraste de um canto ao outro do quadrado.'
                : 'Arraste de quem lança até onde a área chega. A célula de origem não é atingida.'}
            {' '}<kbd>Esc</kbd> apaga a área. Paredes e portas fechadas seguram a área; se ela começar em cima de uma parede, vale o lado para onde você arrastar.
          </p>
        </>
      )}
    </section>
  );
}

/** Quem está na área desenhada agora. */
function AreaHits({ editor }: { editor: Editor }) {
  const { ruler } = useSyncExternalStore((fn) => editor.onOverlay(fn), () => editor.overlay);
  const { grid, tokens, options } = editor.doc;
  const area = ruler?.shape ? areaOnMap(editor.doc, ruler.shape, ruler.a, ruler.b) : null;
  if (!area) return null;
  const hit = tokensInArea(grid, area, tokens.all());
  return (
    <div className="area-hits" data-testid="area-hits">
      <strong>{areaLabel(area, options.cellMeters)}</strong>
      <span>{area.cells.length} {area.cells.length === 1 ? 'célula' : 'células'}</span>
      <span>{hit.length ? `Atingidos: ${hit.map((t) => t.name).join(', ')}` : 'Nenhum token atingido'}</span>
    </div>
  );
}
