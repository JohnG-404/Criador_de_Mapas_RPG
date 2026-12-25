import { useEffect, useRef } from 'react';
import blankImg from '../../assets/inicio/em-branco.webp';
import exampleImg from '../../assets/inicio/exemplo.webp';
import generatedImg from '../../assets/inicio/gerado.webp';
import { UiIcon } from './icons';

export type StartChoice = 'blank' | 'generate' | 'example' | 'file' | 'cloud';

const CARDS: { id: StartChoice; name: string; desc: string; img: string }[] = [
  { id: 'blank', name: 'Mapa em branco', desc: 'Escolha o tamanho e o tipo de grid e desenhe do zero.', img: blankImg },
  { id: 'generate', name: 'Gerar um mapa', desc: 'Masmorra, caverna, região, vila, taverna ou casa, prontas para mudar.', img: generatedImg },
  { id: 'example', name: 'Abrir um exemplo', desc: 'Uma estalagem com adega, personagens, inimigos e névoa, para mexer à vontade.', img: exampleImg },
];

/** Tela de início: aparece na primeira abertura e em Arquivo → Primeiros passos. */
export function StartDialog({ first, focus, tips, onTips, onPick, onClose }: {
  first: boolean;
  /** Cartão que recebe o foco ao voltar de um dos caminhos. */
  focus: StartChoice | null;
  tips: boolean;
  onTips: (on: boolean) => void;
  onPick: (choice: StartChoice) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) {
      d.showModal();
      d.querySelector<HTMLElement>(`[data-choice="${focus ?? 'blank'}"]`)?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- o foco vale só ao abrir
  }, []);

  useEffect(() => {
    const d = ref.current!;
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  return (
    <dialog ref={ref} className="dialog start-dialog" aria-labelledby="start-title">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); onClose(); }}>
        <h2 id="start-title">Como você quer começar?</h2>
        <div className="start-cards">
          {CARDS.map((c) => (
            <button key={c.id} type="button" className="start-card" data-choice={c.id} onClick={() => onPick(c.id)}>
              <img src={c.img} alt="" width={400} height={250} />
              <span className="start-card-text">
                <strong>{c.name}</strong>
                <span>{c.desc}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="start-other">
          <span>Já tem um mapa?</span>
          <button type="button" data-choice="file" onClick={() => onPick('file')}><UiIcon name="chest" />Abrir arquivo</button>
          <button type="button" data-choice="cloud" onClick={() => onPick('cloud')}><UiIcon name="cloud" />Abrir da nuvem</button>
        </div>
        <div className="actions">
          <label className="switch">
            <input type="checkbox" checked={tips} onChange={(e) => onTips(e.target.checked)} />
            <span className="switch-track" aria-hidden="true" />
            <span>Mostrar dicas das ferramentas</span>
          </label>
          <button type="submit">{first ? 'Explorar sem escolher' : 'Fechar'}</button>
        </div>
      </form>
    </dialog>
  );
}
