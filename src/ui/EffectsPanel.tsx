import { GLOW_COLORS, MAX_GLOW_RADIUS, MIN_GLOW_RADIUS, type Strength } from '../core/doc/effects';
import { objectAsset } from '../core/doc/objects';
import type { Ambience } from '../audio/useAmbience';
import type { Editor } from '../editor/Editor';
import { SoundPanel } from './SoundPanel';
import { reducedMotion } from './a11y/settings';

const RAIN = ['Nenhuma', 'Fraca', 'Forte'];
const MIST = ['Nenhuma', 'Leve', 'Densa'];

/** Opções da ferramenta Efeitos: clima, água e som do mapa e o brilho do item selecionado. */
export function EffectsPanel({ editor, ambience }: { editor: Editor; ambience: Ambience }) {
  const w = editor.doc.weather.get();
  const obj = editor.selectedObject();
  const tok = editor.selectedToken();
  return (
    <>
      {reducedMotion() && (
        <p className="help">Os efeitos estão parados porque a opção de reduzir movimento está ligada (no sistema ou em Acessibilidade).</p>
      )}
      <section>
        <h2>Chuva</h2>
        <StrengthPicker label="Chuva" names={RAIN} value={w.rain} onChange={(rain) => editor.setWeather({ rain })} />
      </section>
      <section>
        <h2>Névoa no ar</h2>
        <StrengthPicker label="Névoa no ar" names={MIST} value={w.mist} onChange={(mist) => editor.setWeather({ mist })} />
        <p className="help">É só clima e não esconde nada. Para esconder áreas dos jogadores, use a ferramenta Névoa (N).</p>
        <label className="check">
          <input type="checkbox" checked={w.indoors} onChange={(e) => editor.setWeather({ indoors: e.target.checked })} />
          Também dentro das salas fechadas
        </label>
        <p className="help">Desmarcado, chuva e névoa ficam fora das salas fechadas por paredes e portas. Marque se um muro em volta de uma vila estiver segurando a chuva.</p>
      </section>
      <section>
        <h2>Água</h2>
        <label className="check">
          <input type="checkbox" checked={!w.stillWater} onChange={(e) => editor.setWeather({ stillWater: !e.target.checked })} />
          Água em movimento
        </label>
      </section>
      <SoundPanel editor={editor} ambience={ambience} />
      {(obj || tok) && (
        <section data-testid="glow-source">
          <h2>{obj ? objectAsset(obj.asset)?.name ?? 'Objeto' : tok!.name}</h2>
          <GlowControls editor={editor} />
        </section>
      )}
      <section>
        <h2>Brilho de magia</h2>
        <ul className="help-list">
          <li>Clique no chão para pôr um círculo mágico.</li>
          <li>Clique num objeto ou token para ele brilhar, e de novo para apagar.</li>
          <li>O brilho não ilumina o mapa. Para isso, marque também <b>Emite luz</b>.</li>
        </ul>
      </section>
    </>
  );
}

function StrengthPicker({ label, names, value, onChange }: { label: string; names: string[]; value: Strength; onChange: (v: Strength) => void }) {
  return (
    <div className="segmented three" role="radiogroup" aria-label={label}>
      {names.map((name, i) => (
        <button key={name} role="radio" aria-checked={value === i} className={value === i ? 'active' : ''} onClick={() => onChange(i as Strength)}>
          {name}
        </button>
      ))}
    </div>
  );
}

/** Brilho do objeto ou token selecionado: aceso ou não, tamanho e cor. */
export function GlowControls({ editor }: { editor: Editor }) {
  const glow = editor.selectedGlow();
  const on = !!glow && !glow.off;
  return (
    <div className="light-controls" data-testid="glow-controls">
      <label className="check">
        <input type="checkbox" checked={on} onChange={(e) => editor.updateGlow({ on: e.target.checked })} />
        Brilho de magia
      </label>
      {on && (
        <>
          <label className="inline-number">
            Raio do brilho (células)
            <input
              type="number"
              min={MIN_GLOW_RADIUS}
              max={MAX_GLOW_RADIUS}
              value={glow.radius}
              onChange={(e) => editor.updateGlow({ radius: Number(e.target.value) || MIN_GLOW_RADIUS })}
            />
          </label>
          <div className="colors" role="radiogroup" aria-label="Cor do brilho">
            {GLOW_COLORS.map((c) => (
              <button
                key={c.color}
                role="radio"
                aria-checked={glow.color === c.color}
                aria-label={c.name}
                title={c.name}
                className={glow.color === c.color ? 'active' : ''}
                style={{ background: c.color }}
                onClick={() => editor.updateGlow({ color: c.color })}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}
