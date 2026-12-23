import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import jsQR from 'jsqr';
import { liveAction } from './ui';

type Win = { atlas: { editor: { setTokenTemplate(t: string): void; pointerDown(p: { x: number; y: number }): void; pointerUp(): void; doc: { tokens: { size: number } } } } };
const ready = (p: Page) => expect(p.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
const tokens = (p: Page) => p.evaluate(() => (window as unknown as Win).atlas.editor.doc.tokens.size);

async function openRoom(context: BrowserContext) {
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTokenTemplate('guerreiro');
    editor.pointerDown({ x: 656, y: 400 }); editor.pointerUp();
  });
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();
  return { gm, link, path: link.replace(/^https?:\/\/[^/]+/, '') };
}

test('sala fechada: o mestre recusa, aceita e remove; quem está fora não vê o mapa', async ({ context }, info) => {
  test.setTimeout(60_000);
  const { gm, path } = await openRoom(context);
  await gm.getByRole('button', { name: 'Fechar' }).click();
  const player = await context.newPage();
  await player.goto(path);
  const card = player.getByTestId('join-card');
  await card.getByLabel('Seu nome').fill('Ana');
  await player.screenshot({ path: info.outputPath('jogador-pede.png') });
  await player.getByRole('button', { name: 'Pedir para entrar' }).click();
  await expect(card).toContainText('Espere o mestre aceitar');
  expect(await tokens(player)).toBe(0);

  // O pedido aparece por cima do mapa do mestre, sem abrir a janela da sala.
  await expect(gm.getByTestId('door-request')).toContainText('Ana quer entrar na sala');
  await gm.screenshot({ path: info.outputPath('mestre-aviso.png') });
  await gm.getByRole('button', { name: 'Recusar Ana' }).click();
  await expect(card).toContainText('não aceitou');
  // Recarregar não volta para a lista do mestre sozinho.
  await player.reload();
  await expect(player.getByRole('button', { name: 'Pedir para entrar' })).toBeVisible();
  await expect(gm.getByTestId('door-request')).toHaveCount(0);
  await player.getByRole('button', { name: 'Pedir para entrar' }).click();
  await player.getByRole('button', { name: 'Pedir de novo' }).click();
  await gm.getByRole('button', { name: 'Aceitar Ana na sala' }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => tokens(player)).toBe(1);

  // Aceito, recarregar volta direto.
  await player.reload();
  await expect.poll(() => tokens(player), { timeout: 15_000 }).toBe(1);
  await expect(gm.getByTestId('door-request')).toHaveCount(0);

  await liveAction(gm, 'Sala online');
  await expect(gm.getByTestId('room-status')).toContainText('1 jogador conectado');
  await gm.getByRole('button', { name: 'Remover Ana da sala' }).click();
  await expect(card).toContainText('tirou você da sala');
  expect(await tokens(player)).toBe(0);
  await expect(gm.getByTestId('room-status')).toContainText('Nenhum jogador');
});

test('convite: o QR code leva ao link e o celular entra na sala', async ({ context }, info) => {
  const { gm, link, path } = await openRoom(context);
  const png = (await gm.getByTestId('room-qr').screenshot()).toString('base64');
  const { data, width, height } = await gm.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { data: [...g.getImageData(0, 0, c.width, c.height).data], width: c.width, height: c.height };
  }, png);
  expect(jsQR(new Uint8ClampedArray(data), width, height)?.data).toBe(link);

  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 780 });
  await phone.goto(path);
  await phone.getByTestId('join-card').getByLabel('Seu nome').fill('Bia');
  await phone.screenshot({ path: info.outputPath('celular-pede.png') });
  await phone.getByRole('button', { name: 'Pedir para entrar' }).click();
  await expect(gm.getByRole('dialog').getByTestId('door-request')).toContainText('Bia');
  await gm.screenshot({ path: info.outputPath('mestre-convite.png') });
  await gm.getByRole('dialog').getByRole('button', { name: 'Aceitar Bia na sala' }).click();
  await expect.poll(() => tokens(phone)).toBe(1);
  await gm.screenshot({ path: info.outputPath('mestre-jogadores.png') });
  await gm.setViewportSize({ width: 390, height: 780 });
  await gm.screenshot({ path: info.outputPath('mestre-celular.png') });
});

test('sala aberta pelo app de desktop 0.6.0 (link curto) continua funcionando', async ({ context }) => {
  const { gm } = await openRoom(context);
  const player = await context.newPage();
  // O mestre antigo responde ao "hello" sem criptografia.
  await gm.evaluate(() => {
    const bc = new BroadcastChannel('atlas-fake-room-abcdefgh2345');
    bc.onmessage = (e) => {
      if (e.data?.m?.type === 'join') bc.postMessage({ kind: 'm', m: { type: 'seats', mode: 'livre', list: [{ id: e.data.m.id, name: 'Ana', token: null, online: true }] } });
    };
    (window as unknown as { bc: BroadcastChannel }).bc = bc;
  });
  await player.goto('/?sala=abcdefgh2345');
  await expect(player.getByRole('tab', { name: 'Personagem' })).toBeVisible();
  await expect(player.getByTestId('join-card')).toHaveCount(0);
  await expect.poll(() => player.evaluate(() => (window as unknown as { atlas: { view: { mover: { me: unknown } } } }).atlas.view.mover.me)).not.toBeNull();
});
