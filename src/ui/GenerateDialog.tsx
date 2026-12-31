import { useEffect, useRef, useState } from 'react';
import { GENERATORS, type GeneratorKind } from '../core/procgen';
import { randomSeedText, seedFromText } from '../core/procgen/rng';

interface Props {
  hex: boolean;
  initial: { kind: GeneratorKind; seed: string } | null;
  onGenerate: (kind: GeneratorKind, seedText: string, seed: number) => void;
  onCancel: () => void;
  /** Há um mapa que vai ser trocado (falso na tela de início). */
  replaces?: boolean;
  /** Gerar só dentro da seleção em área: os tipos que ela aceita. */
  area?: GeneratorKind[];
}

/** Escolha do gerador e da semente. O resultado substitui o mapa atual (com desfazer). */
export function GenerateDialog({ hex, initial, onGenerate, onCancel, replaces = true, area }: Props) {
  const listed = area ? GENERATORS.filter((g) => g.kind === 'dungeon' || g.kind === 'cave') : GENERATORS;
  const blocked = (g: (typeof GENERATORS)[number]) => (area ? !area.includes(g.kind) : hex && g.squareOnly);
  const available = listed.filter((g) => !blocked(g));
  const [kind, setKind] = useState<GeneratorKind>(
    initial && available.some((g) => g.kind === initial.kind) ? initial.kind : available[0].kind,
  );
  const [seed, setSeed] = useState(randomSeedText);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancelEvt = (e: Event) => { e.preventDefault(); onCancel(); };
    d.addEventListener('cancel', onCancelEvt);
    return () => d.removeEventListener('cancel', onCancelEvt);
  }, [onCancel]);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="gen-title">
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          const text = seed.trim() || randomSeedText();
          onGenerate(kind, text, seedFromText(text));
        }}
      >
        <h2 id="gen-title">{area ? 'Gerar na área' : 'Gerar mapa'}</h2>
        {area && <p className="warn">Substitui só o que está selecionado dentro da área. O resto do mapa, os tokens e a névoa ficam. Dá para desfazer com Ctrl+Z.</p>}
        {!area && replaces && <p className="warn">Substitui o terreno, as estradas, os rios, as paredes e os objetos do mapa atual. Os tokens ficam. Dá para desfazer com Ctrl+Z.</p>}
        <div className="gen-kinds" role="radiogroup" aria-label="Tipo de mapa">
          {listed.map((g) => {
            const disabled = blocked(g);
            return (
              <label key={g.kind} className={`gen-kind${kind === g.kind ? ' active' : ''}${disabled ? ' disabled' : ''}`}>
                <input type="radio" name="gen-kind" checked={kind === g.kind} disabled={disabled} onChange={() => setKind(g.kind)} />
                <strong>{g.name}</strong>
                <span>{!disabled ? g.description : hex ? 'Precisa de grid quadrado.' : 'Precisa de uma área retangular.'}</span>
              </label>
            );
          })}
        </div>
        <label>
          Semente
          <div className="seed-row">
            <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={40} aria-label="Semente" />
            <button type="button" onClick={() => setSeed(randomSeedText())}>Sortear</button>
          </div>
          <small>A mesma semente gera sempre o mesmo mapa (no mesmo tamanho).</small>
        </label>
        <div className="actions">
          <button type="button" onClick={onCancel}>Cancelar</button>
          <button type="submit" className="primary">Gerar</button>
        </div>
      </form>
    </dialog>
  );
}
