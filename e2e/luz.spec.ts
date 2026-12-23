import { expect, test, type Page } from '@playwright/test';
import { liveAction } from './ui';

type Pt = { x: number; y: number };
type Atlas = {
  editor: { doc: { ambient: { get(): string }; fog: { get(c: number, r: number): number }; objects: { all(): { asset: string; light?: { radius: number; off?: boolean } }[] } } };
  view: { camera: { worldToScreen(p: Pt): Pt } };
};
const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const mid = (c: number) => (c + 0.5) * 32;

async function toPage(page: Page, w: Pt): Promise<Pt> {
  const box = (await canvas(page).boundingBox())!;
  const s = await page.evaluate((w) => (window as unknown as { atlas: Atlas }).atlas.view.camera.worldToScreen(w), w);
  return { x: box.x + s.x, y: box.y + s.y };
}
async function click(page: Page, c: number, r: number) {
  const p = await toPage(page, { x: mid(c), y: mid(r) });
  await page.mouse.click(p.x, p.y);
}
/** Claridade média (0 a 255) de um quadradinho do mapa, lida da tela. */
async function brightness(page: Page, c: number, r: number) {
  const p = await toPage(page, { x: mid(c), y: mid(r) });
  const png = (await page.screenshot({ clip: { x: p.x - 3, y: p.y - 3, width: 6, height: 6 } })).toString('base64');
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const k = document.createElement('canvas');
    k.width = img.width; k.height = img.height;
    const g = k.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, k.width, k.height).data;
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2];
    return s / (d.length / 4) / 3;
  }, png);
}

test('mapa escuro: a tocha ilumina, a parede segura a luz e os jogadores veem o mesmo', async ({ page }) => {
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  // parede em pé na coluna 30
  await page.keyboard.press('w');
  const a = await toPage(page, { x: 30 * 32, y: 10 * 32 }), b = await toPage(page, { x: 30 * 32, y: 28 * 32 });
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('i');
  await page.getByRole('radio', { name: 'Escuro' }).click();
  await click(page, 27, 18);
  await expect(page.getByLabel('Emite luz')).toBeChecked();
  await page.getByLabel('Alcance (células)').fill('8');
  await page.mouse.move(5, 5);

  await expect.poll(async () => (await brightness(page, 25, 20)) / (await brightness(page, 32, 20))).toBeGreaterThan(1.8);

  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(canvas(player)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect.poll(() => player.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.ambient.get())).toBe('escuro');
  await expect.poll(() => brightness(player, 25, 20)).toBeGreaterThan(40);
  expect(await brightness(player, 32, 20)).toBeLessThan(12);

  // Clicar na tocha apaga; desfazer acende de novo.
  await page.bringToFront();
  await click(page, 27, 18);
  await expect(page.getByLabel('Emite luz')).not.toBeChecked();
  await page.keyboard.press('Control+z');
  await expect(page.getByLabel('Emite luz')).toBeChecked();
});
