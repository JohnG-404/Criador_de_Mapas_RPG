import { useEffect, useRef } from 'react';

/** Confirma antes de trocar o mapa da pessoa pelo mapa de exemplo. */
export function ExampleMapDialog({ mapCount, onOpen, onCancel }: {
  /** Quantos mapas a campanha atual tem. */
  mapCount: number;
  onOpen: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancelEvt = (e: Event) => { e.preventDefault(); onCancel(); };
    d.addEventListener('cancel', onCancelEvt);
    return () => d.removeEventListener('cancel', onCancelEvt);
  }, [onCancel]);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="example-title">
      <form method="dialog" onSubmit={(e) => { e.preventDefault(); onOpen(); }}>
        <h2 id="example-title">Abrir mapa de exemplo</h2>
        <p className="warn">
          {mapCount > 1 ? `A campanha atual (${mapCount} mapas) será substituída` : 'O mapa atual será substituído'}, e não dá para desfazer.
          {' '}Se quiser {mapCount > 1 ? 'guardá-la' : 'guardá-lo'}, cancele e use Salvar antes.
        </p>
        <p>Uma estalagem com adega, personagens, inimigos, névoa e iniciativa prontos para testar.</p>
        <div className="actions">
          <button type="button" onClick={onCancel}>Cancelar</button>
          <button type="submit" className="primary">Abrir exemplo</button>
        </div>
      </form>
    </dialog>
  );
}
