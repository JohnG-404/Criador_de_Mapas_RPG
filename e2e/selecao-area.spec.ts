import { expect, test, type Page } from '@playwright/test';
import { fileAction } from './ui';

type Pt = { x: number; y: number };

async function toPage(page: Page, col: number, row: number): Promise<Pt> {
  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  const s = await page.evaluate((w) => {
    const atlas = (window as unknown as { atlas: { view: { camera: { worldToScreen(p: Pt): Pt } } } }).atlas;
    return atlas.view.camera.worldToScreen(w);
  }, { x: (col + 0.5) * 32, y: (row + 0.5) * 32 });
  return { x: box.x + s.x, y: box.y + s.y };
}

async function drag(page: Page, a: [number, number], b: [number, number]) {
  const pa = await toPage(page, ...a);
  const pb = await toPage(page, ...b);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move(pb.x, pb.y, { steps: 6 });
  await page.mouse.up();
}

const tokenX = (page: Page) => page.evaluate(() => {
  const { editor } = (window as unknown as { atlas: { editor: { doc: { tokens: { all(): Array<{ x: number }> } } } } }).atlas;
  return [...editor.doc.tokens.all()].map((t) => t.x);
});

test('seleciona uma área, move o grupo e apaga num passo só', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.keyboard.press('t');
  const t = await toPage(page, 22, 22);
  await page.mouse.click(t.x, t.y);
  await expect.poll(() => tokenX(page)).toEqual([22.5 * 32]);

  await page.keyboard.press('v');
  await drag(page, [20, 20], [24, 24]);
  const panel = page.getByTestId('area-panel');
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('checkbox', { name: /Tokens/ })).toBeChecked();

  // Arrasta por um espaço vazio dentro da caixa: três células para a direita.
  await drag(page, [20, 20], [23, 20]);
  await expect.poll(() => tokenX(page)).toEqual([25.5 * 32]);

  await page.keyboard.press('Delete');
  await expect.poll(() => tokenX(page)).toEqual([]);
  await page.keyboard.press('Control+z');
  await expect.poll(() => tokenX(page)).toEqual([25.5 * 32]);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('move a casa do mapa de exemplo com paredes, portas e tudo o que tem dentro', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await fileAction(page, 'Abrir mapa de exemplo');
  await page.getByRole('button', { name: 'Abrir exemplo' }).click();
  const walls = () => page.evaluate(() => {
    type W = { kind: string; a: Pt; b: Pt };
    const { editor } = (window as unknown as { atlas: { editor: { doc: { walls: { all(): W[] } } } } }).atlas;
    return editor.doc.walls.all().map((w) => ({ kind: w.kind, x: w.a.x / 32, y: w.a.y / 32 }));
  });
  await expect.poll(async () => (await walls()).length).toBe(12);
  const before = await walls();
  await page.keyboard.press('v');
  await drag(page, [7, 13], [24, 4]);
  await expect(page.getByTestId('area-panel').getByRole('checkbox', { name: /Paredes e portas/ })).toBeChecked();
  await drag(page, [8, 5], [9, 7]);
  await expect.poll(walls).toEqual(before.map((w) => ({ ...w, x: w.x + 1, y: w.y + 2 })));
  await page.keyboard.press('Control+z');
  await expect.poll(walls).toEqual(before);
});
