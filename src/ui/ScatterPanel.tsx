import { MAX_DENSITY, SCATTER_MIXES } from '../core/tools/scatter';
import type { Editor, EditorState } from '../editor/Editor';

const DENSITY_NAMES = ['Bem poucos', 'Poucos', 'Normal', 'Muitos', 'Lotado'];

/** Um objeto por clique ou o pincel que espalha uma mistura deles. */
export function ObjectModePicker({ editor, state }: { editor: Editor; state: EditorState }) {
  const { on } = state.scatter;
  return (
    <div className="segmented" role="radiogroup" aria-label="Como colocar objetos">
      {([[false, 'Um por clique'], [true, 'Espalhar']] as const).map(([v, label]) => (
        <button key={label} role="radio" aria-checked={on === v} className={on === v ? 'active' : ''} onClick={() => editor.setScatter({ on: v })}>{label}</button>
      ))}
    </div>
  );
}

/** Opções do pincel de objetos. */
export function ScatterPanel({ editor, state }: { editor: Editor; state: EditorState }) {
  const s = state.scatter;
  const same = (assets: string[]) => assets.length === s.assets.length && assets.every((k) => s.assets.includes(k));
  return (
    <section data-testid="scatter-panel">
      <div className="segmented" role="radiogroup" aria-label="O que o pincel faz">
        {([[false, 'Pôr'], [true, 'Tirar']] as const).map(([v, label]) => (
          <button key={label} role="radio" aria-checked={s.erase === v} className={s.erase === v ? 'active' : ''} onClick={() => editor.setScatter({ erase: v })}>{label}</button>
        ))}
      </div>
      <h2>Mistura</h2>
      <div className="segmented three" role="radiogroup" aria-label="Mistura pronta">
        {SCATTER_MIXES.map((m) => (
          <button key={m.id} role="radio" aria-checked={same(m.assets)} className={same(m.assets) ? 'active' : ''} onClick={() => editor.setScatter({ assets: m.assets })}>{m.name}</button>
        ))}
      </div>
      <label className="slider">
        <span>Quantidade <output data-testid="scatter-density">{DENSITY_NAMES[s.density - 1]}</output></span>
        <input
          type="range" min={1} max={MAX_DENSITY} value={s.density} aria-label="Quantidade de objetos" aria-valuetext={DENSITY_NAMES[s.density - 1]}
          onChange={(e) => editor.setScatter({ density: Number(e.target.value) })}
        />
      </label>
      <label className="check">
        <input type="checkbox" checked={s.varySize} onChange={(e) => editor.setScatter({ varySize: e.target.checked })} />
        Variar o tamanho
      </label>
      <label className="check">
        <input type="checkbox" checked={s.spin} onChange={(e) => editor.setScatter({ spin: e.target.checked })} />
        Girar cada um para um lado
      </label>
      <label className="check">
        <input type="checkbox" checked={s.avoid} onChange={(e) => editor.setScatter({ avoid: e.target.checked })} />
        Desviar de água, estradas e paredes
      </label>
      <p className="help">
        {s.erase ? 'Arraste para tirar só os objetos da mistura, na camada em uso.' : 'Arraste no mapa para espalhar; passe de novo para adensar.'} <kbd>Alt</kbd> inverte entre pôr e tirar.
      </p>
    </section>
  );
}
