import '@fontsource/alegreya/latin-400.css';
import type { RevealCard } from '../../online/cards';
import './cards.css';

/** O cartão como os jogadores o veem: a imagem, a folha de pergaminho ou as duas. */
export function CardView({ card, titleId }: { card: RevealCard; titleId?: string }) {
  const kind = card.image ? (card.text ? 'both' : 'image') : 'text';
  return (
    <div className="reveal-card" data-kind={kind} data-testid="reveal-card">
      {card.image && (
        <figure className="reveal-picture">
          <img src={card.image} alt={card.title || 'Imagem mostrada pelo mestre'} />
          {kind === 'image' && card.title && <figcaption id={titleId}>{card.title}</figcaption>}
        </figure>
      )}
      {kind !== 'image' && (
        <div className="reveal-sheet">
          {card.title && <h2 id={titleId}>{card.title}</h2>}
          {card.text && <p>{card.text}</p>}
        </div>
      )}
    </div>
  );
}
