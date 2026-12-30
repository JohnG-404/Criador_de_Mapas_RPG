import { expect, test, type CDPSession, type Page } from '@playwright/test';

type P = { x: number; y: number };
type Atlas = { atlas: { view: { camera: { x: number; y: number; zoom: number; worldToScreen(p: P): P } }; editor: {
  doc: { terrain: { get(c: number, r: number): number }; tokens: { all(): { x: number; y: number }[] }; objects: { all(): { x: number; rot: number }[] } };
  history: { undoLabel?: string };
  getState(): { area: { tokens: string[] } | null; selection: { layer: string } | null };
} } };

test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

const camera = (page: Page) => page.evaluate(() => {
  const { x, y, zoom } = (window as unknown as Atlas).atlas.view.camera;
  return { x, y, zoom };
});
const undoLabel = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.history.undoLabel ?? null);
const objects = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.doc.objects.all().map(({ x, rot }) => ({ x, rot })));
const area = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.getState().area?.tokens.length ?? null);

async function at(page: Page, col: number, row: number): Promise<P> {
  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  const s = await page.evaluate((w) => (window as unknown as Atlas).atlas.view.camera.worldToScreen(w), { x: (col + 0.5) * 32, y: (row + 0.5) * 32 });
  return { x: box.x + s.x, y: box.y + s.y };
}

async function open(page: Page) {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  const cdp = await page.context().newCDPSession(page);
  return cdp;
}

type Touch = 'touchStart' | 'touchMove' | 'touchEnd';
const touch = (cdp: CDPSession, type: Touch, ...pts: P[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });
/** Toque com a hora marcada (ms): o intervalo entre os dedos não depende da velocidade da máquina. */
const touchAt = (cdp: CDPSession, ms: number, type: Touch, ...pts: P[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })), timestamp: ms / 1000 });
const tap = async (cdp: CDPSession, p: P) => { await touch(cdp, 'touchStart', p); await touch(cdp, 'touchEnd'); };
const add = (p: P, x: number, y = 0): P => ({ x: p.x + x, y: p.y + y });

test('toque: dois dedos dão zoom e movem sem pintar, e um dedo pinta', async ({ page }) => {
  const cdp = await open(page);
  await page.keyboard.press('b');
  await page.keyboard.press('4');
  const p = await at(page, 30, 20);
  const before = await camera(page);

  // O primeiro dedo já tinha começado a pintar quando o segundo chegou.
  // O segundo dedo vem 100 ms depois, mas a página só fica sabendo mais tarde, como num aparelho ocupado.
  const t0 = Date.now();
  await touchAt(cdp, t0, 'touchStart', p);
  await touchAt(cdp, t0 + 20, 'touchMove', add(p, 20));
  await page.waitForTimeout(600);
  await touchAt(cdp, t0 + 120, 'touchStart', add(p, 20), add(p, 120));
  await touchAt(cdp, t0 + 140, 'touchMove', add(p, -30), add(p, 170));
  await touchAt(cdp, t0 + 160, 'touchEnd');
  const after = await camera(page);
  expect(after.zoom / before.zoom).toBeCloseTo(2, 1);
  expect(await undoLabel(page)).toBeNull();

  // Dois dedos juntos só movem.
  await touch(cdp, 'touchStart', p, add(p, 100));
  await touch(cdp, 'touchMove', add(p, 60, 40), add(p, 160, 40));
  await touch(cdp, 'touchEnd');
  const moved = await camera(page);
  expect(moved.zoom).toBeCloseTo(after.zoom, 2);
  expect((after.x - moved.x) * moved.zoom).toBeCloseTo(60, 0);
  expect(await undoLabel(page)).toBeNull();

  const q = await at(page, 30, 20);
  await touch(cdp, 'touchStart', q);
  await touch(cdp, 'touchMove', add(q, 60));
  await touch(cdp, 'touchEnd');
  expect(await undoLabel(page)).toBe('Pincel');
  expect(await page.evaluate(() => (window as unknown as Atlas).atlas.editor.doc.terrain.get(30, 20))).toBe(4);
});

