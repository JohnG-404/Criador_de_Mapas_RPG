import { expect, test, type Page } from '@playwright/test';
import { enterRoom, fileAction, liveAction } from './ui';

type P = { x: number; y: number };
type Win = {
  atlas: {
    editor: {
      doc: { id: string; background: string | null; options: { name: string }; assets: { get(id: string): { data: string } | undefined }; walls: { all(): { id: string; kind: string; open?: boolean; a: P; b: P }[] }; tokens: { size: number } };
      maps: unknown[];
      setTool(t: string): void;
      setTerrain(id: number): void;
      pointerDown(p: P): void;
      pointerUp(): void;
      showMapToPlayers(): void;
      history: { undo(): void };
    };
    view: { renderRegion(f: { x: number; y: number; width: number; height: number }, s: number, o: { grid: boolean; tokens: boolean }): HTMLCanvasElement };
  };
};

/** Masmorra de 24×16 desenhada como o Dungeondraft exporta: imagem com as paredes pintadas e os dados à parte. */
async function dungeon(page: Page, over: Record<string, unknown> = {}) {
  const image = await page.evaluate(() => {
    const ppg = 100;
    const c = document.createElement('canvas');
    c.width = 24 * ppg; c.height = 16 * ppg;
    const g = c.getContext('2d')!;
    g.scale(ppg, ppg);
    g.fillStyle = '#2a2622'; g.fillRect(0, 0, 24, 16);
    const floor = (color: string, draw: () => void) => {
      g.beginPath(); draw(); g.fillStyle = color; g.fill();
      g.save(); g.clip();
      for (let y = 0; y < 16; y++) for (let x = 0; x < 24; x++) {
        g.fillStyle = `rgba(${(x * 7 + y * 13) % 5 > 2 ? '255,240,210' : '0,0,0'},${0.04 + ((x * 31 + y * 17) % 7) / 90})`;
        g.fillRect(x + 0.03, y + 0.03, 0.94, 0.94);
      }
      g.restore();
      g.lineWidth = 0.3; g.strokeStyle = '#15110e'; g.stroke();
      g.lineWidth = 0.18; g.strokeStyle = '#8d8577'; g.stroke();
    };
    floor('#8a7a63', () => g.rect(2, 2, 8, 6));
    floor('#77706a', () => g.arc(17, 8, 5, 0, Math.PI * 2));
    floor('#8a7a63', () => g.rect(10, 4, 2.6, 2));
    g.fillStyle = '#7a5230'; g.fillRect(9.9, 4.5, 0.2, 1);
    g.fillStyle = '#5c3b20'; g.fillRect(4, 4, 3, 1.5);
    return c.toDataURL('image/png').split(',')[1];
  });
  const circle = Array.from({ length: 181 }, (_, i) => {
    const a = Math.PI + 0.42 + (i / 180) * (Math.PI * 2 - 0.84);
    return { x: 17 + 5 * Math.cos(a), y: 8 + 5 * Math.sin(a) };
  });
  const file = {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 24, y: 16 }, pixels_per_grid: 100 },
    line_of_sight: [
      [{ x: 10, y: 4 }, { x: 10, y: 2 }, { x: 2, y: 2 }, { x: 2, y: 8 }, { x: 10, y: 8 }, { x: 10, y: 6 }],
      [{ x: 10, y: 4 }, { x: 10, y: 4.5 }], [{ x: 10, y: 5.5 }, { x: 10, y: 6 }],
      [{ x: 10, y: 4 }, { x: 13, y: 4 }], [{ x: 10, y: 6 }, { x: 12.4, y: 6 }],
      circle,
    ],
    objects_line_of_sight: [],
    portals: [{ position: { x: 10, y: 5 }, bounds: [{ x: 10, y: 4.5 }, { x: 10, y: 5.5 }], rotation: 1.57, closed: true, freestanding: false }],
    environment: { baked_lighting: false, ambient_light: 'ff10121c' },
    lights: [
      { position: { x: 3, y: 3 }, range: 6, intensity: 1, color: 'ffffb46b', shadows: true },
      { position: { x: 17, y: 8 }, range: 5, intensity: 1, color: 'ff8dffb0', shadows: true },
    ],
    image,
    ...over,
  };
  return { name: 'Cripta do Rei.dd2vtt', mimeType: 'application/octet-stream', buffer: Buffer.from(JSON.stringify(file)) };
}

async function ready(page: Page) {
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

/** Cor do mapa (sem luz) no centro de uma célula. */
const colorAt = (page: Page, col: number, row: number) => page.evaluate(([col, row]) => {
  const { view } = (window as unknown as Win).atlas;
  const c = view.renderRegion({ x: col * 32, y: row * 32, width: 32, height: 32 }, 1, { grid: false, tokens: false });
  const out = document.createElement('canvas');
  out.width = out.height = 1;
  const g = out.getContext('2d')!;
  g.drawImage(c, 0, 0, 1, 1);
  return [...g.getImageData(0, 0, 1, 1).data.slice(0, 3)];
}, [col, row]);
const isBrown = ([r, g, b]: number[]) => r > 80 && r > b + 15 && r > g + 5;

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true;
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  });
});

