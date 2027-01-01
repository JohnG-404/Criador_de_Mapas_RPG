import { expect, test, type Page } from '@playwright/test';
import { liveAction } from './ui';

type P = { x: number; y: number };
type Atlas = { atlas: { view: { camera: { worldToScreen(p: P): P } }; editor: {
  marks: { kind: string; author: string }[];
  overlay: { ruler: unknown };
  history: { undoLabel?: string };
  getState(): { tool: string; fogMode: string; brushSize: number; rulerShape: string | null };
} } };

test.use({ viewport: { width: 1180, height: 820 }, hasTouch: true });

const state = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.getState());
const undoLabel = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.history.undoLabel ?? null);
const pings = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.marks.filter((m) => m.kind === 'ping').length);
const hasRuler = (page: Page) => page.evaluate(() => (window as unknown as Atlas).atlas.editor.overlay.ruler !== null);
const bar = (page: Page) => page.getByRole('navigation', { name: 'Mesa no tablet' });
const quick = (page: Page) => page.getByTestId('tablet-quick');

async function at(page: Page, col: number, row: number): Promise<P> {
  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  const s = await page.evaluate((w) => (window as unknown as Atlas).atlas.view.camera.worldToScreen(w), { x: (col + 0.5) * 32, y: (row + 0.5) * 32 });
  return { x: box.x + s.x, y: box.y + s.y };
}

