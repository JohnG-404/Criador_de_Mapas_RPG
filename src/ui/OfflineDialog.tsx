import { useEffect, useRef } from 'react';
import { downloadAll, installApp, megabytes, type OfflineState } from '../offline/offline';

/** O que já funciona sem internet neste navegador, e como guardar o resto. */
export function OfflineDialog({ state, onClose }: { state: OfflineState; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  const { phase, failed, online } = state;
  const percent = Math.round(state.done * 100);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby="offline-title">
      <form method="dialog" onSubmit={(e) => e.preventDefault()}>
        <h2 id="offline-title">Usar sem internet</h2>
        <p className="dialog-text" role="status" data-testid="offline-status">
          {phase === 'preparing' && 'Guardando o editor neste navegador. Deixe a página aberta por um instante.'}
          {phase === 'basic' && 'O editor já abre sem internet neste navegador, no mesmo endereço. Falta guardar os modelos 3D e os sons ambientes.'}
          {phase === 'downloading' && 'Baixando os modelos 3D e os sons. Dá para fechar esta janela e continuar usando o app.'}
          {phase === 'full' && 'Tudo pronto. O editor, a vista 3D e os sons funcionam sem internet neste navegador, no mesmo endereço.'}
        </p>
        {phase === 'downloading' && (
          <progress className="offline-progress" aria-label="Andamento do download" max={100} value={percent}>{percent}%</progress>
        )}
        {phase === 'basic' && failed && (
          <p className="danger-text" role="alert">Não foi possível baixar tudo. Confira a internet e o espaço livre e tente de novo: o que já baixou fica guardado.</p>
        )}
        <p className="help">
          Sala online, nuvem e conta continuam precisando de internet. Os mapas ficam só neste navegador: use Salvar para ter uma
          cópia em arquivo.
        </p>
        {state.canInstall && (
          <div className="callout">
            <p className="dialog-text">Instale para abrir o Atlas Board por um ícone, numa janela própria.</p>
            <button type="button" onClick={() => void installApp()}>Instalar</button>
          </div>
        )}
        <div className="actions">
          <button type="button" className={phase === 'basic' ? '' : 'primary'} onClick={onClose}>Fechar</button>
          {phase === 'basic' && (
            <button type="button" className="primary" disabled={!online} onClick={() => void downloadAll()}>
              Baixar 3D e sons ({megabytes(state.missingBytes)})
            </button>
          )}
        </div>
      </form>
    </dialog>
  );
}
