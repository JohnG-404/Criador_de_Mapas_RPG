import { expect, test, type Page } from '@playwright/test';
import { liveAction, sideTab } from './ui';

type Pt = { x: number; y: number };
type Atlas = {
  editor: {
    doc: {
      weather: { get(): { rain: number; mist: number } };
      objects: { all(): { asset: string }[] };
      tokens: { put(id: string, t: unknown): void; emit(): void };
    };
  };
  view: { camera: { worldToScreen(p: Pt): Pt } };
};
const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const atlasOf = (page: Page) => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.weather.get());

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}
async function mapClip(page: Page) {
  const box = (await canvas(page).boundingBox())!;
  return { x: Math.round(box.x + box.width / 2 - 60), y: Math.round(box.y + box.height / 2 - 60), width: 120, height: 120 };
}
/** O meio do mapa muda sozinho entre duas fotos? */
async function moves(page: Page) {
  const clip = await mapClip(page);
  const a = await page.screenshot({ clip });
  await page.waitForTimeout(400);
  return !a.equals(await page.screenshot({ clip }));
}

test('chuva: anima no mestre e nos jogadores, e para ao ocultar a camada', async ({ page }) => {
  await open(page);
  await page.keyboard.press('f');
  await page.getByRole('radiogroup', { name: 'Chuva' }).getByRole('radio', { name: 'Forte' }).click();
  await expect(canvas(page)).toHaveAttribute('data-effects', 'animados');
  await expect.poll(() => moves(page)).toBe(true);

  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(canvas(player)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect.poll(async () => (await atlasOf(player)).rain).toBe(2);
  await expect(canvas(player)).toHaveAttribute('data-effects', 'animados');
  await player.close();

  await page.bringToFront();
  await sideTab(page, 'Camadas');
  await page.getByRole('button', { name: /Efeitos animados/ }).first().click();
  await expect(canvas(page)).toHaveAttribute('data-effects', 'parados');
  await expect.poll(() => moves(page)).toBe(false);
});

test('com movimento reduzido os efeitos aparecem parados', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.keyboard.press('f');
  const clip = await mapClip(page);
  const before = await page.screenshot({ clip });
  await page.getByRole('radiogroup', { name: 'Névoa no ar' }).getByRole('radio', { name: 'Densa' }).click();
  await expect.poll(async () => before.equals(await page.screenshot({ clip }))).toBe(false);
  await expect(canvas(page)).toHaveAttribute('data-effects', 'parados');
  expect(await moves(page)).toBe(false);
});

test('brilho: clicar no chão põe o círculo, a cor muda e desfazer apaga', async ({ page }) => {
  await open(page);
  await page.keyboard.press('f');
  const clip = await mapClip(page);
  await page.mouse.click(clip.x + 60, clip.y + 60);
  await expect(page.getByLabel('Brilho de magia')).toBeChecked();
  await page.getByRole('radiogroup', { name: 'Cor do brilho' }).getByRole('radio', { name: 'Verde' }).click();
  await expect(canvas(page)).toHaveAttribute('data-effects', 'animados');
  const assets = () => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.objects.all().map((o) => o.asset));
  expect(await assets()).toEqual(['circulo-magico']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  expect(await assets()).toEqual([]);
});