test('toque: o segundo dedo que chega tarde não desfaz o traço já feito', async ({ page }) => {
  const cdp = await open(page);
  await page.keyboard.press('b');
  const p = await at(page, 30, 20);
  await touch(cdp, 'touchStart', p);
  await touch(cdp, 'touchMove', add(p, 40));
  // Espera de verdade, maior que a folga da pinça: a página já começou o traço.
  await page.waitForTimeout(600);
  await touch(cdp, 'touchStart', add(p, 40), add(p, 140));
  await touch(cdp, 'touchEnd');
  expect(await undoLabel(page)).toBe('Pincel');
});

test('toque com Selecionar: um dedo move o mapa, segurar e arrastar seleciona a área', async ({ page }, info) => {
  const cdp = await open(page);
  await page.keyboard.press('t');
  await tap(cdp, await at(page, 30, 20));
  await expect.poll(() => undoLabel(page)).not.toBeNull();
  const placed = await undoLabel(page);
  await page.keyboard.press('v');

  const empty = await at(page, 26, 16);
  const before = await camera(page);
  await touch(cdp, 'touchStart', empty);
  await touch(cdp, 'touchMove', add(empty, 50, 30));
  await touch(cdp, 'touchEnd');
  const after = await camera(page);
  expect((before.x - after.x) * after.zoom).toBeCloseTo(50, 0);
  expect(await area(page)).toBeNull();

  const a = await at(page, 27, 17), b = await at(page, 33, 23);
  await touch(cdp, 'touchStart', a);
  await page.waitForTimeout(600);
  await touch(cdp, 'touchMove', { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  await touch(cdp, 'touchMove', b);
  await page.screenshot({ path: info.outputPath('area.png') });
  await touch(cdp, 'touchEnd');
  expect(await area(page)).toBe(1);
  // No modo tablet o painel da seleção abre pelos ajustes rápidos, sem tapar o mapa sozinho.
  await page.getByRole('button', { name: 'Ajustes da ferramenta' }).click();
  await expect(page.getByTestId('area-panel')).toBeVisible();
  expect(await undoLabel(page)).toBe(placed);
});

test('toque longo num item abre o menu: girar, duplicar e apagar', async ({ page }, info) => {
  const cdp = await open(page);
  await page.keyboard.press('o');
  await tap(cdp, await at(page, 30, 20));
  await expect.poll(async () => (await objects(page)).length).toBe(1);
  await page.keyboard.press('v');

  const hold = async (p: P) => { await touch(cdp, 'touchStart', p); await page.waitForTimeout(600); await touch(cdp, 'touchEnd'); };
  const menu = page.getByRole('menu', { name: 'Ações do item' });
  const p = await at(page, 30, 20);
  await hold(p);
  await expect(menu).toBeVisible();
  await page.screenshot({ path: info.outputPath('menu.png') });

  // Girar deixa o menu aberto para repetir.
  const tapItem = async (name: string) => {
    const b = (await menu.getByRole('menuitem', { name }).boundingBox())!;
    await tap(cdp, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
  };
  const rot = (await objects(page))[0].rot;
  await tapItem('Girar 45°');
  await tapItem('Girar 45°');
  await expect.poll(async () => (await objects(page))[0].rot).toBe((rot + 90) % 360);
  await expect(menu).toBeVisible();

  await tapItem('Duplicar');
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('paste-bar')).toBeVisible();
  await tap(cdp, await at(page, 34, 20));
  await expect.poll(async () => (await objects(page)).length).toBe(2);
  await expect(page.getByTestId('paste-bar')).toBeHidden();

  await hold(p);
  await tapItem('Apagar');
  await expect.poll(async () => (await objects(page)).length).toBe(1);

  // Num espaço vazio, sem nada copiado, não há menu.
  await hold(await at(page, 22, 14));
  await expect(page.getByRole('menu')).toHaveCount(0);
});
