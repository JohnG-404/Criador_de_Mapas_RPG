import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { CardInbox } from '../../online/cards';
import { CardView } from './CardView';

/**
 * Tela dos jogadores: o cartão cobre tudo enquanto o mestre mostra. Cada jogador pode
 * voltar ao mapa e reabrir; um cartão novo abre sozinho.
 */
export function RevealScreen({ inbox }: { inbox: CardInbox }) {
  useSyncExternalStore(inbox.subscribe, inbox.getVersion);
  const [dismissed, setDismissed] = useState(0);
  const { card, v } = inbox;
  if (!card) return null;
  if (dismissed === v) return <button className="reveal-reopen" onClick={() => setDismissed(0)}>Ver o cartão</button>;
  return <Overlay key={v} onClose={() => setDismissed(v)}><CardView card={card} titleId="reveal-title" /></Overlay>;
}

function Overlay({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    // O foco fica no cartão, sem contorno no botão (numa TV ninguém vai clicar).
    d.focus();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} className="reveal-screen" tabIndex={-1} aria-label="Cartão do mestre" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      {children}
      <button className="reveal-close" onClick={onClose}>Voltar ao mapa</button>
    </dialog>
  );
}
