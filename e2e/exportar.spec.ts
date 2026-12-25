import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { fileAction } from './ui';

type Item = Record<string, unknown> & { id: string };
type Layer = { put(id: string, v: Item): void; emit(): void };
type W = {
  atlas: {
    editor: {
      doc: { tokens: Layer; notes: Layer; labels: Layer; fog: { set(c: number, r: number, v: number): void; flush(): void } };
      selectCells(a: { col: number; row: number }, b: { col: number; row: number }): void;
    };
  };
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
});

/** Tudo coberto, menos as células 10 a 19 × 10 a 19. Um herói e um goblin à vista, um orc na névoa. */
async function scene(page: Page) {
  await page.evaluate(() => {
    const { doc } = (window as unknown as W).atlas.editor;
    for (let r = 0; r < 40; r++) for (let c = 0; c < 60; c++) doc.fog.set(c, r, c >= 10 && c < 20 && r >= 10 && r < 20 ? 0 : 1);
    doc.fog.flush();
    const token = (id: string, col: number, row: number, pc: boolean) => doc.tokens.put(id, { id, name: '', color: '#ff00ff', size: 1, x: col * 32 + 16, y: row * 32 + 16, pc });
    token('heroi', 12, 12, true);
    token('goblin', 15, 15, false);
    token('orc', 30, 30, false);
    doc.notes.put('n', { id: 'n', x: 17 * 32 + 16, y: 12 * 32 + 16, text: 'Armadilha' });
    doc.tokens.emit();
    doc.notes.emit();
  });
}

async function download(page: Page) {
  const wait = page.waitForEvent('download');
  await page.getByRole('dialog').getByRole('button', { name: 'Exportar' }).click();
  const file = await wait;
  return { name: file.suggestedFilename(), buf: readFileSync((await file.path())!) };
}

