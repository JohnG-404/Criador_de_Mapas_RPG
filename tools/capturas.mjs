// Refaz as imagens do README (docs/imagens) usando o app de verdade com o mapa de exemplo.
//
//   npm run build
//   npx vite preview --port 4180          (em outro terminal)
//   pip install -r tools/requirements.txt
//   node tools/capturas.mjs
//
// As capturas saem do Playwright; o Pillow só reduz, comprime e junta os quadros do GIF.
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_APP = process.env.ATLAS_URL ?? 'http://localhost:4180/';
const PYTHON = process.env.PYTHON ?? (process.platform === 'win32' ? 'python' : 'python3');
const CELL = 32;
const tmp = mkdtempSync(join(tmpdir(), 'atlas-capturas-'));
const browser = await chromium.launch();

async function openExample(viewport, deviceScaleFactor) {
  const context = await browser.newContext({ viewport, deviceScaleFactor, locale: 'pt-BR' });
  const page = await context.newPage();
  await page.goto(URL_APP);
  await page.waitForSelector('canvas[data-testid="map-canvas"][data-ready="true"]');
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByRole('menuitem', { name: 'Abrir mapa de exemplo' }).click();
  await page.getByRole('button', { name: 'Abrir exemplo' }).click();
  await page.getByTestId('notice').waitFor({ state: 'visible' });
  await page.getByTestId('notice').waitFor({ state: 'detached' });
  return { context, page };
}

/** Posição na tela do centro de uma célula do mapa. */
async function cell(page, col, row) {
  const box = await page.locator('canvas[data-testid="map-canvas"]').boundingBox();
  const p = await page.evaluate(([x, y]) => window.atlas.view.camera.worldToScreen({ x, y }), [(col + 0.5) * CELL, (row + 0.5) * CELL]);
  return { x: box.x + p.x, y: box.y + p.y };
}

/** Arrasta com o mouse de uma célula a outra. */
async function drag(page, from, to) {
  const a = await cell(page, ...from), b = await cell(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
}

/** Aproxima a câmera com a roda do mouse em cima de uma célula. */
async function zoomAt(page, col, row, amount) {
  const p = await cell(page, col, row);
  await page.mouse.move(p.x, p.y);
  await page.mouse.wheel(0, -amount);
  await page.waitForTimeout(300);
}

async function open3d(page) {
  await page.getByRole('button', { name: 'Ver em 3D' }).click();
  await page.waitForSelector('canvas[data-testid="map-3d"][data-ready="true"]', { timeout: 60_000 });
  await page.waitForTimeout(1500);
}

const shot = (page, name) => page.screenshot({ path: join(tmp, `${name}.png`) });

// ---- capturas paradas
{
  const { context, page } = await openExample({ width: 1440, height: 860 }, 2);

  // Janela dos jogadores: outra página do mesmo navegador, como no app.
  const popup = page.waitForEvent('popup');
  await page.getByRole('button', { name: /^Mesa ao vivo/ }).click();
  await page.getByRole('menuitem', { name: 'Janela dos jogadores', exact: true }).click();
  const player = await popup;
  await player.setViewportSize({ width: 1440, height: 860 });
  await player.waitForSelector('canvas[data-testid="map-canvas"][data-ready="true"]');

  // O grupo entra na estalagem: a névoa abre com a visão dos personagens.
  await page.bringToFront();
  await page.keyboard.press('v');
  await drag(page, [13, 15], [13, 12]);
  await drag(page, [14, 16], [15, 12]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('n');
  await page.waitForTimeout(500);
  await shot(page, 'nevoa');
  await player.bringToFront();
  await player.waitForTimeout(1500);
  await shot(player, 'jogadores');

  // Editor: mapa revelado, personagem selecionado e a iniciativa aberta.
  await page.bringToFront();
  await page.getByRole('button', { name: 'Revelar tudo' }).click();
  await page.keyboard.press('v');
  const hero = await cell(page, 13, 12);
  await page.mouse.click(hero.x, hero.y);
  await page.getByRole('tab', { name: 'Iniciativa' }).click();
  await page.waitForTimeout(500);
  await shot(page, 'editor-2d');

  await open3d(page);
  await shot(page, 'vista-3d');
  await context.close();
}

// ---- GIF: personagem entra, a névoa abre, e o mesmo mapa aparece em 3D
{
  const { context, page } = await openExample({ width: 1120, height: 680 }, 1);
  let n = 0;
  const frame = async (repeat = 1) => {
    for (let i = 0; i < repeat; i++) await shot(page, `quadro-${String(n++).padStart(3, '0')}`);
  };
  // Sem os painéis laterais, para o mapa ocupar o quadro.
  await page.keyboard.press('Control+[');
  await page.keyboard.press('Control+]');
  // O desenho 2D só acompanha a largura nova quando a janela muda de tamanho.
  await page.setViewportSize({ width: 1120, height: 682 });
  await page.waitForTimeout(500);
  await page.keyboard.press('v');
  await page.keyboard.press('0');
  await page.waitForTimeout(300);
  await zoomAt(page, 15, 12, 220);
  await frame(3);
  const path = [[13, 15], [13, 14], [13, 13], [13, 12], [14, 11], [15, 11], [16, 11]];
  for (let i = 1; i < path.length; i++) {
    await drag(page, path[i - 1], path[i]);
    await page.waitForTimeout(250);
    await frame(2);
  }
  // Abre a porta do quarto: a visão entra junto.
  const door = await cell(page, 17.5, 11);
  await page.keyboard.press('Escape');
  await page.mouse.click(door.x, door.y);
  await page.waitForTimeout(300);
  await frame(5);
  await open3d(page);
  const box = await page.locator('canvas[data-testid="map-3d"]').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  await frame(3);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let i = 1; i <= 14; i++) {
    await page.mouse.move(cx - i * 14, cy);
    await page.waitForTimeout(120);
    await frame();
  }
  await page.mouse.up();
  await frame(3);
  await context.close();
}
await browser.close();

execFileSync(PYTHON, [fileURLToPath(new URL('./montar_capturas.py', import.meta.url)), tmp], { stdio: 'inherit' });
rmSync(tmp, { recursive: true, force: true });
