import { isRiver, MAX_PATH_WIDTH, MIN_PATH_WIDTH, PATH_WIDTH_STEP, ROAD_TERRAINS } from '../core/doc/paths';
import { terrainById } from '../core/doc/terrain';
import type { Editor, EditorState } from '../editor/Editor';
import { TERRAIN_TEXTURE_URLS } from '../render/terrainTextures';

/** Opções da ferramenta Estrada e rio, ou do caminho selecionado: tipo, piso e largura nas duas pontas. */
export function PathPanel({ editor, state }: { editor: Editor; state: EditorState }) {
  const sel = editor.selectedPath();
  const river = sel ? isRiver(sel) : state.pathMode === 'river';
  const road = sel && !river ? sel.terrain : state.roadTerrain;
  const [w0, w1] = editor.pathWidth;
  const slider = (label: string, value: number, onChange: (v: number) => void) => (
    <label className="slider">
      <span>{label} <output>{value.toLocaleString('pt-BR')} {value < 2 ? 'célula' : 'células'}</output></span>
      <input type="range" min={MIN_PATH_WIDTH} max={MAX_PATH_WIDTH} step={PATH_WIDTH_STEP} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
  return (
    <section data-testid="path-panel">
      <h2>{sel ? (river ? 'Rio selecionado' : 'Estrada selecionada') : 'Desenhar'}</h2>
      <div className="segmented" role="radiogroup" aria-label="Estrada ou rio">
        {([['road', 'Estrada'], ['river', 'Rio']] as const).map(([mode, label]) => (
          <button key={mode} role="radio" aria-checked={river === (mode === 'river')} className={river === (mode === 'river') ? 'active' : ''} onClick={() => editor.setPathStyle(mode)}>
            {label}
          </button>
        ))}
      </div>
      {slider('Largura no começo', w0, (v) => editor.setPathWidth(v, w1))}
      {slider('Largura no fim', w1, (v) => editor.setPathWidth(w0, v))}
      {!river && (
        <div className="terrains" role="radiogroup" aria-label="Piso da estrada">
          {ROAD_TERRAINS.map((id) => {
            const t = terrainById(id)!;
            return (
              <button key={id} role="radio" aria-checked={road === id} className={road === id ? 'active' : ''} onClick={() => editor.setPathStyle('road', id)} title={t.name}>
                <span className="swatch" style={{ backgroundImage: `url(${TERRAIN_TEXTURE_URLS[t.key]})` }} />
                <span className="terrain-name">{t.name}</span>
              </button>
            );
          })}
        </div>
      )}
      {sel && <button className="danger" onClick={() => editor.deleteSelection()}>Apagar (Del)</button>}
      <ul className="help-list">
        {state.tool === 'path' ? (
          <>
            <li>Arraste no mapa: o traço fica suave sozinho. Segure <kbd>Shift</kbd> para uma reta.</li>
            <li>Clique numa estrada ou rio para ajustar a largura e o piso.</li>
            <li><kbd>Alt</kbd> + clique apaga. <kbd>[</kbd> e <kbd>]</kbd> mudam a largura.</li>
            <li>Ficam por cima do terreno: o Pincel e a Borracha não mexem neles.</li>
          </>
        ) : <li>Arraste a linha para mover. <kbd>[</kbd> e <kbd>]</kbd> mudam a largura.</li>}
      </ul>
    </section>
  );
}
