import { expect, test, type Page } from '@playwright/test';
import { fileAction } from './ui';

type Win = {
  atlas: { editor: { setTool(t: string): void; pointerDown(p: { x: number; y: number }): void; pointerUp(): void } };
};

async function ready(page: Page) {
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

test('mapa de exemplo: cancelar mantém o mapa, confirmar abre o exemplo e ele fica salvo', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTool('token');
    editor.pointerDown({ x: 100, y: 100 });
    editor.pointerUp();
  });
  const info = page.getByTestId('map-info');
  const counts = page.getByTestId('content-counts');
  await expect(counts).toContainText('1 token');

  // O mapa da pessoa só sai depois da confirmação.
  const dialog = page.getByRole('dialog', { name: 'Abrir mapa de exemplo' });
  await fileAction(page, 'Abrir mapa de exemplo');
  await expect(dialog).toContainText('O mapa atual será substituído');
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  await expect(dialog).toHaveCount(0);
  await fileAction(page, 'Abrir mapa de exemplo');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(info).toContainText('Mapa sem título');
  await expect(counts).toContainText('1 token');

  await fileAction(page, 'Abrir mapa de exemplo');
  await dialog.getByRole('button', { name: 'Abrir exemplo' }).click();
  await expect(info).toContainText('Estalagem da Estrada');
  await expect(counts).toContainText('7 tokens');

  // Com dois mapas abertos, o aviso fala da campanha.
  await fileAction(page, 'Abrir mapa de exemplo');
  await expect(dialog).toContainText('A campanha atual (2 mapas) será substituída');
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  await expect(page.getByTestId('save-state')).toContainText('Salvo há', { timeout: 10_000 });
  await page.reload();
  await ready(page);
  await expect(info).toContainText('Estalagem da Estrada');
});
