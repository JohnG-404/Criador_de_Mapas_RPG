import { useEffect } from 'react';

/**
 * Mantém a tela acesa (Screen Wake Lock) até a função devolvida ser chamada.
 * O navegador solta a trava quando a aba some, e pode recusar o pedido
 * (bateria fraca): tenta de novo ao voltar a aparecer ou no próximo toque.
 * Sem suporte, não faz nada.
 */
export function keepScreenAwake(nav: Navigator = navigator, doc: Document = document): () => void {
  if (!nav.wakeLock) return () => {};
  let lock: WakeLockSentinel | null = null;
  let pending = false;
  let stopped = false;
  const request = () => {
    if (stopped || pending || (lock && !lock.released) || doc.visibilityState !== 'visible') return;
    pending = true;
    nav.wakeLock.request('screen').then(
      (l) => {
        pending = false;
        if (stopped) void l.release();
        else lock = l;
      },
      () => { pending = false; },
    );
  };
  doc.addEventListener('visibilitychange', request);
  doc.addEventListener('pointerdown', request);
  request();
  return () => {
    stopped = true;
    doc.removeEventListener('visibilitychange', request);
    doc.removeEventListener('pointerdown', request);
    void lock?.release();
  };
}

export function useWakeLock(active: boolean): void {
  useEffect(() => (active ? keepScreenAwake() : undefined), [active]);
}
