import { expect, test, type Page } from '@playwright/test';
import { enterRoom, liveAction } from './ui';

const ready = (page: Page) => expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });

/** Um retrato desenhado na hora, para não guardar imagem no repositório. */
async function portrait(page: Page) {
  const url = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 1200;
    const g = c.getContext('2d')!;
    const sky = g.createLinearGradient(0, 0, 0, 1200);
    sky.addColorStop(0, '#3a4a5c'); sky.addColorStop(1, '#171b22');
    g.fillStyle = sky; g.fillRect(0, 0, 900, 1200);
    g.fillStyle = '#c99a6b'; g.beginPath(); g.ellipse(450, 470, 190, 240, 0, 0, 7); g.fill();
    g.fillStyle = '#4a2f1e'; g.beginPath(); g.ellipse(450, 320, 230, 130, 0, 0, 7); g.fill();
    g.fillStyle = '#6b2a22'; g.beginPath(); g.ellipse(450, 1100, 380, 390, 0, 0, 7); g.fill();
    return c.toDataURL('image/png');
  });
  return { name: 'retrato.png', mimeType: 'image/png', buffer: Buffer.from(url.split(',')[1], 'base64') };
}

async function openCard(gm: Page) {
  await liveAction(gm, 'Cartão de revelação');
  return gm.getByRole('dialog', { name: 'Cartão de revelação' });
}

test('janela dos jogadores: o cartão cobre a tela, o jogador volta ao mapa e o mestre recolhe', async ({ context }) => {
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  const player = await context.newPage();
  await player.goto('/?jogador');
  await ready(player);

  const dialog = await openCard(gm);
  const show = dialog.getByRole('button', { name: 'Mostrar aos jogadores' });
  await expect(show).toBeDisabled();
  await dialog.getByLabel('Título (opcional)').fill('Carta selada');
  await dialog.getByLabel('Texto').fill('Encontrem-me na adega quando a lua subir.\nVenham sozinhos.');
  await expect(dialog.getByTestId('reveal-card')).toContainText('adega');
  await gm.screenshot({ path: 'test-results/cartao-mestre.png' });
  await show.click();

  const screen = player.getByRole('dialog', { name: 'Cartão do mestre' });
  await expect(screen.getByRole('heading', { name: 'Carta selada' })).toBeVisible();
  await expect(screen).toContainText('Venham sozinhos.');
  await player.waitForTimeout(600);
  await player.screenshot({ path: 'test-results/cartao-texto.png' });
  await expect(gm.getByTestId('card-banner')).toContainText('Carta selada');
  await gm.screenshot({ path: 'test-results/cartao-aviso-mestre.png' });

  // Janela aberta depois também mostra o cartão.
  const late = await context.newPage();
  await late.goto('/?jogador');
  await expect(late.getByRole('dialog', { name: 'Cartão do mestre' })).toContainText('Carta selada');
  await late.close();

  // O jogador olha o mapa e reabre.
  await player.keyboard.press('Escape');
  await expect(screen).toHaveCount(0);
  await player.getByRole('button', { name: 'Ver o cartão' }).click();
  await expect(screen).toBeVisible();
  await screen.getByRole('button', { name: 'Voltar ao mapa' }).click();
  await expect(screen).toHaveCount(0);

  // Um cartão novo abre sozinho, mesmo depois de o jogador ter fechado o anterior.
  await gm.getByTestId('card-banner').getByRole('button', { name: 'Trocar' }).click();
  await dialog.getByLabel('Título (opcional)').fill('O taverneiro');
  await dialog.getByLabel('Texto').fill('Ele não tira os olhos da porta dos fundos.');
  await gm.getByTestId('card-image').setInputFiles(await portrait(gm));
  await expect(dialog.getByRole('img', { name: 'O taverneiro' })).toBeVisible();
  await gm.screenshot({ path: 'test-results/cartao-mestre-imagem.png' });
  await dialog.getByRole('button', { name: 'Mostrar aos jogadores' }).click();
  await expect(screen.getByRole('img', { name: 'O taverneiro' })).toBeVisible();
  await expect(screen).toContainText('porta dos fundos');
  await player.waitForTimeout(600);
  await player.screenshot({ path: 'test-results/cartao-retrato.png' });

  await gm.getByTestId('card-banner').getByRole('button', { name: 'Recolher' }).click();
  await expect(screen).toHaveCount(0);
  await expect(player.getByRole('button', { name: 'Ver o cartão' })).toHaveCount(0);
  await expect(gm.getByTestId('card-banner')).toHaveCount(0);
});

test('sala online: o cartão chega a quem está e a quem entra depois, e some ao recolher', async ({ context }) => {
  // Sem acesso ao Supabase nos testes: o canal da sala usa um BroadcastChannel do navegador.
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = (await gm.getByTestId('room-link').inputValue()).replace(/^https?:\/\/[^/]+/, '');

  const player = await context.newPage();
  await player.setViewportSize({ width: 390, height: 780 });
  await player.goto(link);
  await ready(player);
  await enterRoom(gm, player, 'Ana');
  await gm.getByRole('button', { name: 'Fechar' }).click();

  const dialog = await openCard(gm);
  await dialog.getByLabel('Título (opcional)').fill('O taverneiro');
  await dialog.getByLabel('Texto').fill('Ele não tira os olhos da porta dos fundos.');
  await gm.getByTestId('card-image').setInputFiles(await portrait(gm));
  await dialog.getByRole('button', { name: 'Mostrar aos jogadores' }).click();

  const screen = player.getByRole('dialog', { name: 'Cartão do mestre' });
  await expect(screen.getByRole('img', { name: 'O taverneiro' })).toBeVisible();
  await player.waitForTimeout(600);
  await player.screenshot({ path: 'test-results/cartao-celular.png' });

  const bia = await context.newPage();
  await bia.goto(link);
  await ready(bia);
  await enterRoom(gm, bia, 'Bia');
  await expect(bia.getByRole('dialog', { name: 'Cartão do mestre' })).toContainText('porta dos fundos');

  await gm.getByTestId('card-banner').getByRole('button', { name: 'Recolher' }).click();
  await expect(screen).toHaveCount(0);
  await expect(bia.getByRole('dialog', { name: 'Cartão do mestre' })).toHaveCount(0);
});
