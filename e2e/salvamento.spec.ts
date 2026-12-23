import { expect, test, type Page } from '@playwright/test';
import { fileAction } from './ui';

type Win = {
  atlas: {
    editor: {
      setTool(t: string): void;
      pointerDown(p: { x: number; y: number }): void;
      pointerUp(): void;
      importAsset(a: { name: string; data: string; w: number; h: number }): string;
      addMap(o: unknown): void;
      maps: { assets: { all(): { data: string }[] }; objects: { size: number } }[];
    };
  };
};

async function ready(page: Page) {
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

const addToken = (page: Page, x: number) => page.evaluate((px) => {
  const { editor } = (window as unknown as Win).atlas;
  editor.setTool('token');
  editor.pointerDown({ x: px, y: 100 });
  editor.pointerUp();
}, x);

test('campanha com 5 mapas e 3 imagens de quase 3 MB continua lá depois de recarregar', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    const c = document.createElement('canvas');
    c.width = c.height = 8;
    const png = c.toDataURL('image/png');
    // Bytes extras depois do fim do PNG são ignorados pelo navegador: imagem pequena, arquivo grande.
    const raw = atob(png.split(',')[1]);
    for (let i = 0; i < 3; i++) {
      const data = `data:image/png;base64,${btoa(raw + String.fromCharCode(65 + i).repeat(2_900_000))}`;
      editor.importAsset({ name: `Grande ${i}`, data, w: 2, h: 2 });
      editor.pointerDown({ x: 200 + i * 200, y: 200 });
      editor.pointerUp();
    }
    for (let i = 2; i <= 5; i++) editor.addMap({ name: `Mapa ${i}`, gridKind: 'square', cols: 20, rows: 20, fill: 1, cellMeters: 1.5 });
  });
  await expect(page.getByTestId('save-state')).toContainText('Salvo há', { timeout: 20_000 });
  await page.reload();
  await ready(page);
  const got = await page.evaluate(() => {
    const { maps } = (window as unknown as Win).atlas.editor;
    return { maps: maps.length, objects: maps[0].objects.size, sizes: maps[0].assets.all().map((a) => a.data.length > 3_800_000) };
  });
  expect(got).toEqual({ maps: 5, objects: 3, sizes: [true, true, true] });
});

test('uma edição feita logo antes de recarregar não se perde', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  await addToken(page, 100);
  await page.reload();
  await ready(page);
  await expect(page.getByTestId('content-counts')).toContainText('1 token');
});

test('o mapa salvo pela versão antiga do app abre e passa para o lugar novo', async ({ page }) => {
  await page.goto('/');
  await ready(page);
  await addToken(page, 100);
  const download = page.waitForEvent('download');
  await page.evaluate(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  await fileAction(page, 'Salvar');
  const stream = await (await download).createReadStream();
  let text = '';
  for await (const chunk of stream) text += chunk;
  await page.goto('/favicon.svg');
  await page.evaluate(async (t) => {
    await new Promise((ok, fail) => { const r = indexedDB.deleteDatabase('atlas-board'); r.onsuccess = ok; r.onerror = fail; });
    localStorage.clear();
    localStorage.setItem('atlas-board:autosave', t);
  }, text);
  await page.goto('/');
  await ready(page);
  await expect(page.getByTestId('content-counts')).toContainText('1 token');
  expect(await page.evaluate(() => localStorage.getItem('atlas-board:autosave'))).toBeNull();
  await page.reload();
  await ready(page);
  await expect(page.getByTestId('content-counts')).toContainText('1 token');
});

test('versões anteriores: o mapa trocado volta, e o que estava aberto também fica guardado', async ({ page }, info) => {
  await page.goto('/');
  await ready(page);
  await addToken(page, 100);
  await addToken(page, 300);
  await fileAction(page, 'Abrir mapa de exemplo');
  await page.getByRole('button', { name: 'Abrir exemplo' }).click();
  await expect(page.getByTestId('map-info')).toContainText('Estalagem da Estrada');

  await fileAction(page, 'Versões anteriores');
  const list = page.getByTestId('versions-list');
  await expect(list.getByRole('listitem').first()).toContainText('Mapa sem título');
  await list.getByRole('button', { name: /^Abrir Mapa sem título/ }).first().click();
  await expect(page.getByTestId('map-info')).toContainText('Mapa sem título');
  await expect(page.getByTestId('content-counts')).toContainText('2 tokens');

  await fileAction(page, 'Versões anteriores');
  await expect(list).toContainText('Estalagem da Estrada');
  await expect(list).toContainText('2 mapas');
  await page.screenshot({ path: info.outputPath('versoes.png') });
});

test('se não der para salvar no navegador, o aviso fica na tela até voltar a funcionar', async ({ page }, info) => {
  await page.goto('/');
  await ready(page);
  await page.evaluate(() => {
    const w = window as unknown as { __full: boolean };
    w.__full = true;
    const full = () => new DOMException('cheio', 'QuotaExceededError');
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...a: [unknown, IDBValidKey?]) { if (w.__full) throw full(); return put.apply(this, a); };
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (...a) { if (w.__full) throw full(); return set.apply(this, a); };
  });
  await addToken(page, 100);
  const alert = page.getByTestId('save-alert');
  await expect(alert).toContainText('Não consegui salvar no navegador');
  await expect(page.getByTestId('save-state')).toContainText('Não foi possível salvar no navegador');
  await page.screenshot({ path: info.outputPath('aviso.png') });

  await page.evaluate(() => { delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker; });
  const download = page.waitForEvent('download');
  await alert.getByRole('button', { name: 'Salvar arquivo' }).click();
  expect((await download).suggestedFilename()).toMatch(/\.rpgmap$/);

  await page.evaluate(() => { (window as unknown as { __full: boolean }).__full = false; });
  await addToken(page, 300);
  await expect(alert).toHaveCount(0);
  await expect(page.getByTestId('save-state')).toContainText('Salvo há');
});
