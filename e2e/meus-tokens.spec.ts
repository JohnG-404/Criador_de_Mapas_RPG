import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

type Win = {
  atlas: {
    editor: {
      setTool(t: string): void;
      setTokenTemplate(k: string): void;
      pointerDown(p: { x: number; y: number }): void;
      pointerUp(): void;
      selectToken(id: string): void;
      doc: { tokens: { all(): { id: string; name: string; art?: string; template?: string; pc?: boolean; sheet?: { hp: number; def: number; sys?: string } }[] } };
    };
  };
};

async function ready(page: Page) {
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

/** PNG 300×200 com um rosto simples, à esquerda do centro. */
async function portrait(page: Page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 300; c.height = 200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#3a6ea5'; g.fillRect(0, 0, 300, 200);
    g.fillStyle = '#f1c27d'; g.beginPath(); g.arc(130, 100, 70, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#222'; g.beginPath(); g.arc(105, 85, 10, 0, Math.PI * 2); g.arc(155, 85, 10, 0, Math.PI * 2); g.fill();
    return c.toDataURL('image/png').split(',')[1];
  });
  return { name: 'Lyra.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

const tokens = (page: Page) => page.evaluate(() => (window as unknown as Win).atlas.editor.doc.tokens.all());
const place = (page: Page, x: number, y: number) => page.evaluate(([px, py]) => {
  const { editor } = (window as unknown as Win).atlas;
  editor.pointerDown({ x: px, y: py });
  editor.pointerUp();
}, [x, y]);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
    localStorage.setItem('atlas-board:dados-3d', 'desligado');
  });
  await page.goto('/');
  await ready(page);
  await page.keyboard.press('t');
});

test('cria um token pelo assistente, põe no mapa e ele continua depois de recarregar', async ({ page }, info) => {
  await page.getByRole('button', { name: 'Novo token' }).click();
  const dialog = page.getByTestId('token-dialog');
  await dialog.getByLabel('Imagem do novo token').setInputFiles(await portrait(page));
  const crop = dialog.getByRole('application');
  await crop.focus();
  await page.keyboard.press('+');
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => Number(await dialog.getByRole('slider', { name: 'Zoom' }).inputValue())).toBeGreaterThan(1);
  await page.screenshot({ path: info.outputPath('passo-1.png') });

  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByLabel('Nome').fill('Lyra');
  await page.screenshot({ path: info.outputPath('passo-2.png') });
  await dialog.getByLabel('Nome').press('Enter');

  await dialog.getByRole('spinbutton', { name: 'PV', exact: true }).fill('22');
  await dialog.getByRole('spinbutton', { name: 'CA', exact: true }).fill('15');
  await dialog.getByRole('button', { name: /Ficha completa/ }).click();
  const sheet = page.getByTestId('sheet-dialog');
  await sheet.getByRole('button', { name: '+ Ataque' }).click();
  await sheet.getByRole('button', { name: 'Fechar ficha' }).click();
  await page.screenshot({ path: info.outputPath('passo-3.png') });
  await dialog.getByRole('button', { name: 'Salvar e pôr no mapa' }).click();
  await expect(dialog).toHaveCount(0);

  await place(page, 400, 300);
  expect(await tokens(page)).toEqual([expect.objectContaining({ name: 'Lyra', pc: true, art: expect.stringMatching(/^img-/), sheet: expect.objectContaining({ hp: 22, def: 15 }) })]);
  await page.screenshot({ path: info.outputPath('no-mapa.png') });

  await page.reload();
  await ready(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('my-tokens').getByRole('button', { name: 'Lyra', exact: true })).toBeVisible();
});

test('pede um nome antes de guardar e edita, duplica, exporta, apaga e importa', async ({ page }, info) => {
  const mine = page.getByTestId('my-tokens');
  await mine.getByRole('button', { name: 'Novo token' }).click();
  const dialog = page.getByTestId('token-dialog');
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByRole('button', { name: 'Salvar em Meus tokens' }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Dê um nome ao token.');
  await dialog.getByLabel('Nome').fill('Capitão');
  await dialog.getByLabel('Inimigo').check();
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByLabel('A partir de um modelo pronto').check();
  await dialog.getByLabel('Modelo pronto', { exact: true }).selectOption('orc');
  await dialog.getByRole('button', { name: 'Salvar em Meus tokens' }).click();

  const menu = async (item: string) => {
    await mine.getByRole('button', { name: 'Opções de Capitão', exact: true }).click();
    await page.getByRole('menuitem', { name: item }).click();
  };
  await menu('Editar');
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByLabel('Nome').fill('Capitão orc');
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await expect(dialog.getByLabel('Manter a ficha atual')).toBeChecked();
  await expect(dialog.getByRole('spinbutton', { name: 'PV', exact: true })).toHaveValue('15');
  await dialog.getByRole('button', { name: 'Salvar em Meus tokens' }).click();

  await mine.getByRole('button', { name: 'Opções de Capitão orc', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Duplicar' }).click();
  await expect(mine.getByRole('button', { name: 'Capitão orc cópia', exact: true })).toBeVisible();

  const download = page.waitForEvent('download');
  await mine.getByRole('button', { name: 'Opções de Capitão orc', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Exportar' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('capitao-orc.rpgtoken');
  const path = info.outputPath('capitao.rpgtoken');
  await file.saveAs(path);
  expect(JSON.parse(readFileSync(path, 'utf8')).token).toMatchObject({ name: 'Capitão orc', kind: 'enemy', template: 'orc' });
  await page.screenshot({ path: info.outputPath('meus-tokens.png') });

  await mine.getByRole('button', { name: 'Opções de Capitão orc', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Apagar…' }).click();
  await mine.getByRole('alertdialog').getByRole('button', { name: 'Apagar' }).click();
  await expect(mine.getByRole('button', { name: 'Capitão orc', exact: true })).toHaveCount(0);

  await mine.getByTestId('import-token').setInputFiles(path);
  await expect(mine.getByRole('button', { name: 'Capitão orc', exact: true })).toBeVisible();
  await mine.getByTestId('import-token').setInputFiles({ name: 'x.rpgtoken', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await expect(mine.getByRole('alert')).toContainText('não é um token');
});

test('guarda em Meus tokens um token que já está no mapa', async ({ page }) => {
  await page.evaluate(() => (window as unknown as Win).atlas.editor.setTokenTemplate('goblin'));
  await place(page, 400, 300);
  await page.getByTestId('placed-token').getByRole('button', { name: 'Guardar em Meus tokens' }).click();
  await expect(page.getByTestId('placed-token').getByRole('status')).toContainText('Goblin está em Meus tokens');
  await page.getByTestId('my-tokens').getByRole('button', { name: 'Goblin', exact: true }).click();
  await place(page, 600, 300);
  expect((await tokens(page)).map((t) => [t.name, t.template])).toEqual([['Goblin', 'goblin'], ['Goblin 2', 'goblin']]);
});
