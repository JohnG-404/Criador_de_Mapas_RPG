import type { RevealCard } from '../../online/cards';
import './cards.css';

/** Lembra o mestre de que os jogadores estão com um cartão na frente do mapa. */
export function CardBanner({ card, onEdit, onHide }: { card: RevealCard; onEdit: () => void; onHide: () => void }) {
  return (
    <div className="card-banner" role="group" aria-label="Cartão na tela dos jogadores" data-testid="card-banner">
      {card.image && <img src={card.image} alt="" />}
      <span>Os jogadores estão vendo <strong>{card.title || (card.image ? 'uma imagem' : 'um texto')}</strong></span>
      <button onClick={onEdit}>Trocar</button>
      <button className="primary" onClick={onHide}>Recolher</button>
    </div>
  );
}
