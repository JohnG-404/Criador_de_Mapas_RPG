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

const canvas3d = (page: Page) => page.locator('canvas[data-testid="map-3d"]');
type Atlas3d = { atlas: { editor: { setWeather(w: object): void }; view3d: { effects: { group: { children: { visible: boolean }[] } } } } };
/** Quantos efeitos estão ligados na cena 3D. */
const shown3d = (page: Page) => page.evaluate(() => (window as unknown as Atlas3d).atlas.view3d.effects.group.children.filter((c) => c.visible).length);
/** Pixels que mudam entre duas imagens da vista 3D. */
const moves3d = async (page: Page) => {
  const shot = () => canvas3d(page).evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const a = await shot();
  await page.waitForTimeout(1500);
  return a !== (await shot());
};
async function open3d(page: Page) {
  await page.getByRole('button', { name: 'Ver em 3D' }).click();
  await expect(canvas3d(page)).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
}

test('vista 3D: chuva, névoa e brilho aparecem, seguem o clima e somem com a camada', async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await open(page);
  await page.keyboard.press('f');
  const clip = await mapClip(page);
  await page.mouse.click(clip.x + 60, clip.y + 60);
  await open3d(page);
  await expect(canvas3d(page)).toHaveAttribute('data-effects', 'animados');
  expect(await shown3d(page)).toBe(1);

  // Mudar o clima com o 3D aberto não refaz a cena.
  const builds = await canvas3d(page).getAttribute('data-builds');
  await page.evaluate(() => (window as unknown as Atlas3d).atlas.editor.setWeather({ rain: 2, mist: 1 }));
  // Gotas, respingos, névoa e o círculo mágico.
  await expect.poll(() => shown3d(page)).toBe(4);
  expect(await canvas3d(page).getAttribute('data-builds')).toBe(builds);
  await expect.poll(() => moves3d(page), { timeout: 20_000 }).toBe(true);

  await sideTab(page, 'Camadas');
  await page.getByRole('button', { name: /Efeitos animados/ }).first().click();
  await expect(canvas3d(page)).toHaveAttribute('data-effects', 'parados');
  expect(await shown3d(page)).toBe(0);
  expect(errors).toEqual([]);
});

test('vista 3D com movimento reduzido mostra os efeitos parados', async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.evaluate(() => (window as unknown as Atlas3d).atlas.editor.setWeather({ rain: 1 }));
  await open3d(page);
  await expect.poll(() => shown3d(page)).toBe(2);
  await expect(canvas3d(page)).toHaveAttribute('data-effects', 'parados');
  await expect.poll(() => moves3d(page), { timeout: 15_000 }).toBe(false);
});

test('a janela dos jogadores não tem vista 3D, que mostra o mapa sem a névoa de guerra', async ({ page }) => {
  await open(page);
  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(canvas(player)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(player.getByRole('button', { name: /3D/ })).toHaveCount(0);
  await expect(canvas3d(player)).toHaveCount(0);
});
