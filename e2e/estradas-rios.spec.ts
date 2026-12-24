import { expect, test, type Page } from '@playwright/test';
import { liveAction, sideTab } from './ui';

type Pt = { x: number; y: number };
type Path = { terrain: number; w0: number; w1: number };
type Atlas = {
  editor: { doc: { paths: { all(): Path[] } } };
  view: { camera: { worldToScreen(p: Pt): Pt } };
};
const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const paths = (page: Page) => page.evaluate(() => (window as unknown as { atlas: Atlas }).atlas.editor.doc.paths.all());

async function open(page: Page) {
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}
/** Ponto da tela para uma posição do mapa, em células. */
async function at(page: Page, col: number, row: number) {
  const box = (await canvas(page).boundingBox())!;
  const p = await page.evaluate(([x, y]) => (window as unknown as { atlas: Atlas }).atlas.view.camera.worldToScreen({ x: x * 32, y: y * 32 }), [col, row]);
  return { x: box.x + p.x, y: box.y + p.y };
}
async function stroke(page: Page, pts: [number, number][]) {
  for (const [i, [c, r]] of pts.entries()) {
    const p = await at(page, c, r);
    await page.mouse.move(p.x, p.y, { steps: i ? 4 : 1 });
    if (!i) await page.mouse.down();
  }
  await page.mouse.up();
}
/** Foto de um pedaço do mapa em volta de uma posição. */
async function shot(page: Page, col: number, row: number) {
  const p = await at(page, col, row);
  return page.screenshot({ clip: { x: Math.round(p.x) - 6, y: Math.round(p.y) - 6, width: 12, height: 12 } });
}

test('desenha um rio e uma estrada, ajusta a largura, e os jogadores veem', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  const grass = await shot(page, 20, 12);
  await page.keyboard.press('c');
  const panel = page.getByTestId('path-panel');
  await panel.getByRole('radio', { name: 'Rio', exact: true }).click();
  await stroke(page, [[8, 12], [20, 12], [30, 16], [44, 14]]);
  expect(await paths(page)).toEqual([expect.objectContaining({ terrain: 3, w0: 1, w1: 3 })]);
  await expect.poll(async () => grass.equals(await shot(page, 20, 12))).toBe(false);

  await panel.getByRole('radio', { name: 'Estrada', exact: true }).click();
  await panel.getByRole('radio', { name: 'Calçamento', exact: true }).click();
  await stroke(page, [[25, 4], [26, 20], [24, 34]]);
  expect((await paths(page)).map((p) => p.terrain)).toEqual([3, 10]);

  // Clique na estrada e aumenta a largura do fim pelo teclado.
  const road = await at(page, 25, 30);
  await page.mouse.click(road.x, road.y);
  await expect(panel).toContainText('Estrada selecionada');
  await panel.getByRole('slider', { name: 'Largura no fim' }).press('ArrowRight');
  await expect.poll(async () => (await paths(page))[1].w1).toBe(2);

  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(canvas(player)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect.poll(async () => (await paths(player)).length).toBe(2);
});

test('ocultar a camada esconde os caminhos, e desfazer apaga o traço', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.keyboard.press('c');
  const away = await at(page, 50, 35);
  await page.mouse.move(away.x, away.y);
  const grass = await shot(page, 20, 12);
  await stroke(page, [[8, 12], [32, 12]]);
  await page.mouse.move(away.x, away.y);
  await expect.poll(async () => grass.equals(await shot(page, 20, 12))).toBe(false);
  await sideTab(page, 'Camadas');
  await page.getByRole('button', { name: 'Ocultar Estradas e rios' }).click();
  await expect.poll(async () => grass.equals(await shot(page, 20, 12))).toBe(true);
  await page.getByRole('button', { name: 'Mostrar Estradas e rios' }).click();
  await page.keyboard.press('Control+z');
  expect(await paths(page)).toEqual([]);
  await expect.poll(async () => grass.equals(await shot(page, 20, 12))).toBe(true);
});
