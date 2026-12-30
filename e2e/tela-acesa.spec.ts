import { expect, test, type Page } from '@playwright/test';
import { enterRoom, liveAction } from './ui';

const ready = (p: Page) => expect(p.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
const locks = (p: Page) => p.evaluate(() => (window as unknown as { __locks: { released: boolean }[] }).__locks.map((l) => l.released));

test('sala online: a tela do jogador fica acesa enquanto está na sala', async ({ context }) => {
  test.setTimeout(90_000);
  await context.addInitScript(() => {
    const w = window as unknown as { __atlasFakeRealtime: boolean; __locks: { released: boolean }[] };
    w.__atlasFakeRealtime = true;
    w.__locks = [];
    // O Chromium sem tela não concede a trava de verdade: registra os pedidos.
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          const lock = { released: false, release: async () => { lock.released = true; } };
          w.__locks.push(lock);
          return lock;
        },
      },
    });
  });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();

  const player = await context.newPage();
  await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await ready(player);
  // Ainda na porta de entrada: nada pedido.
  await expect(player.getByTestId('join-card')).toBeVisible();
  expect(await locks(player)).toEqual([]);
  await enterRoom(gm, player, 'Ana');
  await expect.poll(() => locks(player)).toEqual([false]);
  expect(await locks(gm)).toEqual([]);

  // Tirado da sala: a tela pode apagar de novo.
  await gm.getByRole('button', { name: 'Remover Ana da sala' }).click();
  await expect.poll(() => locks(player)).toEqual([true]);
});
