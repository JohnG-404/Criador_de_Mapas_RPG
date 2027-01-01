import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { enterRoom } from './ui';

/* Celular em pé e deitado, com toque: as telas cabem, o dedo acerta os botões e o mapa não some. */

type Atlas = { atlas: {
  view: { camera: { viewWidth: number; viewHeight: number; worldToScreen(p: { x: number; y: number }): { x: number; y: number } } };
  editor: { doc: { options: { name: string }; terrain: { get(c: number, r: number): number } } };
} };

const SIZES = [[360, 800], [390, 844], [800, 360], [844, 390]] as const;

test.use({ hasTouch: true, isMobile: true });

const canvas = (p: Page) => p.locator('canvas[data-testid="map-canvas"]');
const ready = (p: Page) => expect(canvas(p)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });

/** Alvos à vista menores que 44 px (conta o rótulo que envolve a caixinha). */
const smallTargets = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  for (const el of document.querySelectorAll<HTMLElement>('button, select, summary, input:not([type=hidden]), [role=tab], [role=menuitem]')) {
    const r = el.getBoundingClientRect();
    const hit = r.width ? document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) : null;
    if (!hit || !(el === hit || el.contains(hit))) continue;
    if ((el.closest('label')?.getBoundingClientRect().height ?? 0) >= 43.5) continue;
    if (r.width < 43.5 || r.height < 43.5) out.push(`${el.getAttribute('aria-label') ?? el.textContent} ${Math.round(r.width)}×${Math.round(r.height)}`);
  }
  return out;
});

async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await smallTargets(page)).toEqual([]);
}

/** O painel fica ao lado ou abaixo do mapa, sem passar por cima, e sobra mapa. */
async function beside(page: Page, panel: string) {
  // O mapa se redimensiona um instante depois de o painel abrir.
  await expect(async () => {
    const a = (await canvas(page).boundingBox())!;
    const b = (await page.locator(panel).boundingBox())!;
    const overlapX = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
    const overlapY = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
    expect(Math.min(overlapX, overlapY)).toBeLessThanOrEqual(1);
    expect(a.width).toBeGreaterThan(200);
    expect(a.height).toBeGreaterThan(200);
  }).toPass({ timeout: 5000 });
}

async function inScreen(page: Page, name: string) {
  const b = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
  const v = page.viewportSize()!;
  expect(b.x).toBeGreaterThanOrEqual(0);
  expect(b.x + b.width).toBeLessThanOrEqual(v.width);
  expect(b.y + b.height).toBeLessThanOrEqual(v.height);
}

/** Item do menu: no celular em pé tudo fica no botão Menu; deitado, na barra de cima. */
async function menu(page: Page, from: 'Arquivo' | 'Mesa ao vivo', item: string) {
  const phone = page.viewportSize()!.width < 760;
  await page.getByRole('button', phone ? { name: 'Menu', exact: true } : { name: new RegExp(`^${from}`) }).tap();
  await page.getByRole('menuitem', { name: item, exact: true }).tap();
}

for (const [width, height] of SIZES) {
  test.describe(`${width}×${height}`, () => {
    test.use({ viewport: { width, height } });
    const phone = width < 760;

    test('criar, desenhar com o dedo, salvar e abrir um mapa', async ({ page }, info) => {
      await page.goto('/');
      await ready(page);
      await fits(page);

      await menu(page, 'Arquivo', 'Novo mapa');
      await inScreen(page, 'Criar mapa');
      await page.getByRole('dialog').getByLabel('Nome').fill('Cripta');
      await page.getByRole('button', { name: 'Criar mapa' }).tap();

      // Ferramentas, opções e campanha abrem ao lado do mapa e fecham.
      await page.getByRole('button', { name: phone ? /^Ferramenta:/ : /^Mais/ }).tap();
      await beside(page, '.rail');
      await fits(page);
      await page.locator('.rail').getByRole('radio', { name: 'Pincel' }).tap();
      await page.getByRole('button', { name: phone ? 'Opções' : 'Ajustes da ferramenta', exact: true }).tap();
      await beside(page, '.options');
      await fits(page);
      await page.getByRole('radio', { name: 'Água' }).tap();
      if (phone) await page.getByRole('button', { name: 'Opções', exact: true }).tap();
      else await page.getByRole('button', { name: 'Recolher opções da ferramenta' }).tap();
      await expect(page.locator('.options')).toBeHidden();

      // Um dedo pinta a célula do meio da tela.
      // O mapa muda de tamanho um instante depois de o painel fechar: mirar antes disso erra a célula.
      // A comparação é com o espaço do mapa (.stage): o canvas e a câmera mudam depois dele.
      await expect.poll(() => page.evaluate(() => {
        const { camera } = (window as unknown as Atlas).atlas.view;
        const stage = document.querySelector('main.stage')!;
        return Math.max(Math.abs(camera.viewWidth - stage.clientWidth), Math.abs(camera.viewHeight - stage.clientHeight));
      })).toBeLessThanOrEqual(1);
      const box = (await canvas(page).boundingBox())!;
      const s = await page.evaluate(() => (window as unknown as Atlas).atlas.view.camera.worldToScreen({ x: 30.5 * 32, y: 20.5 * 32 }));
      await page.touchscreen.tap(box.x + s.x, box.y + s.y);
      const painted = () => page.evaluate(() => (window as unknown as Atlas).atlas.editor.doc.terrain.get(30, 20));
      await expect.poll(painted).toBe(3);

      // Sem a janela de salvar do sistema, o arquivo sai como download (como no celular).
      await page.evaluate(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
      const download = page.waitForEvent('download');
      await menu(page, 'Arquivo', 'Salvar');
      const file = info.outputPath('cripta.rpgmap');
      await (await download).saveAs(file);

      await menu(page, 'Arquivo', 'Novo mapa');
      await page.getByRole('button', { name: 'Criar mapa' }).tap();
      await expect.poll(painted).not.toBe(3);
      await page.getByTestId('open-file').setInputFiles({ name: 'cripta.rpgmap', mimeType: 'application/json', buffer: await readFile(file) });
      await expect.poll(painted).toBe(3);
      expect(await page.evaluate(() => (window as unknown as Atlas).atlas.editor.doc.options.name)).toBe('Cripta');

      await page.getByRole('button', { name: phone ? /^Campanha/ : /^Iniciativa/ }).tap();
      await beside(page, '.side');
      await fits(page);
    });

    test('mestre abre a sala e o jogador entra sem o painel cobrir o mapa', async ({ context, page }) => {
      await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
      await page.goto('/');
      await ready(page);
      await menu(page, 'Mesa ao vivo', 'Sala online');
      await page.getByRole('button', { name: 'Abrir sala' }).tap();
      const link = await page.getByTestId('room-link').inputValue();
      for (const name of ['Encerrar sala', 'Copiar link', 'Fechar']) await inScreen(page, name);
      await fits(page);
      // Com a barra do navegador a tela encolhe: a janela rola e os botões continuam à vista.
      await page.setViewportSize({ width, height: Math.min(height, 640) });
      for (const name of ['Encerrar sala', 'Copiar link', 'Fechar']) await inScreen(page, name);
      await page.setViewportSize({ width, height });

      const player = await context.newPage();
      await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
      await ready(player);
      await enterRoom(page, player, 'Ana');
      await expect(player.getByTestId('table-dock')).toBeVisible();
      await beside(player, '.table-dock');
      await fits(player);
      await player.getByRole('tab', { name: 'Dados' }).tap();
      await fits(player);
      await player.getByRole('button', { name: 'Fechar painel da mesa' }).tap();
      await fits(player);
    });
  });
}
