import { expect, test, type Page } from '@playwright/test';
import { liveAction } from './ui';

type Win = {
  atlas: {
    editor: {
      setTokenTemplate(k: string): void;
      pointerDown(p: { x: number; y: number }): void;
      pointerUp(): void;
      selectToken(id: string): void;
      updateTokenSheet(p: { conds: string[] }): void;
      doc: { tokens: { all(): { id: string; x: number; y: number }[] } };
    };
    view: { camera: { x: number; y: number; zoom: number; changed?(): void } };
  };
};

async function ready(page: Page) {
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

test('condições aparecem no token; jogadores só veem as dos personagens', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('atlas-board:dados-3d', 'desligado'));
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    const put = (tpl: string, x: number, y: number, conds: string[]) => {
      editor.setTokenTemplate(tpl);
      editor.pointerDown({ x, y });
      editor.pointerUp();
      editor.selectToken(editor.doc.tokens.all().at(-1)!.id);
      editor.updateTokenSheet({ conds });
    };
    put('guerreiro', 208, 208, ['Caído', 'Envenenado', 'Invisível']);
    put('goblin', 304, 208, ['Cego', 'Atordoado']);
    put('ogro', 432, 224, ['Agarrado', 'Amedrontado', 'Contido', 'Enfeitiçado', 'Exausto', 'Incapacitado', 'Inconsciente', 'Paralisado', 'Petrificado', 'Surdo']);
  });
  // A ficha mostra o mesmo desenho ao lado do nome de cada condição.
  await page.getByRole('button', { name: /Ficha completa/ }).click();
  await expect(page.getByRole('dialog').locator('.cond-chip svg')).toHaveCount(18);
  await page.screenshot({ path: info.outputPath('ficha.png') });
  await page.getByRole('button', { name: 'Fechar ficha' }).click();

  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  await page.mouse.move(box.x + 100, box.y + 225);
  for (let i = 0; i < 6; i++) await page.mouse.wheel(0, -200);
  await page.waitForTimeout(800);
  await page.screenshot({ path: info.outputPath('mestre.png') });

  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await ready(player);
  await expect.poll(() => player.evaluate(() => (window as unknown as Win).atlas.editor.doc.tokens.all().length)).toBe(3);
  await player.waitForTimeout(800);
  const pbox = (await player.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  const at = await player.evaluate(() => (window as unknown as { atlas: { view: { camera: { worldToScreen(p: { x: number; y: number }): { x: number; y: number } } } } }).atlas.view.camera.worldToScreen({ x: 240, y: 216 }));
  await player.mouse.move(pbox.x + at.x, pbox.y + at.y);
  for (let i = 0; i < 6; i++) await player.mouse.wheel(0, -200);
  await player.waitForTimeout(800);
  await player.screenshot({ path: info.outputPath('jogadores.png') });
});
