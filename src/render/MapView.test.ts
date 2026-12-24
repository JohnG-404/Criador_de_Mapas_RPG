import { expect, it } from 'vitest';
import { Editor } from '../editor/Editor';
import { MapView } from './MapView';

it('mudar o cursor antes de o PixiJS iniciar não derruba a tela do jogador', () => {
  // Ao recarregar a página, o mapa da sala pode chegar antes de o canvas existir.
  const view = new MapView(new Editor(), {}, 'player');
  expect(() => view.refreshCursor()).not.toThrow();
});
