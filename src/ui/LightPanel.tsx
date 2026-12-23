import { AMBIENTS, LIGHT_COLORS, MAX_LIGHT_RADIUS, MIN_LIGHT_RADIUS, type Ambient } from '../core/doc/lighting';
import { objectAsset } from '../core/doc/objects';
import type { Editor } from '../editor/Editor';

const AMBIENT_HELP: Record<Ambient, string> = {
  claro: 'Tudo iluminado, como de dia. As tochas não mudam nada.',
  penumbra: 'O mapa fica mais escuro e as tochas aparecem, mas os personagens enxergam normalmente.',
  escuro: 'Os personagens só enxergam o que está iluminado ou dentro da visão no escuro deles. Inimigos fora da luz somem da tela dos jogadores.',
};

/** Opções da ferramenta Luz: luz ambiente do mapa e a fonte de luz selecionada. */
export function LightPanel({ editor }: { editor: Editor }) {
  const ambient = editor.doc.ambient.get();
  const obj = editor.selectedObject();
  const tok = editor.selectedToken();
  return (
    <>
      <section>
        <h2>Luz do mapa</h2>
        <div className="segmented three" role="radiogroup" aria-label="Luz do mapa">
          {AMBIENTS.map((a) => (
            <button key={a.key} role="radio" aria-checked={ambient === a.key} className={ambient === a.key ? 'active' : ''} onClick={() => editor.setAmbient(a.key)}>
              {a.name}
            </button>
          ))}
        </div>
        <p className="help">{AMBIENT_HELP[ambient]}</p>
      </section>
      {(obj || tok) && (
        <section data-testid="light-source">
          <h2>{obj ? objectAsset(obj.asset)?.name ?? 'Objeto' : tok!.name}</h2>
          <LightControls editor={editor} />
        </section>
      )}
      <section>
        <h2>Fontes de luz</h2>
        <ul className="help-list">
          <li>Clique no mapa para pôr uma tocha acesa.</li>
          <li>Clique numa tocha ou fogueira para apagar ou acender.</li>
          <li>Clique num token para ele carregar uma tocha.</li>
          <li>Qualquer objeto pode iluminar: escolha com Selecionar e marque <b>Emite luz</b>.</li>
        </ul>
        <p className="help">Paredes e portas fechadas bloqueiam a luz. Uma tocha bem em cima da linha da parede ilumina os dois lados.</p>
      </section>
    </>
  );
}

/** Luz do objeto ou token selecionado: acesa ou não, alcance e cor. */
export function LightControls({ editor }: { editor: Editor }) {
  const light = editor.selectedLight();
  const on = !!light && !light.off;
  const meters = light ? light.radius * editor.doc.options.cellMeters : 0;
  return (
    <div className="light-controls" data-testid="light-controls">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => editor.updateLight({ on: e.target.checked })} />
        Emite luz
      </label>
      {on && (
        <>
          <label className="inline-number">
            Alcance (células)
            <input
              type="number"
              min={MIN_LIGHT_RADIUS}
              max={MAX_LIGHT_RADIUS}
              value={light.radius}
              onChange={(e) => editor.updateLight({ radius: Number(e.target.value) || MIN_LIGHT_RADIUS })}
            />
          </label>
          <div className="colors" role="radiogroup" aria-label="Cor da luz">
            {LIGHT_COLORS.map((c) => (
              <button
                key={c.color}
                role="radio"
                aria-checked={light.color === c.color}
                aria-label={c.name}
                title={c.name}
                className={light.color === c.color ? 'active' : ''}
                style={{ background: c.color }}
                onClick={() => editor.updateLight({ color: c.color })}
              />
            ))}
          </div>
          <p className="help">
            {meters.toLocaleString('pt-BR')} m de alcance.
            {editor.doc.ambient.get() === 'claro' && ' O mapa está claro, então a luz não aparece: mude com a ferramenta Luz (I).'}
          </p>
        </>
      )}
    </div>
  );
}
