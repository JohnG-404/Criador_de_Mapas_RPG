import { expect, test } from '@playwright/test';
import { checkA11y } from './axe';
import { fileAction } from './ui';

const ready = (page: import('@playwright/test').Page) =>
  expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });

test.beforeEach(async ({ context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
});

test('copia o relatório de erro sem dados pessoais nem chaves', async ({ page }) => {
  await page.goto('/#k=chave-secreta');
  await ready(page);
  await page.evaluate(() => {
    console.warn('Falha de ana@exemplo.com em https://abc.supabase.co/x?apikey=sb_publishable_123');
    setTimeout(() => { throw new TypeError('quebrou de propósito'); });
  });
  await fileAction(page, 'Copiar relatório de erro');
  await expect(page.getByTestId('report-status')).toContainText('Copiado');

  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Relatório de erro · Atlas Board');
  expect(text).toMatch(/Versão: \d+\.\d+\.\d+/);
  expect(text).toContain('TypeError: quebrou de propósito');
  expect(text).toContain('Falha de [e-mail] em [endereço]');
  for (const secret of ['ana@', 'supabase.co', 'sb_publishable', 'chave-secreta']) expect(text).not.toContain(secret);
  await expect(page.getByRole('textbox', { name: 'Texto do relatório' })).toHaveValue(text);

  await page.getByRole('button', { name: 'Fechar' }).click();
  await expect(page.getByRole('dialog', { name: 'Relatório de erro' })).toBeHidden();
});

test('se a tela quebrar, o relatório continua à mão', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  await expect(page.getByRole('button', { name: 'Ver em 3D' })).toBeVisible();
  // Faz a próxima renderização falhar e clica no mesmo passo: em dois passos, um
  // redesenho no meio trocava a tela antes do clique, e o botão sumia.
  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: { editor: object } }).atlas;
    Object.defineProperty(editor, 'maps', { get() { throw new Error('tela quebrada de propósito'); } });
    document.querySelector<HTMLButtonElement>('button[aria-label="Ver em 3D"]')!.click();
  });
  await expect(page.getByRole('heading', { name: 'O app travou' })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Texto do relatório' })).toHaveValue(/tela quebrada de propósito/);
  await checkA11y(page, 'tela travada');
});
