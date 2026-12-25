import { expect, test, type Page } from '@playwright/test';
import { liveAction, sideTab } from './ui';

type Pt = { x: number; y: number };
type Atlas = {
  editor: { doc: { sheets: { all(): { id: string; name: string; opacity: number }[] }; objects: { all(): { sheet?: string }[] } }; undo(): void };
  view: { camera: { worldToScreen(p: Pt): Pt }; renderRegion(r: { x: number; y: number; width: number; height: number }, scale: number, o: { grid: boolean; tokens: boolean }): HTMLCanvasElement };
};
const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const sheets = (page: Page) => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.sheets.all().map((s) => s.name));

async function clickCell(page: Page, col: number, row: number) {
  const box = (await canvas(page).boundingBox())!;
  const p = await page.evaluate(([x, y]) => (window as unknown as { atlas: Atlas }).atlas.view.camera.worldToScreen({ x: (x + 0.5) * 32, y: (y + 0.5) * 32 }), [col, row]);
  await page.mouse.click(box.x + p.x, box.y + p.y);
}

/** Cor média desenhada numa célula (sem grid). */
const cellColor = (page: Page, col: number, row: number) => page.evaluate(([c, r]) => {
  const img = (window as unknown as { atlas: Atlas }).atlas.view.renderRegion({ x: c * 32, y: r * 32, width: 32, height: 32 }, 1, { grid: false, tokens: false });
  const out = document.createElement('canvas');
  out.width = out.height = 32;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const d = ctx.getImageData(0, 0, 32, 32).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
  return sum.map((v) => v / (d.length / 4));
}, [col, row]);
const distance = (a: number[], b: number[]) => Math.hypot(...a.map((v, i) => v - b[i]));

test('cria, renomeia, reordena e apaga uma camada de objetos', async ({ page }) => {
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await sideTab(page, 'Camadas');
  const objects = page.getByTestId('sheets-objects');

  // Cria e já dá o nome.
  await objects.getByRole('button', { name: 'Nova camada de objetos' }).click();
  await expect(objects.getByLabel('Nome da camada')).toBeFocused();
  await page.keyboard.type('Mobília do 2º andar');
  await page.keyboard.press('Enter');
  expect(await sheets(page)).toEqual(['Terreno', 'Objetos', 'Mobília do 2º andar']);

  await page.keyboard.press('o');
  await expect(page.getByLabel('Camada em uso')).toHaveValue(/^k-/);
  await clickCell(page, 20, 20);
  expect(await page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.objects.all().map((o) => !!o.sheet))).toEqual([true]);

  await objects.getByRole('button', { name: 'Ações da camada Mobília do 2º andar' }).click();
  await page.getByRole('menuitem', { name: 'Mover para baixo' }).click();
  expect(await sheets(page)).toEqual(['Terreno', 'Mobília do 2º andar', 'Objetos']);

  // Apagar com conteúdo pede confirmação; desfazer traz de volta.
  await objects.getByRole('button', { name: 'Ações da camada Mobília do 2º andar' }).click();
  await page.getByRole('menuitem', { name: 'Apagar' }).click();
  await expect(objects.getByText('com 1 objeto?')).toBeVisible();
  await objects.getByRole('button', { name: 'Confirmar: apagar' }).click();
  expect(await sheets(page)).toEqual(['Terreno', 'Objetos']);
  await canvas(page).focus();
  await page.keyboard.press('Control+z');
  expect(await sheets(page)).toContain('Mobília do 2º andar');
  await expect(objects.getByText('Mobília do 2º andar', { exact: true })).toBeVisible();
});

test('pinta numa camada de terreno, e os jogadores veem a opacidade dela', async ({ page }) => {
  // Duas janelas lendo pixels: numa máquina sem placa de vídeo cada leitura demora.
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await sideTab(page, 'Camadas');
  const terrain = page.getByTestId('sheets-terrain');
  // Terreno numa camada por cima do básico.
  const grass = await cellColor(page, 30, 10);
  await terrain.getByRole('button', { name: 'Nova camada de terreno' }).click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('b');
  await page.getByRole('radio', { name: 'Água' }).click();
  await clickCell(page, 30, 10);
  await expect.poll(async () => distance(await cellColor(page, 30, 10), grass)).toBeGreaterThan(30);
  const water = await cellColor(page, 30, 10);

  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(canvas(player)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect.poll(async () => distance(await cellColor(player, 30, 10), water)).toBeLessThan(12);

  // Metade da opacidade: metade do caminho entre a água e a grama, também para os jogadores.
  const slider = terrain.getByRole('slider');
  await slider.fill('50');
  const half = grass.map((v, i) => (v + water[i]) / 2);
  expect(distance(await cellColor(page, 30, 10), half)).toBeLessThan(6);
  await expect.poll(async () => distance(await cellColor(player, 30, 10), half)).toBeLessThan(8);

  // O olho é só do mestre.
  await terrain.getByRole('button', { name: 'Ocultar Nova camada' }).click();
  expect(distance(await cellColor(page, 30, 10), grass)).toBeLessThan(3);
  expect(distance(await cellColor(player, 30, 10), half)).toBeLessThan(8);
});
