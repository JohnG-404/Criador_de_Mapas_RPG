import { expect, test, type Page } from '@playwright/test';

type Win = {
  atlas: { editor: { setTokenTemplate(t: string): void; pointerDown(p: { x: number; y: number }): void; pointerUp(): void } };
  __atlasFakeCloud: boolean;
};

const mine = (page: Page) => page.getByTestId('my-tokens');
const tokenButton = (page: Page, name: string) => mine(page).getByRole('button', { name, exact: true });

async function open(page: Page) {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.keyboard.press('t');
}

async function enter(page: Page, email: string, create = false) {
  await page.getByTestId('account-button').click();
  if (create) await page.getByRole('tab', { name: 'Criar conta' }).click();
  await page.getByLabel('E-mail', { exact: true }).fill(email);
  await page.getByLabel('Senha').fill('segredo123');
  await page.locator('dialog').getByRole('button', { name: create ? 'Criar conta' : 'Entrar', exact: true }).click();
  await expect(page.getByTestId('account-button')).toHaveText(email.split('@')[0]);
}

async function leave(page: Page) {
  await page.getByTestId('account-button').click();
  await page.getByRole('button', { name: 'Sair da conta' }).click();
  await expect(page.getByTestId('account-button')).toHaveText('Entrar');
}

test('leva os tokens do navegador para a conta, e outra pessoa no mesmo computador não os vê', async ({ page }, info) => {
  await page.addInitScript(() => {
    // Sem acesso ao Supabase nos testes: a conta é simulada no localStorage.
    (window as unknown as Win).__atlasFakeCloud = true;
    localStorage.setItem('atlas-board:dados-3d', 'desligado');
  });
  await open(page);
  // Sem conta: um token guardado só neste navegador.
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTokenTemplate('goblin');
    editor.pointerDown({ x: 400, y: 300 }); editor.pointerUp();
  });
  await page.getByTestId('placed-token').getByRole('button', { name: 'Guardar em Meus tokens' }).click();
  await expect(tokenButton(page, 'Goblin')).toBeVisible();

  await enter(page, 'ana@exemplo.com', true);
  await expect(mine(page)).toContainText('1 token está só neste navegador');
  await expect(tokenButton(page, 'Goblin')).toBeVisible();
  await page.screenshot({ path: info.outputPath('1-aviso.png') });
  await mine(page).getByRole('button', { name: 'Guardar na conta' }).click();
  await expect(mine(page).getByRole('status')).toHaveText('O token está na sua conta.');
  await expect(mine(page)).not.toContainText('só neste navegador');
  await page.screenshot({ path: info.outputPath('2-na-conta.png') });

  await page.reload();
  await open(page);
  await expect(tokenButton(page, 'Goblin')).toBeVisible();

  await leave(page);
  await expect(tokenButton(page, 'Goblin')).toHaveCount(0);
  await enter(page, 'bia@exemplo.com', true);
  await expect(mine(page)).toContainText('Fica guardado na sua conta');
  await expect(tokenButton(page, 'Goblin')).toHaveCount(0);

  await leave(page);
  await enter(page, 'ana@exemplo.com');
  await expect(tokenButton(page, 'Goblin')).toBeVisible();
});
