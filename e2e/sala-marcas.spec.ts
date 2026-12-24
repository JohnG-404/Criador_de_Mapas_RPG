import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { enterRoom, liveAction } from './ui';

type P = { x: number; y: number };
type Mark = { kind: string; name: string; a: P; b: P };
type Win = { atlas: {
  editor: { marks: Mark[]; measure(a: P, b: P): { cells: number }; doc: { grid: { cellToWorld(c: { col: number; row: number }): P } } };
  view: { camera: { x: number; y: number; zoom: number; worldToScreen(p: P): P } };
} };
const ready = (p: Page) => expect(p.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
const marks = (p: Page) => p.evaluate(() => {
  const { editor } = (window as unknown as Win).atlas;
  return editor.marks.map((m) => `${m.kind} ${m.name} ${editor.measure(m.a, m.b).cells}`);
});
/**
 * Anota na própria página as marcas que aparecem. O ponto some em 4 s, e numa máquina lenta
 * olhar uma página depois da outra pode demorar mais do que isso.
 */
const record = (p: Page) => p.evaluate(() => {
  const w = window as unknown as Win & { seen: string[] };
  w.seen = [];
  setInterval(() => {
    for (const m of w.atlas.editor.marks) {
      const text = `${m.kind} ${m.name} ${w.atlas.editor.measure(m.a, m.b).cells}`;
      if (!w.seen.includes(text)) w.seen.push(text);
    }
  }, 50);
});
const recorded = (p: Page) => p.evaluate(() => (window as unknown as { seen: string[] }).seen);
const camera = (p: Page) => p.evaluate(() => { const { x, y, zoom } = (window as unknown as Win).atlas.view.camera; return { x, y, zoom }; });
/** Ponto da tela no centro de uma célula. */
const cell = (p: Page, col: number, row: number) => p.evaluate((c) => {
  const { editor, view } = (window as unknown as Win).atlas;
  const r = document.querySelector('canvas[data-testid="map-canvas"]')!.getBoundingClientRect();
  const s = view.camera.worldToScreen(editor.doc.grid.cellToWorld(c));
  return { x: s.x + r.left, y: s.y + r.top };
}, { col, row });

async function openRoom(context: BrowserContext) {
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.setViewportSize({ width: 1280, height: 800 });
  await gm.goto('/');
  await ready(gm);
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = (await gm.getByTestId('room-link').inputValue()).replace(/^https?:\/\/[^/]+/, '');
  const join = async (name: string) => {
    const p = await context.newPage();
    await p.goto(link);
    await ready(p);
    await enterRoom(gm, p, name);
    return p;
  };
  return { gm, join };
}

test('sala online: jogador aponta e mede; mestre, outro jogador e TV veem', async ({ context }, info) => {
  test.setTimeout(90_000);
  const { gm, join } = await openRoom(context);
  const ana = await join('Ana');
  const bia = await join('Bia');
  await gm.getByRole('button', { name: 'Fechar' }).click();
  const tv = await context.newPage();
  await tv.goto('/?jogador');
  await ready(tv);
  await expect(tv.getByRole('group', { name: 'Ferramentas do mapa' })).toHaveCount(0);

  // Apontar: um clique, sem mover o mapa.
  await ana.getByRole('button', { name: 'Apontar' }).click();
  const before = await camera(ana);
  const at = await cell(ana, 12, 10);
  for (const p of [gm, bia, tv]) await record(p);
  await ana.mouse.click(at.x, at.y);
  for (const p of [gm, bia, tv]) await expect.poll(() => recorded(p)).toEqual(['ping Ana 0']);
  await gm.screenshot({ path: info.outputPath('mestre-ponto.png') });
  await expect.poll(() => marks(gm), { timeout: 8000 }).toEqual([]);
  // Arrastar neste modo continua movendo o mapa, sem apontar.
  await ana.mouse.move(at.x, at.y);
  await ana.mouse.down();
  await ana.mouse.move(at.x + 60, at.y + 30, { steps: 4 });
  await ana.mouse.up();
  expect(await camera(ana)).not.toEqual(before);
  expect(await marks(ana)).toEqual([]);

  // Medir, pelo atalho M.
  await ana.keyboard.press('m');
  await expect(ana.getByRole('button', { name: 'Medir' })).toHaveAttribute('aria-pressed', 'true');
  const a = await cell(ana, 8, 8), b = await cell(ana, 14, 11);
  await ana.mouse.move(a.x, a.y);
  await ana.mouse.down();
  await ana.mouse.move(b.x, b.y, { steps: 6 });
  for (const p of [gm, bia, tv]) await expect.poll(() => marks(p)).toEqual(['ruler Ana 6']);
  await ana.mouse.up();
  await bia.screenshot({ path: info.outputPath('jogador-regua.png') });
  await ana.screenshot({ path: info.outputPath('ana-regua.png') });
  // Esc apaga em todas as telas; de novo, volta para Mover.
  await ana.keyboard.press('Escape');
  for (const p of [gm, bia, tv]) await expect.poll(() => marks(p)).toEqual([]);
  await ana.keyboard.press('Escape');
  await expect(ana.getByRole('button', { name: 'Mover' })).toHaveAttribute('aria-pressed', 'true');
});

test('sala online no celular: aponta com um toque, mede com o dedo e a pinça só aproxima', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const { gm, join } = await openRoom(context);
  const ana = await join('Ana');
  await ana.getByRole('button', { name: 'Fechar painel' }).tap();
  const cdp = await context.newCDPSession(ana);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...pts: P[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });

  await ana.getByRole('button', { name: 'Apontar' }).tap();
  const zoom = (await camera(ana)).zoom;
  await touch('touchStart', { x: 160, y: 380 });
  await touch('touchStart', { x: 160, y: 380 }, { x: 230, y: 380 });
  await touch('touchMove', { x: 120, y: 380 }, { x: 270, y: 380 });
  await touch('touchEnd');
  await expect.poll(async () => (await camera(ana)).zoom).toBeGreaterThan(zoom * 1.5);
  expect(await marks(ana)).toEqual([]);
  await touch('touchStart', { x: 200, y: 400 });
  await touch('touchEnd');
  await expect.poll(() => marks(gm)).toEqual(['ping Ana 0']);

  await ana.getByRole('button', { name: 'Medir' }).tap();
  await touch('touchStart', { x: 100, y: 300 });
  await touch('touchMove', { x: 200, y: 400 });
  await touch('touchMove', { x: 300, y: 420 });
  await touch('touchEnd');
  await expect.poll(async () => (await marks(gm)).some((m) => /^ruler Ana [1-9]/.test(m))).toBe(true);
  await ana.screenshot({ path: info.outputPath('celular-regua.png') });
  await context.close();
});