/** Lê pixels da imagem no navegador; os pontos vêm em fração do tamanho. */
async function pixels(page: Page, buf: Buffer, mime: string, points: [number, number][]) {
  return page.evaluate(async ([b64, mime, points]) => {
    const img = new Image();
    img.src = `data:${mime};base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return { width: img.width, height: img.height, at: points.map(([x, y]) => [...g.getImageData(Math.min(img.width - 1, Math.floor(x * img.width)), Math.min(img.height - 1, Math.floor(y * img.height)), 1, 1).data]) };
  }, [buf.toString('base64'), mime, points] as const);
}

const FOG = [12, 14, 19, 255];
const isMagenta = ([r, g, b]: number[]) => r > 180 && g < 90 && b > 180;

test('versão para os jogadores: névoa opaca, sem notas nem inimigos escondidos', async ({ page }) => {
  await scene(page);
  await fileAction(page, 'Exportar');
  const full = await download(page);
  expect(full.name).toBe('mapa-sem-titulo.png');
  // Ponto do token um pouco fora do centro (o centro pode ter a letra).
  const at = (col: number, row: number, dx = 0.5, dy = 0.75): [number, number] => [(col + dx) / 60, (row + dy) / 40];
  const points = [at(30, 30), at(12, 12), at(15, 15), at(17, 12, 0.5, 0.6), at(17, 17)];
  const gm = await pixels(page, full.buf, 'image/png', points);
  expect(isMagenta(gm.at[0])).toBe(true);

  await fileAction(page, 'Exportar');
  await page.getByLabel('Para os jogadores').check();
  await expect(page.getByRole('dialog')).not.toContainText('não tem névoa');
  const out = await download(page);
  expect(out.name).toBe('mapa-sem-titulo-jogadores.png');
  const pl = await pixels(page, out.buf, 'image/png', [...points, [0, 0], [0.999, 0.999]]);
  expect(pl.at[0]).toEqual(FOG);
  expect(pl.at[5]).toEqual(FOG);
  expect(pl.at[6]).toEqual(FOG);
  expect(isMagenta(pl.at[1])).toBe(true);
  expect(isMagenta(pl.at[2])).toBe(true);
  // Fora da névoa, o chão é o mesmo da versão completa, e a nota não aparece em nenhuma.
  expect(pl.at[3]).toEqual(gm.at[3]);
  expect(pl.at[4]).toEqual(gm.at[4]);

  await fileAction(page, 'Exportar');
  await page.getByLabel('Para os jogadores').check();
  await page.getByLabel('Incluir os tokens que eles veem').uncheck();
  const bare = await pixels(page, (await download(page)).buf, 'image/png', points);
  expect(isMagenta(bare.at[1])).toBe(false);
});

test('trecho todo na névoa não deixa ver nada pelas bordas do corte', async ({ page }) => {
  await scene(page);
  await page.evaluate(() => (window as unknown as W).atlas.editor.selectCells({ col: 26, row: 26 }, { col: 33, row: 33 }));
  await fileAction(page, 'Exportar');
  await page.getByLabel('Para os jogadores').check();
  await page.getByLabel('Área a exportar').selectOption('selection');
  const { name, buf } = await download(page);
  expect(name).toBe('mapa-sem-titulo-area-jogadores.png');
  const distinct = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return [...new Set(new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer))].length;
  }, buf.toString('base64'));
  expect(distinct).toBe(1);
});

test('exporta só a seleção, em WebP e JPEG menores que o PNG', async ({ page }) => {
  await page.evaluate(() => (window as unknown as W).atlas.editor.selectCells({ col: 5, row: 5 }, { col: 14, row: 10 }));
  const sizes: Record<string, number> = {};
  for (const [format, mime, ext] of [['png', 'image/png', 'png'], ['webp', 'image/webp', 'webp'], ['jpeg', 'image/jpeg', 'jpg']]) {
    await fileAction(page, 'Exportar');
    await page.getByLabel('Área a exportar').selectOption('selection');
    await page.getByLabel('Formato da imagem').selectOption(format);
    await expect(page.getByRole('dialog')).toContainText('1280 × 768 pixels');
    const { name, buf } = await download(page);
    expect(name).toBe(`mapa-sem-titulo-area.${ext}`);
    expect(await pixels(page, buf, mime, [])).toMatchObject({ width: 1280, height: 768 });
    sizes[format] = buf.length;
  }
  expect(sizes.webp).toBeLessThan(sizes.png / 2);
  expect(sizes.jpeg).toBeLessThan(sizes.png / 2);
});

test('PDF de um trecho diz as colunas e linhas do mapa inteiro', async ({ page }) => {
  await page.evaluate(() => (window as unknown as W).atlas.editor.selectCells({ col: 20, row: 10 }, { col: 25, row: 17 }));
  await fileAction(page, 'Exportar');
  await page.getByLabel('PDF para imprimir').check();
  await page.getByLabel('Área a exportar').selectOption('selection');
  await expect(page.getByRole('dialog')).toContainText('1 folha A4');
  const { name, buf } = await download(page);
  expect(name).toBe('mapa-sem-titulo-area.pdf');
  expect(buf.toString('latin1')).toContain('colunas 21 a 26, linhas 11 a 18');
});

test('depois de exportar para os jogadores, a tela do mestre volta como estava', async ({ page }) => {
  await scene(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  const canvas = page.locator('canvas[data-testid="map-canvas"]');
  const shot = async () => { await page.waitForTimeout(400); return canvas.screenshot(); };
  await page.mouse.move(2, 2);
  const before = await shot();
  await fileAction(page, 'Exportar');
  await page.getByLabel('Para os jogadores').check();
  await download(page);
  await expect(page.getByTestId('notice')).toContainText('Imagem exportada');
  await expect(page.getByTestId('notice')).toHaveCount(0, { timeout: 15_000 });
  await page.mouse.move(2, 2);
  expect((await shot()).equals(before)).toBe(true);
});

test('mapa escuro: a versão dos jogadores traz a escuridão, mesmo com a camada oculta na tela do mestre', async ({ page }) => {
  await scene(page);
  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: { editor: { doc: { ambient: { set(a: string): void }; initiative: { set(i: unknown): void } }; setLayer(id: string, p: { visible: boolean }): void } } }).atlas;
    editor.doc.ambient.set('escuro');
    // O olho das camadas vale só para a tela do mestre.
    editor.setLayer('tokens', { visible: false });
    editor.doc.initiative.set({ entries: [{ id: 'orc', value: 20 }, { id: 'heroi', value: 10 }], turn: 0, round: 1 });
  });
  await fileAction(page, 'Exportar');
  await page.getByLabel('Para os jogadores').check();
  await expect(page.getByLabel('Incluir luz e escuridão')).toHaveCount(0);
  const { buf } = await download(page);
  const at = (col: number, row: number, dy = 0.75): [number, number] => [(col + 0.5) / 60, (row + dy) / 40];
  const px = await pixels(page, buf, 'image/png', [at(30, 30), at(30, 31, 0.05), at(12, 12), at(15, 15), at(18, 18)]);
  expect(px.at[0]).toEqual(FOG);
  expect(px.at[1]).toEqual(FOG);
  // O herói se acha no escuro; o goblin e o chão longe dele, não.
  expect(px.at[2][0]).toBeGreaterThan(70);
  for (const p of px.at.slice(3)) expect(Math.max(p[0], p[1], p[2])).toBeLessThan(20);
});
