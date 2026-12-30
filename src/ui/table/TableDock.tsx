import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Editor } from '../../editor/Editor';
import type { Token } from '../../core/doc/objects';
import type { DiceTable } from '../../table/DiceTable';
import type { PlayerSeat } from '../../online/seats';
import { CharacterPanel } from './CharacterPanel';
import { DicePanel } from './DicePanel';
import { InitiativePanel } from './InitiativePanel';
import { PlayerSheet } from './PlayerSheet';

const noSubscribe = () => () => {};
const zero = () => 0;

export type DockTab = 'personagem' | 'ficha' | 'dados' | 'iniciativa';

/** Painel lateral da mesa: dados e iniciativa (mestre e jogadores). */
export function TableDock({ editor, docVersion, dice, gm, tab: asked, onTab, onClose, onFocus, seat, onChosen }: {
  editor: Editor;
  docVersion: number;
  dice: DiceTable;
  gm: boolean;
  tab: DockTab;
  onTab: (t: DockTab) => void;
  onClose: () => void;
  onFocus?: (t: Token) => void;
  /** Sala online, tela do jogador: mostra as abas Personagem e, com um personagem escolhido, Ficha. */
  seat?: PlayerSeat | null;
  onChosen?: (t: Token) => void;
}) {
  useSyncExternalStore(seat?.subscribe ?? noSubscribe, seat?.getVersion ?? zero);
  const mine = seat?.token;
  const sheet = mine?.sheet;
  // Largou o personagem, ou ele não está neste mapa: a aba Ficha some.
  const tab = asked === 'ficha' && !sheet ? 'personagem' : asked;
  return (
    <aside className="table-dock" aria-label="Mesa" data-testid="table-dock">
      <div className={`dock-tabs${sheet ? ' four' : ''}`}>
        <div className="tab-list" role="tablist">
          {seat && <button role="tab" aria-selected={tab === 'personagem'} className={tab === 'personagem' ? 'active' : ''} onClick={() => onTab('personagem')}>Personagem</button>}
          {sheet && <button role="tab" aria-selected={tab === 'ficha'} className={tab === 'ficha' ? 'active' : ''} onClick={() => onTab('ficha')}>Ficha</button>}
          <button role="tab" aria-selected={tab === 'dados'} className={tab === 'dados' ? 'active' : ''} onClick={() => onTab('dados')}>Dados</button>
          <button role="tab" aria-selected={tab === 'iniciativa'} className={tab === 'iniciativa' ? 'active' : ''} onClick={() => onTab('iniciativa')}>Iniciativa</button>
        </div>
        <button className="dock-close" onClick={onClose} aria-label="Fechar painel da mesa" title="Fechar">×</button>
      </div>
      <div className="dock-body" role="tabpanel">
        {tab === 'personagem'
          ? seat && <CharacterPanel seat={seat} dice={dice} onFocus={onFocus} onChosen={onChosen} onSheet={() => onTab('ficha')} />
          : tab === 'ficha'
          ? mine && sheet && <PlayerSheet key={mine.id} token={{ ...mine, sheet }} doc={editor.doc} dice={dice} seat={seat!} />
          : tab === 'dados'
          ? <DicePanel dice={dice} />
          : <InitiativePanel editor={editor} docVersion={docVersion} dice={dice} gm={gm} onFocus={onFocus} />}
      </div>
    </aside>
  );
}

/** Clarão de crítico/falha quando a rolagem não passa pelo dado 3D. */
export function DiceFlash({ dice }: { dice: DiceTable }) {
  const [kind, setKind] = useState<'critico' | 'falha' | null>(null);
  const n = useRef(0);
  useEffect(() => {
    dice.onFlash = (k) => { n.current++; setKind(null); requestAnimationFrame(() => setKind(k)); };
    return () => { dice.onFlash = null; };
  }, [dice]);
  if (!kind || dice.mode === 'desligado') return null;
  return <div key={n.current} className={`flash ${kind}`} aria-hidden="true" onAnimationEnd={() => setKind(null)} />;
}
