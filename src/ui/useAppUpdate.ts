import { useCallback, useEffect, useRef, useState } from 'react';
import { checkDesktopUpdate, isDesktop, type DesktopUpdate } from '../desktop';

const FIRST_CHECK_MS = 3000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

export type UpdateState =
  | { phase: 'idle' }
  | { phase: 'available'; version: string }
  | { phase: 'downloading'; version: string; done: number | null }
  | { phase: 'installing'; version: string }
  | { phase: 'failed'; version: string; reason: string };

/**
 * Atualização do app de desktop: procura sozinha ao abrir e de tempos em tempos,
 * e só baixa e instala quando a pessoa pede. `flush` grava o mapa e rejeita se não der.
 */
export function useAppUpdate(flush: () => Promise<void>, notify: (text: string, error?: boolean) => void) {
  const [state, setState] = useState<UpdateState>({ phase: 'idle' });
  const found = useRef<DesktopUpdate | null>(null);
  const downloaded = useRef(false);
  const busy = useRef(false);
  /** Versão que a pessoa deixou para depois: não volta a avisar até o app abrir de novo. */
  const postponed = useRef<string | null>(null);

  const look = useCallback(async (asked: boolean) => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (asked) notify('Procurando atualizações…');
      // Uma versão já baixada continua valendo.
      if (!downloaded.current) found.current = await checkDesktopUpdate();
      const u = found.current;
      if (!u) {
        setState({ phase: 'idle' });
        if (asked) notify('Você já tem a versão mais recente.');
      } else if (asked || postponed.current !== u.version) {
        setState({ phase: 'available', version: u.version });
      }
    } catch {
      // Sem internet, por exemplo: só avisa se a pessoa pediu.
      if (asked) notify('Não foi possível procurar atualizações. Confira a internet e tente de novo.', true);
    } finally {
      busy.current = false;
    }
  }, [notify]);

  useEffect(() => {
    if (!isDesktop()) return;
    const first = window.setTimeout(() => void look(false), FIRST_CHECK_MS);
    const every = window.setInterval(() => void look(false), CHECK_EVERY_MS);
    return () => { window.clearTimeout(first); window.clearInterval(every); };
  }, [look]);

  const install = useCallback(async () => {
    const u = found.current;
    if (!u || busy.current) return;
    busy.current = true;
    const { version } = u;
    let reason = 'Não foi possível baixar a atualização. Confira a internet e tente de novo.';
    try {
      if (!downloaded.current) {
        setState({ phase: 'downloading', version, done: null });
        await u.download((done) => setState({ phase: 'downloading', version, done }));
        downloaded.current = true;
      }
      setState({ phase: 'installing', version });
      reason = 'Não consegui salvar o mapa, então não instalei a atualização. Salve o arquivo e tente de novo.';
      await flush();
      reason = 'Não foi possível instalar a atualização. O app continua na versão atual.';
      await u.install(flush);
    } catch {
      setState({ phase: 'failed', version, reason });
    } finally {
      busy.current = false;
    }
  }, [flush]);

  const later = useCallback(() => {
    postponed.current = found.current?.version ?? null;
    setState({ phase: 'idle' });
  }, []);

  return { state, look, install, later };
}
