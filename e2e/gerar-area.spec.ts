import { expect, test, type Page } from '@playwright/test';

type Atlas = { atlas: { editor: { selectCells(a: object, b: object): void; doc: { walls: { all(): unknown[] } } } } };

const walls = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.doc.walls.all().length);

test('gera uma masmorra só na área selecionada e desfaz num passo', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.evaluate(() => (window as unknown as Atlas).atlas.editor.selectCells({ col: 12, row: 10 }, { col: 35, row: 29 }));
  await page.getByTestId('area-panel').getByRole('button', { name: 'Gerar nesta área…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gerar na área' });
  await expect(dialog.getByRole('radio')).toHaveCount(2);
  await dialog.getByLabel('Semente').last().fill('cripta');
  await dialog.getByRole('button', { name: 'Gerar', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => walls(page)).toBeGreaterThan(3);
  await page.screenshot({ path: 'test-results/gerar-area.png' });
  await page.keyboard.press('Control+z');
  await expect.poll(() => walls(page)).toBe(0);
});
