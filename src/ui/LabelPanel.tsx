import { useEffect, useRef, useState } from 'react';
import { MAX_LABEL_CHARS, MAX_LABEL_SIZE, MIN_LABEL_SIZE } from '../core/doc/labels';
import type { Editor, EditorState } from '../editor/Editor';

/** Opções da ferramenta Rótulo, ou do rótulo selecionado: texto, tamanho e rotação. */
export function LabelPanel({ editor, state }: { editor: Editor; state: EditorState }) {
  const label = editor.selectedLabel();
  const size = editor.labelSize;
  return (
    <section data-testid="label-panel">
      <h2>{label ? 'Rótulo selecionado' : 'Rótulos'}</h2>
      {label && <LabelText key={label.id} editor={editor} text={label.text} />}
      <label className="slider">
        <span>Tamanho <output>{size.toLocaleString('pt-BR')} {size < 2 ? 'célula' : 'células'}</output></span>
        <input type="range" min={MIN_LABEL_SIZE} max={MAX_LABEL_SIZE} step={0.1} value={size} aria-label="Tamanho do rótulo" onChange={(e) => editor.updateLabel({ size: Number(e.target.value) })} />
      </label>
      {label && (
        <>
          <label className="slider">
            <span>Rotação <output>{label.rot}°</output></span>
            <input type="range" min={0} max={355} step={5} value={label.rot} aria-label="Rotação do rótulo" onChange={(e) => editor.updateLabel({ rot: Number(e.target.value) })} />
          </label>
          <button className="danger" onMouseDown={(e) => e.preventDefault()} onClick={() => editor.deleteSelection()}>Apagar rótulo</button>
        </>
      )}
      <ul className="help-list">
        {state.tool === 'label' && <li>Clique no mapa para escrever o nome de uma sala, rua ou região. Segure <kbd>Shift</kbd> para posição livre.</li>}
        <li>Os jogadores também veem, menos onde houver névoa de guerra ou escuridão no centro do texto.</li>
        <li>Arraste um rótulo para mover.</li>
      </ul>
    </section>
  );
}

/** O texto é editado aqui e gravado (uma vez no histórico) ao sair do campo. */
function LabelText({ editor, text: saved }: { editor: Editor; text: string }) {
  const [text, setText] = useState(saved);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { setText(saved); }, [saved]);
  // Rótulo novo: foca o campo depois que o clique no mapa termina (senão o mapa pega o foco de volta).
  useEffect(() => {
    if (saved) return;
    const t = window.setTimeout(() => ref.current?.focus(), 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <input
      ref={ref}
      className="text-input"
      aria-label="Texto do rótulo"
      value={text}
      maxLength={MAX_LABEL_CHARS}
      placeholder="Ex.: Biblioteca"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => editor.updateLabel({ text })}
      onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
    />
  );
}
