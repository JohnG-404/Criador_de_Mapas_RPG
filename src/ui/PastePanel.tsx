import { AREA_KINDS, type Editor, type EditorState } from '../editor/Editor';
import { clipCounts, type Clip } from '../editor/clipboard';
import { TransformButtons } from './TransformButtons';
import { KIND_NAMES } from './AreaSelectionPanel';

/** "12 células, 3 objetos e 1 token". */
export function clipSummary(clip: Clip) {
  const counts = clipCounts(clip);
  const parts = AREA_KINDS.filter((k) => counts[k]).map((k) => `${counts[k]!.toLocaleString('pt-BR')} ${KIND_NAMES[k][counts[k] === 1 ? 0 : 1]}`);
  return new Intl.ListFormat('pt-BR').format(parts);
}

/** Copiar, colar e duplicar, no fim das opções da ferramenta Selecionar. */
export function ClipboardButtons({ editor, state }: { editor: Editor; state: EditorState }) {
  const some = editor.hasSelection;
  if (state.placing || (!some && !state.clipboard)) return null;
  return (
    <section data-testid="clipboard-buttons">
      <h2>Copiar e colar</h2>
      <div className="row-buttons">
        {some && <button onClick={() => editor.copySelection()} title="Copiar (Ctrl+C)">Copiar</button>}
        {some && <button onClick={() => editor.duplicateSelection()} title="Pegar uma cópia da seleção e escolher onde soltar (Ctrl+D)">Duplicar</button>}
        <button disabled={!state.clipboard} onClick={() => editor.startPaste()} title="Colar (Ctrl+V)">Colar</button>
      </div>
      {state.clipboard && <p className="help">Copiado: {clipSummary(state.clipboard)}. Dá para colar em outro mapa da campanha.</p>}
    </section>
  );
}

/** Aviso sobre o mapa enquanto o fantasma do que vai ser colado segue o mouse. */
export function PasteBar({ editor, clip }: { editor: Editor; clip: Clip }) {
  const blocked = editor.pasteBlocked(clip);
  const layers = blocked.layers.map((id) => editor.layerName(id));
  return (
    <div className="paste-bar" role="status" data-testid="paste-bar">
      <p><strong>Colando {clipSummary(clip)}.</strong> Clique ou toque no mapa para soltar. <kbd>Shift</kbd> + clique solta e continua.</p>
      {blocked.grid && <p className="paste-warn">Terreno, relevo e paredes ficam de fora: este mapa tem outro tipo de grid.</p>}
      {layers.length > 0 && <p className="paste-warn">Ficam de fora as camadas ocultas ou travadas: {layers.join(', ')}.</p>}
      <TransformButtons editor={editor} />
      <div className="row-buttons">
        <button onClick={() => editor.dropPaste()}>Soltar aqui (Enter)</button>
        <button onClick={() => editor.cancelPaste()}>Cancelar (Esc)</button>
      </div>
    </div>
  );
}
