import type { UpdateState } from './useAppUpdate';

/** Aviso de versão nova do app de desktop, com o andamento da instalação. */
export function UpdateBanner({ state, roomOpen, onInstall, onLater }: {
  state: UpdateState;
  roomOpen: boolean;
  onInstall: () => void;
  onLater: () => void;
}) {
  if (state.phase === 'idle') return null;
  const percent = state.phase === 'downloading' && state.done !== null ? Math.round(state.done * 100) : null;
  return (
    <section className="update-banner" aria-label="Atualização do app" data-testid="update-banner">
      <span role="status">
        {state.phase === 'available' && (
          <>
            <strong>Atlas Board {state.version} disponível.</strong>{' '}
            {roomOpen
              ? 'O app fecha e abre de novo, e a sala online atual é encerrada.'
              : 'O app salva o mapa, fecha e abre de novo atualizado.'}
          </>
        )}
        {state.phase === 'downloading' && `Baixando a versão ${state.version}…`}
        {state.phase === 'installing' && `Instalando a versão ${state.version}. O app vai abrir de novo sozinho.`}
        {state.phase === 'failed' && state.reason}
      </span>
      {state.phase === 'downloading' && (
        <progress aria-label="Andamento do download" max={100} value={percent ?? undefined}>{percent ?? 0}%</progress>
      )}
      {(state.phase === 'available' || state.phase === 'failed') && (
        <>
          <button className="primary" onClick={onInstall}>{state.phase === 'failed' ? 'Tentar de novo' : 'Atualizar agora'}</button>
          <button onClick={onLater}>Depois</button>
        </>
      )}
    </section>
  );
}
