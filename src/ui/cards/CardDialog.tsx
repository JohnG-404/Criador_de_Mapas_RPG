import { useEffect, useRef, useState } from 'react';
import { cleanCard, TEXT_MAX, TITLE_MAX, type RevealCard } from '../../online/cards';
import { readCardImage } from '../importImage';
import { CardView } from './CardView';

interface Props {
  draft: RevealCard;
  onDraft: (change: (d: RevealCard) => RevealCard) => void;
  /** Há um cartão na tela dos jogadores. */
  shown: boolean;
  onShow: (card: RevealCard) => void;
  onHide: () => void;
  onClose: () => void;
}

/** Mestre: monta o cartão, confere como vai ficar e mostra. */
export function CardDialog({ draft, onDraft, shown, onShow, onHide, onClose }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = cleanCard(draft);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  const pick = async (file: File) => {
    setError('');
    setBusy(true);
    try {
      const image = await readCardImage(file);
      onDraft((d) => ({ ...d, image }));
    } catch (e) {
      setError((e as Error).message || 'Não foi possível ler a imagem.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog card-dialog" aria-labelledby="card-title">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); if (ready && !busy) onShow(ready); }}>
        <h2 id="card-title">Cartão de revelação</h2>
        <p className="dialog-text">Uma carta, uma pista ou um retrato em tela cheia, na janela dos jogadores e na sala online.</p>
        <label>
          <span>Título (opcional)</span>
          <input value={draft.title} maxLength={TITLE_MAX} onChange={(e) => { const title = e.target.value; onDraft((d) => ({ ...d, title })); }} />
        </label>
        <label>
          <span>Texto</span>
          <textarea value={draft.text} maxLength={TEXT_MAX} rows={5} onChange={(e) => { const text = e.target.value; onDraft((d) => ({ ...d, text })); }} />
        </label>
        <div className="card-image-row">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy}>{busy ? 'Lendo a imagem…' : draft.image ? 'Trocar imagem' : 'Escolher imagem'}</button>
          {draft.image && <button type="button" onClick={() => onDraft(({ image: _old, ...d }) => d)}>Tirar imagem</button>}
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            hidden
            data-testid="card-image"
            onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void pick(file); }}
          />
        </div>
        {error && <p className="warn" role="alert">{error}</p>}
        <div className="card-preview" role="region" aria-label="Como os jogadores vão ver" tabIndex={0}>
          {ready ? <CardView card={ready} /> : <p>Escreva um texto ou escolha uma imagem para ver como fica.</p>}
        </div>
        <div className="actions">
          {shown && <button type="button" className="card-hide" onClick={onHide}>Recolher</button>}
          <button type="button" onClick={onClose}>Fechar</button>
          <button type="submit" className="primary" disabled={!ready || busy}>Mostrar aos jogadores</button>
        </div>
      </form>
    </dialog>
  );
}
