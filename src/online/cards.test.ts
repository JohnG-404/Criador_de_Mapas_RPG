import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CardReceiver, CardSender, cleanCard, RevealStage, TEXT_MAX, TITLE_MAX } from './cards';
import type { RoomMessage } from './protocol';

const IMAGE = `data:image/webp;base64,${'A'.repeat(250_000)}`;

/** Mestre e um jogador ligados direto; `drop` simula mensagem perdida no caminho. */
function room() {
  const stage = new RevealStage();
  const sent: RoomMessage[] = [];
  const link = { drop: (_m: RoomMessage) => false };
  let player: CardReceiver;
  const sender = new CardSender(stage, (m) => { sent.push(m); if (!link.drop(m)) player.receive(structuredClone(m)); });
  player = new CardReceiver((m) => { if (m.type === 'card-need') sender.need(); });
  return { stage, sender, player, sent, link };
}

beforeEach(() => { vi.useFakeTimers({ now: 1_000_000 }); });
afterEach(() => { vi.useRealTimers(); });

describe('cartão', () => {
  it('só aceita texto, título e imagem embutida, dentro dos limites', () => {
    expect(cleanCard({ title: ' Carta ', text: 'oi', image: 'data:image/png;base64,AAAA', extra: 1 }))
      .toEqual({ title: 'Carta', text: 'oi', image: 'data:image/png;base64,AAAA' });
    expect(cleanCard({ title: 'x'.repeat(500), text: 'y'.repeat(9000) }))
      .toEqual({ title: 'x'.repeat(TITLE_MAX), text: 'y'.repeat(TEXT_MAX) });
    expect(cleanCard({ title: '  ', text: '' })).toBeNull();
    expect(cleanCard({ image: 'https://exemplo.com/a.png' })).toBeNull();
    expect(cleanCard({ image: 'data:image/svg+xml;base64,AAAA' })).toBeNull();
    expect(cleanCard(null)).toBeNull();
  });

  it('mostrar e recolher mudam a versão e avisam quem assina', () => {
    const stage = new RevealStage();
    const seen: unknown[] = [];
    stage.subscribe(() => seen.push(stage.card?.title ?? null));
    stage.show({ title: 'Pista', text: '' });
    const v = stage.v;
    stage.hide();
    expect(stage.v).toBeGreaterThan(v);
    stage.hide();
    expect(seen).toEqual(['Pista', null]);
  });
});

describe('cartão na sala online', () => {
  it('o cartão com imagem chega em pedaços, com pausa entre eles, e some ao recolher', () => {
    const r = room();
    r.stage.show({ title: 'Retrato', text: 'O taverneiro', image: IMAGE });
    expect(r.player.card).toBeNull();
    vi.advanceTimersByTime(1000);
    expect(r.sent.filter((m) => m.type === 'card').length).toBe(3);
    expect(r.player.card).toEqual({ title: 'Retrato', text: 'O taverneiro', image: IMAGE });
    r.stage.hide();
    expect(r.player.card).toBeNull();
  });

  it('quem entra depois recebe o cartão que está na mesa', () => {
    const r = room();
    r.link.drop = () => true;
    r.stage.show({ title: 'Pista', text: 'Um bilhete' });
    vi.advanceTimersByTime(1000);
    r.link.drop = () => false;
    r.sender.hello();
    vi.advanceTimersByTime(1000);
    expect(r.player.card?.title).toBe('Pista');
  });

  it('quem já tem o cartão não o recebe de novo quando alguém entra', () => {
    const r = room();
    r.stage.show({ title: 'Pista', text: '' });
    vi.advanceTimersByTime(1000);
    r.sent.length = 0;
    r.sender.hello();
    vi.advanceTimersByTime(10_000);
    expect(r.sent.map((m) => m.type)).toEqual(['card-state']);
  });

  it('pedaço perdido é pedido de novo', () => {
    const r = room();
    let lost = false;
    r.link.drop = (m) => {
      if (m.type !== 'card' || m.i !== 1 || lost) return false;
      lost = true;
      return true;
    };
    r.stage.show({ title: 'Mapa rasgado', text: '', image: IMAGE });
    vi.advanceTimersByTime(1000);
    expect(r.player.card).toBeNull();
    vi.advanceTimersByTime(8000);
    expect(r.player.card?.title).toBe('Mapa rasgado');
  });

  it('quem perdeu o aviso de recolher se acerta ao falar com o mestre de novo', () => {
    const r = room();
    r.stage.show({ title: 'Pista', text: '' });
    vi.advanceTimersByTime(1000);
    r.link.drop = () => true;
    r.stage.hide();
    r.link.drop = () => false;
    r.sender.hello();
    expect(r.player.card).toBeNull();
  });

  it('sem cartão mostrado, não manda nada; e reset permite receber o mesmo cartão outra vez', () => {
    const r = room();
    r.sender.hello();
    expect(r.sent).toEqual([]);
    r.stage.show({ title: 'Pista', text: '' });
    vi.advanceTimersByTime(1000);
    r.player.reset();
    expect(r.player.card).toBeNull();
    r.sender.hello();
    vi.advanceTimersByTime(1000);
    expect(r.player.card?.title).toBe('Pista');
  });
});
