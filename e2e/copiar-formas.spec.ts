import { expect, test, type Page } from '@playwright/test';

type Pt = { x: number; y: number };
type Atlas = { atlas: { editor: {
  doc: { terrain: { get(c: number, r: number): number }; walls: { size: number }; objects: { size: number }; tokens: { all(): { name: string; x: number }[] } };
  addMap(o: object): unknown;
}; view: { camera: { worldToScreen(p: Pt): Pt } } } };

/** Ponto da página num canto de célula (0,5 = centro). */
async function toPage(page: Page, x: number, y: number): Promise<Pt> {
  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  const s = await page.evaluate((w) => (window as unknown as Atlas).atlas.view.camera.worldToScreen(w), { x: x * 32, y: y * 32 });
  return { x: box.x + s.x, y: box.y + s.y };
}

async function drag(page: Page, a: [number, number], b: [number, number]) {
  const pa = await toPage(page, ...a), pb = await toPage(page, ...b);
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down();
  await page.mouse.move(pb.x, pb.y, { steps: 5 });
  await page.mouse.up();
}

async function click(page: Page, x: number, y: number) {
  const p = await toPage(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

const counts = (page: Page) => page.evaluate(() => {
  const { doc } = (window as unknown as Atlas).atlas.editor;
  return { walls: doc.walls.size, objects: doc.objects.size, tokens: doc.tokens.all().map((t) => t.name) };
});
const terrain = (page: Page, c: number, r: number) => page.evaluate(([c, r]) => (window as unknown as Atlas).atlas.editor.doc.terrain.get(c, r), [c, r]);

test('desenha uma sala redonda com piso, duplica e cola em outro mapa', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });

  // Piso em círculo com o Pincel.
  await page.keyboard.press('b');
  await page.keyboard.press('4');
  await page.getByRole('radio', { name: 'Círculo', exact: true }).click();
  await drag(page, [20.5, 12.5], [25.5, 17.5]);
  expect(await terrain(page, 22, 12)).toBe(4);
  expect(await terrain(page, 20, 12)).toBe(1);

  // Paredes em volta.
  await page.keyboard.press('w');
  await page.getByRole('radio', { name: 'Sala redonda' }).click();
  await drag(page, [20, 12], [26, 18]);
  expect((await counts(page)).walls).toBe(8);
  await page.keyboard.press('t');
  await click(page, 22.5, 14.5);

  // Ctrl+D: a cópia segue o mouse e cai no clique.
  await page.keyboard.press('v');
  await drag(page, [19.6, 11.6], [26.4, 18.4]);
  await page.keyboard.press('Control+d');
  await expect(page.getByTestId('paste-bar')).toContainText('8 paredes e portas');
  await click(page, 33.5, 15.5);
  await expect(page.getByTestId('paste-bar')).toBeHidden();
  expect(await counts(page)).toEqual({ walls: 16, objects: 0, tokens: ['A', 'B'] });
  await page.keyboard.press('Control+z');
  expect(await counts(page)).toEqual({ walls: 8, objects: 0, tokens: ['A'] });

  // Ctrl+C aqui, Ctrl+V em outro mapa.
  await drag(page, [19.6, 11.6], [26.4, 18.4]);
  await page.keyboard.press('Control+c');
  await expect(page.getByTestId('notice')).toContainText('Copiado');
  await page.evaluate(() => { (window as unknown as Atlas).atlas.editor.addMap({ name: 'Torre', gridKind: 'square', cols: 40, rows: 30, fill: 1, cellMeters: 1.5 }); });
  await expect.poll(() => counts(page)).toEqual({ walls: 0, objects: 0, tokens: [] });
  await page.keyboard.press('Control+v');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('paste-bar')).toBeHidden();
  await page.keyboard.press('Control+v');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect.poll(() => counts(page)).toEqual({ walls: 8, objects: 0, tokens: ['A'] });
});
