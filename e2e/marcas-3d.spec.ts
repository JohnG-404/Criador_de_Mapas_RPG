import { expect, test, type Page } from '@playwright/test';
import { sideTab } from './ui';

type P = { x: number; y: number };
type Layer = { put(id: string, o: unknown): void; emit(): void };
type Editor = {
  doc: { id: string; labels: Layer; tokens: Layer; walls: Layer; grid: { cellToWorld(c: { col: number; row: number }): P } };
  setTool(t: string): void; setRulerShape(s: string | null): void; setMarks(m: unknown[]): void;
  pointerDown(p: P): void; pointerMove(p: P): void; pointerUp(): void;
};
const edit = (page: Page, fn: (e: Editor) => void) => page.evaluate(`(${fn.toString()})(window.atlas.editor)`);
const canvas3d = (page: Page) => page.locator('canvas[data-testid="map-3d"]');

test('vista 3D mostra os rótulos e as áreas de efeito do mestre e dos jogadores', async ({ page }, info) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/');
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await edit(page, (e) => {
    const at = (col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
    e.doc.labels.put('r1', { id: 'r1', ...at(20, 8), text: 'Salão de baile', size: 2, rot: 0 });
    e.doc.labels.put('vazio', { id: 'vazio', ...at(5, 5), text: '', size: 1, rot: 0 });
    e.doc.labels.emit();
    for (const [id, c, r] of [['A', 20, 15], ['B', 22, 16], ['C', 28, 25]] as const) e.doc.tokens.put(id, { id, name: id, ...at(c, r), size: 1, color: '#2c6fb8' });
    e.doc.tokens.emit();
    e.setTool('ruler');
    e.setRulerShape('cone');
    e.pointerDown(at(16, 15)); e.pointerMove(at(22, 15)); e.pointerUp();
  });
  await expect(page.getByTestId('area-hits')).toContainText('Atingidos: A, B');
  await page.getByRole('button', { name: 'Ver em 3D' }).click();
  const canvas = canvas3d(page);
  await expect(canvas).toHaveAttribute('data-ready', 'true', { timeout: 30_000 });
  // O rótulo sem texto é só um lembrete do editor 2D.
  await expect(canvas).toHaveAttribute('data-labels', 'Salão de baile');
  await expect(canvas).toHaveAttribute('data-areas', 'Cone de 9 m (30 pés) · 2 tokens');

  // Com a vista aberta: uma área de jogador aparece, a de outro mapa não, e o token que sai deixa de contar.
  await edit(page, (e) => {
    const at = (col: number, row: number) => e.doc.grid.cellToWorld({ col, row });
    const mark = { kind: 'ruler', shape: 'circle', mine: false, a: at(28, 25), b: at(31, 25), at: Date.now(), until: Date.now() + 60_000 };
    e.setMarks([{ ...mark, author: 'ana', name: 'Ana', map: e.doc.id }, { ...mark, author: 'bia', name: 'Bia', map: 'outro' }]);
    e.doc.tokens.put('B', { id: 'B', name: 'B', ...at(35, 5), size: 1, color: '#2c6fb8' });
    e.doc.tokens.emit();
  });
  await expect(canvas).toHaveAttribute('data-areas', 'Cone de 9 m (30 pés) · 1 token|Ana · Raio de 4,5 m (15 pés) · 1 token');
  await page.screenshot({ path: info.outputPath('3d.png') });

  // Uma parede entre a origem e o token segura a área também aqui.
  await edit(page, (e) => {
    e.doc.walls.put('w', { id: 'w', kind: 'wall', a: { x: 19 * 32, y: 0 }, b: { x: 19 * 32, y: 40 * 32 } });
    e.doc.walls.emit();
  });
  await expect(canvas).toHaveAttribute('data-areas', 'Cone de 9 m (30 pés)|Ana · Raio de 4,5 m (15 pés) · 1 token');

  await sideTab(page, 'Camadas');
  await page.getByRole('button', { name: 'Ocultar Rótulos' }).click();
  await expect(canvas).toHaveAttribute('data-labels', '');
  await page.getByRole('button', { name: 'Ocultar Tokens' }).click();
  await expect(canvas).toHaveAttribute('data-areas', 'Cone de 9 m (30 pés)|Ana · Raio de 4,5 m (15 pés)');
  await edit(page, (e) => e.setMarks([]));
  await expect(canvas).toHaveAttribute('data-areas', 'Cone de 9 m (30 pés)');
  expect(errors).toEqual([]);
});
