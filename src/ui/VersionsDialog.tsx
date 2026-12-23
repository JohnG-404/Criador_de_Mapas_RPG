import { useEffect, useRef, useState } from 'react';
import type { Campaign } from '../core/doc/serialize';
import type { Autosave } from '../editor/autosave';
import type { VersionInfo } from '../editor/autosaveStore';

const when = (at: number) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Lista as cópias guardadas pelo salvamento automático e abre a escolhida. */
export function VersionsDialog({ autosave, onOpen, onClose }: {
  autosave: Autosave;
  onOpen: (c: Campaign, label: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [versions, setVersions] = useState<VersionInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    const onCancel = (e: Event) => { e.preventDefault(); onClose(); };
    d.addEventListener('cancel', onCancel);
    return () => d.removeEventListener('cancel', onCancel);
  }, [onClose]);

  useEffect(() => {
    let live = true;
    autosave.settled().then(() => autosave.versions()).then(
      (list) => { if (live) setVersions(list); },
      () => { if (live) { setVersions([]); setError('Não foi possível ler as versões guardadas neste navegador.'); } },
    );
    return () => { live = false; };
  }, [autosave]);

  const open = async (v: VersionInfo) => {
    setBusy(true);
    setError(null);
    try {
      onOpen(await autosave.openVersion(v.id), when(v.savedAt));
    } catch (e) {
      setError((e as Error).message || 'Não foi possível abrir esta versão.');
      setBusy(false);
    }
  };

  return (
    <dialog ref={ref} className="dialog dialog-wide" aria-labelledby="versions-title">
      <form method="dialog" onSubmit={(e) => e.preventDefault()}>
        <h2 id="versions-title">Versões anteriores</h2>
        <p className="dialog-text">
          O app guarda uma cópia a cada 10 minutos de edição e sempre que o que está aberto é trocado por outro mapa ou campanha. Ficam as 20 mais recentes, só neste navegador.
          Ao abrir uma versão, a atual também vai para esta lista.
        </p>
        {versions === null ? (
          <p className="help">Carregando…</p>
        ) : versions.length === 0 ? (
          !error && <p className="help">Nenhuma versão guardada ainda. A primeira aparece depois que você começar a editar.</p>
        ) : (
          <ul className="cloud-list versions-list" data-testid="versions-list">
            {versions.map((v) => (
              <li key={v.id}>
                <span className="cloud-name">{v.name}</span>
                {v.maps > 1 && <span className="badge">{v.maps} mapas</span>}
                <span className="help">{when(v.savedAt)}</span>
                <button type="button" disabled={busy} onClick={() => void open(v)} aria-label={`Abrir ${v.name} de ${when(v.savedAt)}`}>Abrir</button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="danger-text" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Fechar</button>
        </div>
      </form>
    </dialog>
  );
}
