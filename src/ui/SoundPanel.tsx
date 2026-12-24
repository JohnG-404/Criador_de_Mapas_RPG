import { useEffect, useRef } from 'react';
import type { Ambience } from '../audio/useAmbience';
import { SOUNDS, type MapSound } from '../core/doc/sound';
import type { Editor } from '../editor/Editor';
import { UiIcon } from './icons';

/** Som ambiente do mapa aberto: qual toca e o volume. Fica na ferramenta Efeitos. */
export function SoundPanel({ editor, ambience }: { editor: Editor; ambience: Ambience }) {
  const { sound, prefs, setPrefs, status } = ambience;
  const slider = useRef<HTMLInputElement>(null);
  /** Som antes de começar a arrastar o volume: o arrasto inteiro é um passo só no desfazer. */
  const before = useRef<MapSound | null>(null);
  useEffect(() => {
    const el = slider.current;
    if (!el) return;
    // O "change" nativo só vem ao soltar (o onChange do React vem a cada movimento).
    const done = () => {
      if (before.current) editor.commitSound(before.current);
      before.current = null;
    };
    el.addEventListener('change', done);
    return () => { el.removeEventListener('change', done); done(); };
  }, [editor, editor.doc, sound.id]);

  return (
    <section data-testid="sound-panel">
      <h2>Som ambiente</h2>
      <div className="sound-grid" role="radiogroup" aria-label="Som ambiente">
        {[{ id: null, name: 'Nenhum' }, ...SOUNDS].map((s) => (
          <button key={s.name} role="radio" aria-checked={sound.id === s.id} className={sound.id === s.id ? 'active' : ''} onClick={() => editor.setSound({ id: s.id })}>
            {s.name}
          </button>
        ))}
      </div>
      {sound.id && (
        <>
          <label className="sound-volume">
            <span>Volume <b>{sound.volume}%</b></span>
            <input
              ref={slider}
              type="range"
              min={0}
              max={100}
              step={5}
              value={sound.volume}
              aria-label="Volume do som ambiente"
              onChange={(e) => {
                before.current ??= sound;
                editor.doc.sound.set({ ...sound, volume: Number(e.target.value) });
              }}
            />
          </label>
          {!prefs.on && (
            <p className="help">Você silenciou o som neste computador. <button className="link-btn" onClick={() => setPrefs({ on: true })}>Ouvir</button></p>
          )}
          {status === 'error' && <p className="help" role="alert">Não foi possível tocar este som. Confira a internet e escolha de novo.</p>}
        </>
      )}
      <p className="help">Cada mapa tem o seu. Os jogadores da sala online também ouvem, e cada um pode silenciar no próprio aparelho.</p>
    </section>
  );
}

const TITLES = { loading: 'Carregando o som…', blocked: 'Clique em qualquer lugar para o som começar', error: 'Não foi possível tocar o som deste mapa' };

/** Liga e desliga o som só neste aparelho. Some quando o mapa não tem som. */
export function SoundToggle({ ambience }: { ambience: Ambience }) {
  const { sound, prefs, setPrefs, status } = ambience;
  if (!sound.id) return null;
  const { name } = SOUNDS.find((s) => s.id === sound.id)!;
  const note = prefs.on && status in TITLES ? TITLES[status as keyof typeof TITLES] : null;
  return (
    <button
      type="button"
      className={prefs.on ? 'active' : ''}
      aria-pressed={prefs.on}
      aria-label={`Som do mapa: ${name}`}
      title={note ?? (prefs.on ? `Som do mapa: ${name}. Clique para silenciar só neste aparelho` : `Ouvir o som do mapa: ${name}`)}
      data-sound={status}
      data-testid="sound-toggle"
      onClick={() => setPrefs({ on: !prefs.on })}
    >
      <UiIcon name={prefs.on ? 'sound' : 'soundOff'} />
    </button>
  );
}

/** Tela dos jogadores: ligar, desligar e ajustar o volume deste aparelho. */
export function PlayerSound({ ambience }: { ambience: Ambience }) {
  const { sound, prefs, setPrefs } = ambience;
  if (!sound.id) return null;
  return (
    <div className="player-sound" role="group" aria-label="Som neste aparelho">
      <SoundToggle ambience={ambience} />
      {prefs.on && (
        <input type="range" min={5} max={100} step={5} value={prefs.volume} aria-label="Volume neste aparelho"
          title="Volume neste aparelho" onChange={(e) => setPrefs({ volume: Number(e.target.value) })} />
      )}
    </div>
  );
}
