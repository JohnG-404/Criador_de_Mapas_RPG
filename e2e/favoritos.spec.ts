import { expect, test } from '@playwright/test';

type Atlas = { atlas: { editor: { getState(): { terrain: number; objectAsset: string } } } };

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
});

test('terrenos: a estrela guarda o favorito sem trocar o terreno, e continua depois de recarregar', async ({ page }) => {
  const terrain = () => page.evaluate(() => (window as unknown as Atlas).atlas.editor.getState().terrain);
  const before = await terrain();
  await page.getByRole('button', { name: 'Favoritar Água', exact: true }).click();
  expect(await terrain()).toBe(before);
  await page.reload();
  const shown = page.getByRole('radiogroup', { name: 'Terreno' }).getByRole('radio');
  const tabs = page.getByRole('group', { name: 'Mostrar terrenos' });
  await tabs.getByRole('button', { name: 'Favoritos' }).click();
  await expect(shown).toHaveCount(1);
  await expect(shown).toHaveAccessibleName('Água');
  await page.getByRole('button', { name: 'Favoritar Água', exact: true }).click();
  await expect(shown).toHaveCount(0);
  await expect(page.getByText('Nenhum favorito aqui.')).toBeVisible();
});

test('recentes: vale o que foi clicado e o que veio da tecla numérica', async ({ page }) => {
  await page.getByRole('radio', { name: 'Água', exact: true }).click();
  await page.locator('canvas[data-testid="map-canvas"]').focus();
  await page.keyboard.press('2');
  const tabs = page.getByRole('group', { name: 'Mostrar terrenos' });
  await tabs.getByRole('button', { name: 'Recentes' }).click();
  const shown = page.getByRole('radiogroup', { name: 'Terreno' }).getByRole('radio');
  await expect(shown).toHaveCount(2);
  await expect(shown.nth(1)).toHaveAccessibleName('Água');
  await expect(shown.first()).toHaveAttribute('aria-checked', 'true');
});

test('objetos e modelos de token têm as mesmas abas; favoritos de token juntam os sistemas', async ({ page }) => {
  await page.keyboard.press('o');
  await page.getByRole('radio', { name: 'Baú', exact: true }).click();
  await page.getByRole('group', { name: 'Mostrar objetos' }).getByRole('button', { name: 'Recentes' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Objeto', exact: true }).getByRole('radio')).toHaveCount(1);

  await page.keyboard.press('t');
  await page.getByRole('button', { name: 'Favoritar Goblin', exact: true }).click();
  await page.getByRole('radio', { name: 'Horror' }).click();
  await page.getByRole('group', { name: 'Mostrar modelos' }).getByRole('button', { name: 'Favoritos' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Inimigos' }).getByRole('radio')).toHaveAccessibleName('Goblin');
});
