import { expect, test, type Page } from '@playwright/test';
import { fileAction } from './ui';

type Atlas = { editor: { setTool(t: string): void; maps: { id: string }[]; doc: { options: { name: string } }; addMap(o: unknown): void; switchMap(id: string): void } };

async function open(page: Page) {
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}

async function addMaps(page: Page) {
  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: Atlas }).atlas;
    editor.addMap({ name: 'Cavernas profundas', gridKind: 'square', cols: 30, rows: 20, fill: 1, cellMeters: 1.5 });
    editor.addMap({ name: 'Vila de Pedra Rubra', gridKind: 'hex', cols: 20, rows: 16, fill: 0, cellMeters: 1.5 });
    editor.switchMap(editor.maps[0].id);
  });
}

const inViewport = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.top >= 0 && r.top < window.innerHeight && r.left >= 0 && r.left < window.innerWidth;
  });

for (const [w, h] of [[1280, 720], [1920, 1080]] as const) {
  test(`mapas da campanha à vista e no mesmo lugar com qualquer ferramenta (${w}×${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await open(page);
    await expect(page.getByTestId('map-switcher')).toContainText('Mapa sem título');
    const tops: number[] = [];
    for (const tool of ['brush', 'token', 'select', 'object']) {
      await page.evaluate((t) => (window as unknown as { atlas: Atlas }).atlas.editor.setTool(t), tool);
      expect(await inViewport(page, 'maps-panel')).toBe(true);
      tops.push(await page.getByTestId('maps-panel').evaluate((el) => Math.round(el.getBoundingClientRect().top)));
    }
    expect(new Set(tops).size).toBe(1);
    // As 17 ferramentas cabem sem rolar.
    const last = page.getByRole('radio', { name: 'Nota', exact: true });
    await expect(last).toBeInViewport();
  });
}

test('seletor de mapa: troca pelo teclado e mostra onde estão os jogadores', async ({ page }) => {
  await open(page);
  await addMaps(page);
  const switcher = page.getByTestId('map-switcher');
  await expect(switcher).toContainText('jogadores');
  await page.keyboard.press('Control+Alt+m');
  const pop = page.getByRole('dialog', { name: 'Trocar de mapa' });
  await expect(pop.getByRole('option')).toHaveCount(3);
  await page.keyboard.type('caver');
  await expect(pop.getByRole('option')).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(pop).toBeHidden();
  await expect(switcher).toContainText('Cavernas profundas');
  await expect(switcher).toContainText('jogadores em: Mapa sem título');
  await expect(page.getByTestId('announcer')).toHaveText(/Mapa aberto: Cavernas profundas\. Os jogadores estão em Mapa sem título/);
  // Leva os jogadores pelo seletor.
  await switcher.click();
  await pop.getByRole('button', { name: 'Levar os jogadores para cá' }).click();
  await expect(switcher).not.toContainText('jogadores em:');
  // Alt+3 vai direto ao terceiro mapa.
  await page.keyboard.press('Alt+3');
  await expect(page.getByTestId('map-info')).toContainText('Vila de Pedra Rubra');
});

test('aba Campanha: renomear, reordenar, duplicar e apagar pelo menu do mapa', async ({ page }) => {
  await open(page);
  await addMaps(page);
  const maps = page.getByTestId('maps-panel');
  await maps.getByRole('button', { name: 'Ações de Cavernas profundas' }).click();
  await page.getByRole('menuitem', { name: 'Renomear' }).click();
  await maps.getByLabel('Nome do mapa').fill('Grutas');
  await page.keyboard.press('Enter');
  await expect(maps.getByRole('listitem').nth(1)).toContainText('Grutas');
  await maps.getByRole('button', { name: 'Ações de Grutas' }).click();
  await page.getByRole('menuitem', { name: 'Mover para cima' }).click();
  await expect(maps.getByRole('listitem').first()).toContainText('Grutas');
  await maps.getByRole('button', { name: 'Ações de Grutas' }).click();
  await page.getByRole('menuitem', { name: 'Duplicar' }).click();
  await expect(maps.getByRole('listitem')).toHaveCount(4);
  await expect(page.getByTestId('map-info')).toContainText('Grutas (cópia)');
  await maps.getByRole('button', { name: 'Ações de Grutas (cópia)' }).click();
  await page.getByRole('menuitem', { name: 'Apagar…' }).click();
  await maps.getByRole('button', { name: 'Confirmar: apagar' }).click();
  await expect(maps.getByRole('listitem')).toHaveCount(3);
});

test('busca de ações (Ctrl+K) escolhe ferramenta e terreno', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+k');
  const dlg = page.getByRole('dialog', { name: 'Buscar ação' });
  await expect(dlg).toBeVisible();
  await page.keyboard.type('agua');
  await page.keyboard.press('Enter');
  await expect(dlg).toBeHidden();
  await expect(page.getByRole('radio', { name: 'Água' })).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Control+k');
  await page.keyboard.type('parede');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('radio', { name: 'Parede', exact: true })).toHaveAttribute('aria-checked', 'true');
});

test('teclado: setas no trilho, F6 entre regiões e painéis recolhíveis', async ({ page }) => {
  await open(page);
  await page.getByRole('radio', { name: 'Pincel', exact: true }).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Borracha', exact: true })).toBeFocused();
  await expect(page.getByRole('radio', { name: 'Borracha', exact: true })).toHaveAttribute('aria-checked', 'true');

  // F6 anda pelas regiões: ferramentas → opções → mapa → painel lateral.
  await page.keyboard.press('F6');
  await expect(page.locator(':focus')).toHaveCount(1);
  expect(await page.evaluate(() => document.activeElement?.closest('[data-region]')?.getAttribute('data-region'))).toBe('options');
  await page.keyboard.press('F6');
  expect(await page.evaluate(() => document.activeElement?.closest('[data-region]')?.getAttribute('data-region'))).toBe('map');
  await page.keyboard.press('F6');
  expect(await page.evaluate(() => document.activeElement?.closest('[data-region]')?.getAttribute('data-region'))).toBe('side');

  // Ctrl+[ e Ctrl+] recolhem e abrem; a escolha fica salva.
  await page.keyboard.press('Control+BracketLeft');
  await expect(page.locator('aside.options')).toBeHidden();
  await page.keyboard.press('Control+BracketRight');
  await expect(page.getByRole('tablist', { name: 'Campanha e mesa' })).toBeHidden();
  await page.reload();
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(page.locator('aside.options')).toBeHidden();
  await page.getByRole('button', { name: 'Iniciativa' }).click();
  await expect(page.getByRole('tab', { name: 'Iniciativa' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Control+Alt+c');
  await expect(page.getByRole('tab', { name: 'Campanha' })).toHaveAttribute('aria-selected', 'true');
});

test('recolher e abrir os painéis ajusta o mapa ao espaço na hora', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await open(page);
  /** Área do mapa na página, sobra entre ela e o que é desenhado, e a câmera (centro no mundo e zoom). */
  const read = () => page.locator('canvas[data-testid="map-canvas"]').evaluate((c) => {
    type View = { app: { screen: { width: number } }; camera: { x: number; y: number; zoom: number; viewWidth: number; viewHeight: number }; doc: { grid: { worldBounds(): { x: number; width: number } } } };
    const { view } = (window as unknown as { atlas: { view: View } }).atlas;
    const width = c.parentElement!.clientWidth;
    const cam = view.camera, b = view.doc.grid.worldBounds();
    return {
      width,
      gap: Math.max(...[c.getBoundingClientRect().width, view.app.screen.width, cam.viewWidth].map((w) => Math.abs(width - w))),
      zoom: cam.zoom,
      center: Math.round(cam.x + cam.viewWidth / cam.zoom / 2),
      mapCenter: Math.round(b.x + b.width / 2),
    };
  });
  const gap = async () => (await read()).gap;
  await expect.poll(gap).toBeLessThan(1);
  const before = await read();

  // Mapa enquadrado: cresce e continua no meio do espaço novo.
  await page.keyboard.press('Control+BracketLeft');
  await page.keyboard.press('Control+BracketRight');
  await expect(page.locator('aside.options')).toBeHidden();
  await expect(page.getByRole('tablist', { name: 'Campanha e mesa' })).toBeHidden();
  await expect.poll(gap).toBeLessThan(1);
  const wide = await read();
  expect(wide.width).toBeGreaterThan(before.width + 200);
  expect(wide.zoom).toBeGreaterThan(before.zoom);
  expect(wide.center).toBe(wide.mapCenter);

  // Quem aproximou o mapa mantém o zoom e o ponto que estava no centro.
  await page.evaluate(() => {
    const { view } = (window as unknown as { atlas: { view: { zoomBy(f: number): void; centerOn(p: { x: number; y: number }): void } } }).atlas;
    view.zoomBy(3);
    view.centerOn({ x: 900, y: 700 });
  });
  const near = await read();
  await page.keyboard.press('Control+BracketLeft');
  await page.keyboard.press('Control+BracketRight');
  await expect(page.locator('aside.options')).toBeVisible();
  await expect.poll(async () => (await read()).width).toBe(before.width);
  await expect.poll(gap).toBeLessThan(1);
  const after = await read();
  expect(after.zoom).toBe(near.zoom);
  expect(after.center).toBe(near.center);
});

test('tablet: opções e campanha abrem como gavetas e fecham com Esc', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 });
  await open(page);
  await expect(page.locator('html')).toHaveAttribute('data-layout', 'compact');
  await expect(page.locator('aside.options')).toBeHidden();
  await page.getByRole('button', { name: 'Campanha' }).click();
  await expect(page.getByTestId('maps-panel')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('maps-panel')).toBeHidden();
  await page.getByRole('button', { name: 'Opções da ferramenta' }).click();
  await expect(page.locator('aside.options')).toBeVisible();
});

test('celular: barra inferior abre ferramentas e campanha como folhas', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const bottom = page.getByRole('navigation', { name: 'Painéis' });
  await bottom.getByRole('button', { name: /^Ferramenta/ }).click();
  await page.getByRole('radio', { name: 'Parede', exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Parede', exact: true })).toBeHidden();
  await expect(bottom.getByRole('button', { name: 'Ferramenta: Parede' })).toBeVisible();
  await bottom.getByRole('button', { name: 'Campanha' }).click();
  await expect(page.getByTestId('maps-panel')).toBeVisible();
  expect(await inViewport(page, 'maps-panel')).toBe(true);
  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(page.getByRole('menuitem', { name: 'Salvar' })).toBeVisible();
});

test('miniatura do mapa na Campanha acompanha gerar, desfazer e pintar', async ({ page }) => {
  await open(page);
  const thumb = page.getByTestId('maps-panel').locator('img.map-thumb');
  await expect(thumb).toHaveCount(1, { timeout: 10_000 });
  const src = () => thumb.getAttribute('src');
  const empty = await src();

  await fileAction(page, 'Gerar');
  await page.getByRole('button', { name: 'Gerar', exact: true }).last().click();
  await expect.poll(src, { timeout: 10_000 }).not.toBe(empty);
  const generated = await src();

  await page.getByRole('button', { name: /^Desfazer/ }).click();
  await expect.poll(src, { timeout: 10_000 }).not.toBe(generated);
  const undone = await src();

  const box = (await page.locator('canvas[data-testid="map-canvas"]').boundingBox())!;
  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: { editor: { setTool(t: string): void; setTerrain(t: number): void; setBrushSize(n: number): void } } }).atlas;
    editor.setTool('brush');
    editor.setTerrain(3);
    editor.setBrushSize(5);
  });
  await page.mouse.move(box.x + box.width * 0.35, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(src, { timeout: 10_000 }).not.toBe(undone);
});
