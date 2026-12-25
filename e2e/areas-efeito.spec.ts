import { expect, test, type Page } from '@playwright/test';
import { enterRoom, liveAction } from './ui';

type P = { x: number; y: number };
type Win = { atlas: {
  editor: { marks: { name: string; shape?: string }[]; overlay: { ruler: { shape?: string } | null }; doc: { grid: { cellToWorld(c: { col: number; row: number }): P } } };
  view: { camera: { worldToScreen(p: P): P } };
} };
const ready = (p: Page) => expect(p.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
const marks = (p: Page) => p.evaluate(() => (window as unknown as Win).atlas.editor.marks.map((m) => `${m.name} ${m.shape}`));
const cell = (p: Page, col: number, row: number) => p.evaluate((c) => {
  const { editor, view } = (window as unknown as Win).atlas;
  const r = document.querySelector('canvas[data-testid="map-canvas"]')!.getBoundingClientRect();
  const s = view.camera.worldToScreen(editor.doc.grid.cellToWorld(c));
  return { x: s.x + r.left, y: s.y + r.top };
}, { col, row });
async function drag(p: Page, from: [number, number], to: [number, number]) {
  const a = await cell(p, ...from), b = await cell(p, ...to);
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move(b.x, b.y, { steps: 5 });
  await p.mouse.up();
}

test('áreas de efeito: o mestre desenha, vê os atingidos e os jogadores acompanham', async ({ context }, info) => {
  test.setTimeout(90_000);
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.keyboard.press('t');
  for (const [c, r] of [[20, 15], [22, 16], [28, 25]] as const) { const p = await cell(gm, c, r); await gm.mouse.click(p.x, p.y); }
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = (await gm.getByTestId('room-link').inputValue()).replace(/^https?:\/\/[^/]+/, '');
  const ana = await context.newPage();
  await ana.goto(link);
  await ready(ana);
  await enterRoom(gm, ana, 'Ana');
  await gm.getByRole('button', { name: 'Fechar' }).click();
  const tv = await context.newPage();
  await tv.goto('/?jogador');
  await ready(tv);

  await gm.keyboard.press('m');
  await gm.getByRole('radio', { name: 'Cone' }).click();
  await drag(gm, [16, 15], [22, 15]);
  await expect(gm.getByTestId('area-hits')).toContainText('Cone de 9 m (30 pés)');
  await expect(gm.getByTestId('area-hits')).toContainText('Atingidos: A, B');
  for (const p of [ana, tv]) await expect.poll(() => marks(p)).toEqual(['Mestre cone']);
  await gm.screenshot({ path: info.outputPath('mestre-cone.png') });
  await ana.screenshot({ path: info.outputPath('jogador-cone.png') });
  await gm.getByLabel('Mostrar aos jogadores').uncheck();
  for (const p of [ana, tv]) await expect.poll(() => marks(p)).toEqual([]);
  await gm.keyboard.press('Escape');
  await expect(gm.getByTestId('area-hits')).toHaveCount(0);

  // O jogador também desenha a área da própria magia.
  await ana.getByRole('button', { name: 'Medir' }).click();
  await ana.getByRole('button', { name: 'Círculo' }).click();
  await drag(ana, [20, 12], [23, 12]);
  for (const p of [gm, tv]) await expect.poll(() => marks(p)).toEqual(['Ana circle']);
  await gm.screenshot({ path: info.outputPath('mestre-circulo-jogador.png') });
  await ana.keyboard.press('Escape');
  for (const p of [gm, tv]) await expect.poll(() => marks(p)).toEqual([]);
});

test('áreas de efeito: paredes e portas fechadas protegem quem está atrás delas', async ({ context }, info) => {
  test.setTimeout(60_000);
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.keyboard.press('t');
  for (const [c, r] of [[20, 15], [27, 15]] as const) { const p = await cell(gm, c, r); await gm.mouse.click(p.x, p.y); }
  // Uma sala à vista e uma parede dentro de uma faixa com névoa.
  await gm.evaluate(() => {
    const { doc } = (window as unknown as { atlas: { editor: { doc: {
      walls: { put(id: string, w: object): void; emit(): void }; fog: { set(c: number, r: number, v: number): void; flush(): void };
    } } } }).atlas.editor;
    const wall = (id: string, x0: number, y0: number, x1: number, y1: number, kind = 'wall') => doc.walls.put(id, { id, kind, a: { x: x0 * 32, y: y0 * 32 }, b: { x: x1 * 32, y: y1 * 32 } });
    wall('n', 13, 11, 25, 11); wall('s', 13, 20, 25, 20); wall('o', 13, 11, 13, 20);
    wall('l1', 25, 11, 25, 15); wall('p', 25, 15, 25, 16, 'door'); wall('l2', 25, 16, 25, 20);
    wall('segredo', 16, 11, 16, 20);
    for (let r = 11; r < 20; r++) for (let c = 15; c <= 16; c++) doc.fog.set(c, r, 1);
    doc.fog.flush();
    doc.walls.emit();
  });
  const tv = await context.newPage();
  await tv.goto('/?jogador');
  await ready(tv);
  await gm.keyboard.press('m');
  await gm.getByRole('radio', { name: 'Círculo' }).click();
  await drag(gm, [21, 14], [29, 14]);
  await expect(gm.getByTestId('area-hits')).toContainText('Atingidos: A');
  await expect(gm.getByTestId('area-hits')).not.toContainText('A, B');
  await expect.poll(() => marks(tv)).toEqual(['Mestre circle']);
  await gm.screenshot({ path: info.outputPath('mestre-paredes.png') });
  await tv.screenshot({ path: info.outputPath('jogadores-paredes.png') });
});

test('sala online no celular: os formatos cabem na tela e o dedo desenha a área', async ({ browser }, info) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.setViewportSize({ width: 1280, height: 800 });
  await gm.goto('/');
  await ready(gm);
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = (await gm.getByTestId('room-link').inputValue()).replace(/^https?:\/\/[^/]+/, '');
  const ana = await context.newPage();
  await ana.goto(link);
  await ready(ana);
  await enterRoom(gm, ana, 'Ana');
  await ana.getByRole('button', { name: 'Fechar painel' }).tap();
  await ana.getByRole('button', { name: 'Medir' }).tap();
  const bar = (await ana.getByRole('group', { name: 'Formato da medida' }).boundingBox())!;
  expect(bar.x + bar.width).toBeLessThanOrEqual(390);
  await ana.getByRole('button', { name: 'Quadrado' }).tap();
  const cdp = await context.newCDPSession(ana);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...pts: P[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });
  await touch('touchStart', { x: 120, y: 350 });
  await touch('touchMove', { x: 200, y: 400 });
  await touch('touchMove', { x: 260, y: 420 });
  await touch('touchEnd');
  await expect.poll(() => marks(gm)).toEqual(['Ana square']);
  await ana.screenshot({ path: info.outputPath('celular-quadrado.png') });
  await context.close();
});
