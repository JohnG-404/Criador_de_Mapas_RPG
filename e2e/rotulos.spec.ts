import { expect, test, type Page } from '@playwright/test';
import { liveAction, sideTab } from './ui';

type Pt = { x: number; y: number };
type Label = { id: string; text: string; size: number; rot: number };
type Atlas = {
  editor: { doc: { labels: { all(): Label[] }; fog: { set(c: number, r: number, v: number): void } }; setTool(t: string): void; fogAll(h: boolean): void; pointerDown(p: Pt): void; pointerUp(): void; setFogMode(m: string): void };
  view: { camera: { worldToScreen(p: Pt): Pt }; content: { labels: { children: { text: string }[] } } };
};
const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const labels = (page: Page) => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.labels.all());
/** Os textos realmente desenhados no mapa. */
const drawn = (page: Page) => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.view.content.labels.children.map((t) => t.text));

async function clickCell(page: Page, col: number, row: number) {
  const box = (await canvas(page).boundingBox())!;
  const p = await page.evaluate(([x, y]) => (window as unknown as { atlas: Atlas }).atlas.view.camera.worldToScreen({ x: x * 32, y: y * 32 }), [col, row]);
  await page.mouse.click(box.x + p.x, box.y + p.y);
}

test('escreve rótulos no mapa e os jogadores só veem os que estão fora da névoa', async ({ page }) => {
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.keyboard.press('x');
  const panel = page.getByTestId('label-panel');
  await clickCell(page, 12.5, 10.5);
  const field = panel.getByLabel('Texto do rótulo');
  await expect(field).toBeFocused();
  // As letras do nome não disparam atalhos, e clicar no mapa grava o texto no rótulo certo.
  await page.keyboard.type('Salão de baile');
  await clickCell(page, 40.5, 10.5);
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
  await page.keyboard.type('Cripta');
  await page.keyboard.press('Enter');
  expect((await labels(page)).map((l) => l.text)).toEqual(['Salão de baile', 'Cripta']);
  await panel.getByRole('slider', { name: 'Tamanho do rótulo' }).press('ArrowRight');
  await panel.getByRole('slider', { name: 'Rotação do rótulo' }).press('ArrowRight');
  expect((await labels(page))[1]).toMatchObject({ size: 0.9, rot: 5 });

  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(canvas(player)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect.poll(() => drawn(player)).toEqual(['Salão de baile', 'Cripta']);

  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: Atlas }).atlas;
    editor.fogAll(true);
    editor.setFogMode('reveal');
    editor.pointerDown({ x: 12.5 * 32, y: 10.5 * 32 });
    editor.pointerUp();
  });
  await expect.poll(() => drawn(player)).toEqual(['Salão de baile']);
  expect(await drawn(page)).toEqual(['Salão de baile', 'Cripta']);

  await sideTab(page, 'Camadas');
  await page.getByRole('button', { name: 'Ocultar Rótulos' }).click();
  // Ocultar a camada vale só para o mestre.
  await expect.poll(() => drawn(player)).toEqual(['Salão de baile']);
});