test('importa um mapa do Dungeondraft com imagem, paredes, porta e luzes', async ({ page }, info) => {
  await page.goto('/');
  await ready(page);
  const chooser = page.waitForEvent('filechooser');
  await fileAction(page, 'Importar mapa pronto');
  await (await chooser).setFiles(await dungeon(page));
  await expect(page.getByTestId('notice')).toContainText('Importado: Cripta do Rei');
  await expect(page.getByTestId('notice')).toContainText('1 porta e 2 luzes');
  await expect(page.getByTestId('map-info')).toContainText('Cripta do Rei · 24×16');
  await expect.poll(async () => isBrown(await colorAt(page, 7, 6))).toBe(true);
  await page.waitForTimeout(300);
  await page.screenshot({ path: info.outputPath('mestre.png') });

  // Clicar na porta abre, como numa porta desenhada no app.
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTool('select');
    editor.pointerDown({ x: 320, y: 160 }); editor.pointerUp();
  });
  expect(await page.evaluate(() => (window as unknown as Win).atlas.editor.doc.walls.all().find((w) => w.kind === 'door')!.open)).toBe(true);

  // O que for pintado cobre a imagem, e desfazer traz a imagem de volta.
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTerrain(3);
    editor.pointerDown({ x: 7 * 32 + 16, y: 6 * 32 + 16 }); editor.pointerUp();
  });
  expect(isBrown(await colorAt(page, 7, 6))).toBe(false);
  await page.keyboard.press('Control+z');
  expect(isBrown(await colorAt(page, 7, 6))).toBe(true);

  // O fundo não aparece entre as imagens da paleta de objetos.
  await page.keyboard.press('o');
  await expect(page.getByRole('radio', { name: 'Ponto de luz' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Minhas imagens' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Ver em 3D' }).click();
  await expect(page.getByTestId('map-3d')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: info.outputPath('vista-3d.png') });
  await page.getByRole('button', { name: 'Ver em 3D' }).click();

  // Continua lá depois de recarregar.
  await expect(page.getByTestId('save-state')).toContainText('Salvo há', { timeout: 10_000 });
  await page.reload();
  await ready(page);
  await expect(page.getByTestId('map-info')).toContainText('Cripta do Rei');
  await expect.poll(async () => isBrown(await colorAt(page, 7, 6))).toBe(true);
});

test('importar com um mapa em andamento acrescenta à campanha', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTool('token');
    editor.pointerDown({ x: 100, y: 100 }); editor.pointerUp();
  });
  // Pelo Abrir também funciona.
  await page.getByTestId('open-file').setInputFiles(await dungeon(page));
  await expect(page.getByTestId('notice')).toContainText('Importado');
  expect(await page.evaluate(() => (window as unknown as Win).atlas.editor.maps.length)).toBe(2);
});

test('arquivo estragado mostra o motivo e mantém o mapa', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  const bad = async (over: Record<string, unknown>, text: string) => {
    await page.getByTestId('import-map').setInputFiles(await dungeon(page, over));
    await expect(page.getByTestId('notice')).toContainText(text);
  };
  await bad({ image: '' }, 'não tem a imagem');
  // Cabeçalho certo, conteúdo cortado.
  await bad({ image: Buffer.from('89504e470d0a1a0a0000000d49484452000000640000006408020000000000000000', 'hex').toString('base64') }, 'Não foi possível ler a imagem');
  await bad({ resolution: null }, 'não é um mapa Universal VTT');
  await expect(page.getByTestId('map-info')).toContainText('Mapa sem título');
});

test('sala online: o jogador recebe a imagem uma vez e não vê as marcas do mestre', async ({ context }, info) => {
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.getByTestId('import-map').setInputFiles(await dungeon(gm));
  await expect(gm.getByTestId('notice')).toContainText('Importado');
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();
  const player = await context.newPage();
  await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await ready(player);
  await enterRoom(gm, player, 'Ana');
  const image = (p: Page) => p.evaluate(() => {
    const { doc } = (window as unknown as Win).atlas.editor;
    return doc.background ? doc.assets.get(doc.background)?.data ?? null : null;
  });
  const sent = await image(gm);
  expect(sent).toMatch(/^data:image\/webp/);
  await expect.poll(() => image(player), { timeout: 15_000 }).toBe(sent);
  await expect.poll(async () => isBrown(await colorAt(player, 7, 6))).toBe(true);

  await gm.getByRole('button', { name: 'Fechar' }).click();
  await gm.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTool('token');
    editor.pointerDown({ x: 5 * 32, y: 6 * 32 }); editor.pointerUp();
  });
  await expect.poll(() => player.evaluate(() => (window as unknown as Win).atlas.editor.doc.tokens.size)).toBe(1);
  expect(await image(player)).toBe(sent);
  await player.waitForTimeout(500);
  await player.screenshot({ path: info.outputPath('jogador.png') });
});
