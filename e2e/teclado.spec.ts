import { expect, test, type Page } from '@playwright/test';

const atlas = <T>(page: Page, fn: string) => page.evaluate((f) => new Function('atlas', `return ${f}`)((window as unknown as { atlas: unknown }).atlas), fn) as Promise<T>;

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
});

/** F6 até o foco chegar ao mapa. */
async function focusMap(page: Page) {
  const canvas = page.getByTestId('map-canvas');
  for (let i = 0; i < 8 && !(await canvas.evaluate((c) => c === document.activeElement)); i++) await page.keyboard.press('F6');
  await expect(canvas).toBeFocused();
}

test('desenha, seleciona e apaga só com o teclado', async ({ page }) => {
  const status = page.getByTestId('hover-cell');
  await page.keyboard.press('3'); // água
  await atlas(page, 'atlas.editor.setBrushSize(1)');
  await focusMap(page);
  await expect(status).toContainText('Célula');
  const cell = async () => (await status.textContent())!.match(/Célula (\d+), (\d+)/)!.slice(1).map(Number);
  const [col, row] = await cell();
  await page.keyboard.press('ArrowRight');
  expect(await cell()).toEqual([col + 1, row]);
  await expect(page.getByTestId('announcer')).toContainText(`Célula ${col + 1}, ${row}: Grama`);

  // Segurar Enter pinta por onde o cursor passa.
  await page.keyboard.down('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.up('Enter');
  await page.keyboard.press('ArrowRight');
  await expect(status).toContainText('Grama');
  await page.keyboard.press('ArrowLeft');
  await expect(status).toContainText('Água');

  // Token, seleção em área e apagar.
  await page.keyboard.press('t');
  await page.keyboard.press('Enter');
  expect(await atlas(page, 'atlas.editor.doc.tokens.size')).toBe(1);
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(page.getByTestId('announcer')).toHaveText('Seleção de 2 por 1 células');
  expect(await atlas(page, 'atlas.editor.getState().area.tokens.length')).toBe(1);
  await page.keyboard.press('Delete');
  expect(await atlas(page, 'atlas.editor.doc.tokens.size')).toBe(0);
});

test('Esc cancela a parede começada e a câmera acompanha o cursor', async ({ page }) => {
  await page.keyboard.press('w');
  await focusMap(page);
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowDown');
  expect(await atlas(page, 'atlas.editor.doc.walls.size')).toBe(0);
  await page.keyboard.press('b');
  for (let i = 0; i < 6; i++) await page.keyboard.press('+');
  const x = await atlas<number>(page, 'atlas.view.camera.x');
  for (let i = 0; i < 25; i++) await page.keyboard.press('ArrowRight');
  expect(await atlas<number>(page, 'atlas.view.camera.x')).toBeGreaterThan(x);
});

test('fora do mapa, com Mover mapa ou com Ctrl, as setas movem a câmera', async ({ page }) => {
  for (let i = 0; i < 6; i++) await page.keyboard.press('+');
  const x = () => atlas<number>(page, 'atlas.view.camera.x');
  const a = await x();
  await page.keyboard.press('ArrowRight');
  const b = await x();
  expect(b).toBeGreaterThan(a);
  await focusMap(page);
  const c = await x();
  await page.keyboard.press('Control+ArrowRight');
  expect(await x()).toBeGreaterThan(c);
  await page.keyboard.press('h');
  const d = await x();
  await page.keyboard.press('ArrowRight');
  expect(await x()).toBeGreaterThan(d);
});
