import { expect, test, type Page } from '@playwright/test';

type Pt = { x: number; y: number };
type Atlas = {
  editor: {
    getState(): { terrain: number; objectAsset: string };
    doc: { terrain: { get(c: number, r: number): number }; objects: { size: number } };
    setTerrain(t: number): void; setBrushSize(n: number): void; setObjectAsset(k: string): void;
  };
  view: { camera: { worldToScreen(p: Pt): Pt } };
};
const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const state = (page: Page) => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.getState());
const cell = async (page: Page, col: number, row: number) => {
  const box = (await canvas(page).boundingBox())!;
  const p = await page.evaluate(([x, y]) => (window as unknown as { atlas: Atlas }).atlas.view.camera.worldToScreen({ x: (x + 0.5) * 32, y: (y + 0.5) * 32 }), [col, row]);
  return { x: box.x + p.x, y: box.y + p.y };
};
const click = async (page: Page, col: number, row: number) => { const p = await cell(page, col, row); await page.mouse.click(p.x, p.y); };
const altClick = async (page: Page, col: number, row: number) => {
  await page.keyboard.down('Alt');
  await click(page, col, row);
  await page.keyboard.up('Alt');
};
const cursor = (page: Page) => canvas(page).evaluate((c) => (c as HTMLElement).style.cursor);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
});

test('conta-gotas: Alt + clique com o Pincel pega o terreno e com Objeto pega o objeto', async ({ page }) => {
  await page.keyboard.press('b');
  await page.evaluate(() => { const e = (window as unknown as { atlas: Atlas }).atlas.editor; e.setBrushSize(1); e.setTerrain(4); });
  await click(page, 30, 20);
  await page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.setTerrain(2));

  // Com Alt, o cursor vira o conta-gotas.
  const p = await cell(page, 30, 20);
  await page.mouse.move(p.x, p.y);
  await page.keyboard.down('Alt');
  await expect.poll(() => cursor(page)).toContain('url(');
  await page.keyboard.up('Alt');
  await expect.poll(() => cursor(page)).toBe('crosshair');

  await altClick(page, 30, 20);
  expect((await state(page)).terrain).toBe(4);
  await expect(page.getByRole('radiogroup', { name: 'Terreno', exact: true }).locator('[aria-checked="true"]')).toHaveCount(1);

  await page.keyboard.press('o');
  await page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.setObjectAsset('mesa'));
  await click(page, 33, 20);
  await page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.setObjectAsset('pedra'));
  const count = () => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.objects.size);
  const before = await count();
  await altClick(page, 33, 20);
  expect((await state(page)).objectAsset).toBe('mesa');
  expect(await count()).toBe(before);
});

test('conta-gotas pelo teclado: Alt + Enter pega o terreno da célula do cursor', async ({ page }) => {
  await page.keyboard.press('b');
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  const painted = await state(page);
  await page.keyboard.press('Enter');
  const other = painted.terrain === 4 ? 2 : 4;
  await page.evaluate((t) => (window as unknown as { atlas: Atlas }).atlas.editor.setTerrain(t), other);
  await canvas(page).focus();
  await page.keyboard.press('Alt+Enter');
  expect((await state(page)).terrain).toBe(painted.terrain);
});
