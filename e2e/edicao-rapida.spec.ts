import { expect, test, type Page } from '@playwright/test';

type Pt = { x: number; y: number };
type Atlas = { atlas: { editor: {
  doc: { terrain: { get(c: number, r: number): number }; walls: { size: number }; objects: { size: number; all(): { asset: string; x: number }[] } };
}; view: { camera: { worldToScreen(p: Pt): Pt } } } };

/** Ponto da página num canto de célula (0,5 = centro). */
async function toPage(page: Page, x: number, y: number): Promise<Pt> {
  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  const s = await page.evaluate((w) => (window as unknown as Atlas).atlas.view.camera.worldToScreen(w), { x: x * 32, y: y * 32 });
  return { x: box.x + s.x, y: box.y + s.y };
}

async function drag(page: Page, a: [number, number], b: [number, number]) {
  const pa = await toPage(page, ...a), pb = await toPage(page, ...b);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move(pb.x, pb.y, { steps: 8 });
  await page.mouse.up();
}

const terrain = (page: Page, c: number, r: number) => page.evaluate(([c, r]) => (window as unknown as Atlas).atlas.editor.doc.terrain.get(c, r), [c, r]);
const objects = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.doc.objects.size);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
});

test('espelha e gira uma área, e cola uma cópia espelhada', async ({ page }) => {
  // Um L de pedra.
  await page.keyboard.press('b');
  await page.keyboard.press('4');
  await page.getByRole('radio', { name: 'Retângulo', exact: true }).click();
  await drag(page, [20.5, 12.5], [20.5, 15.5]);
  await drag(page, [20.5, 15.5], [22.5, 15.5]);
  await page.keyboard.press('v');
  await drag(page, [19.9, 11.9], [23.1, 16.1]);
  await expect(page.getByTestId('area-panel')).toContainText('3 × 4 células');

  await page.getByRole('button', { name: 'Espelhar na horizontal' }).click();
  expect(await terrain(page, 22, 12)).toBe(4);
  expect(await terrain(page, 20, 12)).toBe(1);
  await page.keyboard.press('Shift+H');
  expect(await terrain(page, 20, 12)).toBe(4);
  await page.keyboard.press('r');
  await expect(page.getByTestId('area-panel')).toContainText('4 × 3 células');
  await page.keyboard.press('Shift+R');
  expect(await terrain(page, 20, 12)).toBe(4);
  await expect(page.getByTestId('area-panel')).toContainText('3 × 4 células');

  // Ctrl+D, espelha o fantasma e solta ao lado: o desenho fica simétrico.
  await page.keyboard.press('Control+d');
  const p = await toPage(page, 26.5, 14.5);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.press('Shift+H');
  await expect(page.getByTestId('paste-bar')).toBeVisible();
  await page.mouse.click(p.x, p.y);
  await expect(page.getByTestId('paste-bar')).toBeHidden();
  expect([await terrain(page, 27, 12), await terrain(page, 25, 12), await terrain(page, 25, 15)]).toEqual([4, 1, 4]);
});

test('espalha uma floresta e tira com Alt', async ({ page }) => {
  await page.keyboard.press('o');
  await page.getByRole('radio', { name: 'Espalhar' }).click();
  await expect(page.getByTestId('scatter-panel')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Árvore', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('radio', { name: 'Pedras', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Árvore', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await page.getByLabel('Quantidade de objetos').fill('5');
  await drag(page, [15.5, 15.5], [35.5, 15.5]);
  expect(await objects(page)).toBeGreaterThan(10);
  await page.keyboard.press('Control+z');
  expect(await objects(page)).toBe(0);
  await page.keyboard.press('Control+y');
  await page.keyboard.down('Alt');
  await drag(page, [14.5, 15.5], [36.5, 15.5]);
  await page.keyboard.up('Alt');
  expect(await objects(page)).toBe(0);
});