async function open(page: Page) {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

test('tela de toque: barra embaixo no lugar do trilho, com névoa, régua, apontar e iniciativa', async ({ page }, info) => {
  await open(page);
  await expect(bar(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Ferramentas' })).toBeHidden();
  for (const name of ['Selecionar', 'Névoa', 'Régua', 'Apontar', 'Iniciativa', 'Mais']) {
    const box = (await bar(page).getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(48);
    expect(box.width).toBeGreaterThanOrEqual(48);
  }

  await bar(page).getByRole('button', { name: 'Névoa' }).tap();
  expect((await state(page)).tool).toBe('fog');
  await quick(page).getByRole('button', { name: 'Revelar' }).tap();
  expect((await state(page)).fogMode).toBe('reveal');
  const size = (await state(page)).brushSize;
  await quick(page).getByRole('button', { name: 'Pincel maior' }).tap();
  expect((await state(page)).brushSize).toBe(size + 1);
  await page.screenshot({ path: info.outputPath('nevoa.png') });

  // Ajustes (ou tocar de novo na ferramenta) abre as opções completas.
  await bar(page).getByRole('button', { name: 'Névoa' }).tap();
  await expect(page.getByRole('button', { name: 'Cobrir tudo' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Cobrir tudo' })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1180);
});

test('régua no tablet: escolher o formato e limpar sem teclado', async ({ page }, info) => {
  await open(page);
  await bar(page).getByRole('button', { name: 'Régua' }).tap();
  await quick(page).getByRole('button', { name: 'Círculo' }).tap();
  expect((await state(page)).rulerShape).toBe('circle');
  await quick(page).getByRole('button', { name: 'Distância' }).tap();
  const a = await at(page, 27, 18), b = await at(page, 33, 20);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: P) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await touch('touchStart', a);
  await touch('touchMove', b);
  // O dedo para antes de sair: um arrasto instantâneo vira "arremesso" e o Chromium engole o toque seguinte.
  await page.waitForTimeout(300);
  await touch('touchMove', b);
  await touch('touchEnd');
  expect(await hasRuler(page)).toBe(true);
  await page.screenshot({ path: info.outputPath('regua.png') });
  await quick(page).getByRole('button', { name: 'Limpar' }).tap();
  expect(await hasRuler(page)).toBe(false);
});

test('apontar: o toque marca o ponto na tela do mestre e na dos jogadores, sem usar a ferramenta', async ({ page, context }, info) => {
  await open(page);
  const player = await context.newPage();
  await player.goto('/?jogador');
  await expect(player.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.bringToFront();

  await bar(page).getByRole('button', { name: 'Névoa' }).tap();
  await bar(page).getByRole('button', { name: 'Apontar' }).tap();
  await expect(bar(page).getByRole('button', { name: 'Apontar' })).toHaveAttribute('aria-pressed', 'true');
  await expect(bar(page).getByRole('button', { name: 'Névoa' })).toHaveAttribute('aria-pressed', 'false');
  const p = await at(page, 30, 20);
  await page.touchscreen.tap(p.x, p.y);
  expect(await pings(page)).toBe(1);
  await expect.poll(() => pings(player)).toBe(1);
  expect(await undoLabel(page)).toBeNull();
  await page.screenshot({ path: info.outputPath('apontar.png') });

  // Escolher outra ferramenta desliga o apontar.
  await bar(page).getByRole('button', { name: 'Selecionar' }).tap();
  await expect(bar(page).getByRole('button', { name: 'Apontar' })).toHaveAttribute('aria-pressed', 'false');
});

test('o aviso do cartão não cobre a barra: Régua e Apontar seguem visíveis e tocáveis', async ({ page }, info) => {
  // O aviso some em 2,5 s: aqui ele fica, para os toques não disputarem com o relógio
  // numa máquina ocupada.
  await page.addInitScript(() => {
    const original = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => original(fn, ms === 2500 ? 600_000 : ms, ...args)) as typeof window.setTimeout;
  });
  await open(page);
  await liveAction(page, 'Cartão de revelação');
  const dialog = page.getByRole('dialog', { name: 'Cartão de revelação' });
  await dialog.getByLabel('Texto').fill('Encontrem-me na adega.');
  await dialog.getByRole('button', { name: 'Mostrar aos jogadores' }).tap();
  const notice = page.getByTestId('notice');
  await expect(notice).toContainText('Cartão na tela');
  const n = (await notice.boundingBox())!;
  for (const [name, target] of [
    ['Régua', bar(page).getByRole('button', { name: 'Régua', exact: true })],
    ['Apontar', bar(page).getByRole('button', { name: 'Apontar', exact: true })],
    ['ajustes rápidos', quick(page)],
    ['faixa do cartão', page.getByTestId('card-banner')],
  ] as const) {
    const b = (await target.boundingBox())!;
    const apart = n.x + n.width <= b.x || b.x + b.width <= n.x || n.y + n.height <= b.y || b.y + b.height <= n.y;
    expect(apart, `aviso por cima de ${name}`).toBe(true);
  }
  await page.screenshot({ path: info.outputPath('aviso-cartao.png') });
  await bar(page).getByRole('button', { name: 'Régua' }).tap();
  expect((await state(page)).tool).toBe('ruler');
  await bar(page).getByRole('button', { name: 'Apontar' }).tap({ timeout: 5000 });
  await bar(page).getByRole('button', { name: 'Régua' }).tap({ timeout: 5000 });
  await quick(page).getByRole('button', { name: 'Círculo' }).tap({ timeout: 5000 });
  expect((await state(page)).rulerShape).toBe('circle');
  await expect(notice).toBeVisible();
});

test('iniciativa e menu Mais: painéis, todas as ferramentas e sair do modo', async ({ page }, info) => {
  await open(page);
  await bar(page).getByRole('button', { name: 'Iniciativa' }).tap();
  await expect(page.getByRole('tab', { name: 'Iniciativa' })).toHaveAttribute('aria-selected', 'true');
  await bar(page).getByRole('button', { name: 'Iniciativa' }).tap();
  await expect(page.getByRole('tab', { name: 'Iniciativa' })).toBeHidden();

  await bar(page).getByRole('button', { name: 'Mais' }).tap();
  await expect(page.getByRole('button', { name: 'Camadas' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('mais.png') });
  await page.getByRole('radio', { name: 'Token', exact: true }).tap();
  expect((await state(page)).tool).toBe('token');
  await expect(quick(page)).toContainText('Token');

  await bar(page).getByRole('button', { name: 'Mais' }).tap();
  await page.getByRole('button', { name: 'Sair do modo tablet' }).tap();
  await expect(bar(page)).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Ferramentas' })).toBeVisible();
  // A escolha fica guardada, e dá para voltar pelo menu Mesa ao vivo.
  await page.reload();
  await expect(bar(page)).toBeHidden();
  await page.getByRole('button', { name: /^Mesa ao vivo/ }).click();
  await page.getByRole('menuitem', { name: 'Ligar modo tablet' }).click();
  await expect(bar(page)).toBeVisible();
});

test.describe('com mouse', () => {
  test.use({ hasTouch: false });
  test('nada muda até ligar o modo', async ({ page }) => {
    await open(page);
    await expect(bar(page)).toHaveCount(0);
    await page.getByRole('button', { name: /^Mesa ao vivo/ }).click();
    await page.getByRole('menuitem', { name: 'Ligar modo tablet' }).click();
    await expect(bar(page)).toBeVisible();
  });
});
