import { expect, test, type Page } from '@playwright/test';
import { fileAction } from './ui';

// Navegador de quem nunca abriu o app.
test.use({ storageState: { cookies: [], origins: [] } });

const start = (page: Page) => page.getByRole('dialog', { name: 'Como você quer começar?' });
const tip = (page: Page) => page.getByTestId('tool-tip');
const info = (page: Page) => page.getByTestId('map-info');
const tool = (page: Page, name: string) => page.getByRole('radio', { name, exact: true }).click();

test('primeira abertura: mapa em branco, com volta ao cancelar, e a tela não aparece de novo', async ({ page }) => {
  await page.goto('/');
  await expect(start(page)).toBeVisible();
  const blank = start(page).getByRole('button', { name: /Mapa em branco/ });
  await expect(blank).toBeFocused();
  await blank.click();
  const dialog = page.getByRole('dialog', { name: 'Novo mapa' });
  await expect(dialog).not.toContainText('será substituído');
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(blank).toBeFocused();

  await blank.click();
  await dialog.getByLabel('Nome').fill('Vale do Corvo');
  await dialog.getByRole('button', { name: 'Criar mapa' }).click();
  await expect(info(page)).toContainText('Vale do Corvo');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.reload();
  await expect(info(page)).toBeVisible();
  await expect(tip(page)).toHaveCount(0);
  await expect(start(page)).toHaveCount(0);
});

test('primeira abertura: gerar um mapa', async ({ page }) => {
  await page.goto('/');
  await start(page).getByRole('button', { name: /Gerar um mapa/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Gerar mapa' });
  await expect(dialog).not.toContainText('Substitui');
  await dialog.getByRole('button', { name: 'Gerar', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByTestId('content-counts')).toHaveText(/^[1-9]\d* paredes/);
});

test('primeira abertura: o exemplo abre direto; pelo menu, a tela volta e pede confirmação', async ({ page }) => {
  await page.goto('/');
  await start(page).getByRole('button', { name: /Abrir um exemplo/ }).click();
  await expect(info(page)).toContainText('Estalagem da Estrada');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await fileAction(page, 'Primeiros passos');
  await start(page).getByRole('button', { name: /Abrir um exemplo/ }).click();
  await expect(page.getByRole('dialog', { name: 'Abrir mapa de exemplo' })).toContainText('será substituída');
  await page.keyboard.press('Escape');
  await expect(start(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(start(page)).toHaveCount(0);
  await expect(info(page)).toContainText('Estalagem da Estrada');
});

test('dicas: uma vez por ferramenta, desligam e ligam de novo', async ({ page }) => {
  await page.goto('/');
  await start(page).getByRole('button', { name: 'Explorar sem escolher' }).click();
  await expect(tip(page)).toContainText('Pincel');
  await tip(page).getByRole('button', { name: 'Entendi' }).click();
  await expect(tip(page)).toHaveCount(0);

  await tool(page, 'Parede');
  await expect(tip(page)).toContainText('Parede');
  // Trocar de ferramenta leva a dica embora, e a do pincel não se repete.
  await tool(page, 'Pincel');
  await expect(tip(page)).toHaveCount(0);
  await page.waitForTimeout(800);
  await expect(tip(page)).toHaveCount(0);

  await tool(page, 'Porta');
  await tip(page).getByRole('button', { name: 'Desligar dicas' }).click();
  await tool(page, 'Token');
  await page.waitForTimeout(800);
  await expect(tip(page)).toHaveCount(0);

  await fileAction(page, 'Primeiros passos');
  const toggle = start(page).getByRole('checkbox', { name: 'Mostrar dicas das ferramentas' });
  await expect(toggle).not.toBeChecked();
  await start(page).getByText('Mostrar dicas das ferramentas').click();
  await expect(toggle).toBeChecked();
  await start(page).getByRole('button', { name: 'Fechar' }).click();
  await expect(tip(page)).toContainText('Token');
});

test('quem já tinha um mapa salvo não vê a tela nem as dicas', async ({ page }) => {
  await page.goto('/');
  await start(page).getByRole('button', { name: /Abrir um exemplo/ }).click();
  await expect(page.getByTestId('save-state')).toContainText('Salvo há', { timeout: 10_000 });
  // Como numa versão anterior do app: há mapa, mas nada sobre o primeiro uso.
  await page.evaluate(() => localStorage.removeItem('atlas-board:primeiro-uso'));
  await page.reload();
  await expect(info(page)).toContainText('Estalagem da Estrada');
  await tool(page, 'Parede');
  await page.waitForTimeout(800);
  await expect(start(page)).toHaveCount(0);
  await expect(tip(page)).toHaveCount(0);
});

test('no celular, a tela cabe e a dica não cobre os botões de zoom', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto('/');
  const box = (await start(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(start(page).getByRole('button', { name: 'Explorar sem escolher' })).toBeInViewport();
  await start(page).getByRole('button', { name: 'Explorar sem escolher' }).click();
  await expect(tip(page)).toBeVisible();
  const t = (await tip(page).boundingBox())!;
  const zoom = (await page.getByRole('button', { name: 'Aumentar zoom' }).boundingBox())!;
  expect(t.x + t.width).toBeLessThanOrEqual(zoom.x);
});
