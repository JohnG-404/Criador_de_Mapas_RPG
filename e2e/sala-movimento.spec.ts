import { expect, test, type Page } from '@playwright/test';
import { enterRoom, liveAction } from './ui';

type P = { x: number; y: number };
type Win = {
  atlas: {
    editor: {
      setTool(t: string): void; setTokenTemplate(t: string | null): void; pointerDown(p: P): void; pointerUp(): void;
      doc: { tokens: { all(): (P & { id: string; name: string })[] }; grid: { worldToCell(p: P): { col: number; row: number } } };
    };
    view: { camera: { worldToScreen(p: P): P } };
  };
};
const ready = (p: Page) => expect(p.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
const cellOf = (p: Page, name: string) => p.evaluate((n) => {
  const { doc } = (window as unknown as Win).atlas.editor;
  const t = doc.tokens.all().find((t) => t.name === n)!;
  const c = doc.grid.worldToCell(t);
  return [c.col, c.row];
}, name);
/** Arrasta com o mouse, de verdade, `cells` células para a esquerda. */
async function dragLeft(p: Page, name: string, cells: number) {
  const [a, b] = await p.evaluate(([n, k]) => {
    const { editor, view } = (window as unknown as Win).atlas;
    const t = editor.doc.tokens.all().find((t) => t.name === n)!;
    const r = document.querySelector('canvas[data-testid="map-canvas"]')!.getBoundingClientRect();
    return [t, { x: t.x - 32 * (k as number), y: t.y }].map((w) => { const s = view.camera.worldToScreen(w); return { x: s.x + r.left, y: s.y + r.top }; });
  }, [name, cells] as const);
  await p.mouse.move(a.x, a.y);
  await p.mouse.down();
  await p.mouse.move((a.x + b.x) / 2, a.y, { steps: 4 });
  await p.mouse.move(b.x, b.y, { steps: 4 });
  await p.mouse.up();
}

test('sala online: jogador escolhe o personagem e o move; o mestre aprova ou bloqueia', async ({ context }, info) => {
  test.setTimeout(90_000);
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    for (const [tpl, x] of [['guerreiro', 656], ['goblin', 784]] as const) {
      editor.setTokenTemplate(tpl);
      editor.pointerDown({ x, y: 400 }); editor.pointerUp();
    }
    editor.setTool('select');
  });
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();

  const player = await context.newPage();
  await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await ready(player);
  await enterRoom(gm, player, 'Ana');
  // Só personagens de jogador aparecem na escolha.
  await expect(player.getByTestId('character-panel').getByRole('listitem')).toHaveCount(1);
  await player.getByRole('button', { name: 'Guerreiro' }).click();
  await expect(player.getByText('Seu personagem', { exact: true })).toBeVisible();
  await expect(gm.getByLabel('Personagem de Ana')).toHaveValue(/.+/);
  await gm.screenshot({ path: info.outputPath('mestre-sala.png') });
  await gm.getByRole('button', { name: 'Fechar' }).click();

  const [col, row] = await cellOf(gm, 'Guerreiro');
  // Livre: arrastar e setas.
  await dragLeft(player, 'Guerreiro', 4);
  await expect.poll(() => cellOf(gm, 'Guerreiro')).toEqual([col - 4, row]);
  await player.keyboard.press('ArrowDown');
  await expect.poll(() => cellOf(gm, 'Guerreiro')).toEqual([col - 4, row + 1]);
  // O token de outro não sai do lugar.
  const goblin = await cellOf(gm, 'Goblin');
  await dragLeft(player, 'Goblin', 3);
  expect(await cellOf(gm, 'Goblin')).toEqual(goblin);

  // Com aprovação.
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Com aprovação' }).click();
  await gm.getByRole('button', { name: 'Fechar' }).click();
  await expect(player.getByText('O mestre confirma cada movimento.')).toBeVisible();
  await dragLeft(player, 'Guerreiro', 3);
  await expect(gm.getByTestId('move-request')).toContainText('Ana quer mover Guerreiro (3 células)');
  await expect(player.getByTestId('notice')).toContainText('Esperando o mestre');
  expect(await cellOf(gm, 'Guerreiro')).toEqual([col - 4, row + 1]);
  await gm.screenshot({ path: info.outputPath('mestre-pedido.png') });
  await player.screenshot({ path: info.outputPath('jogador-esperando.png') });
  await gm.getByRole('button', { name: 'Permitir o movimento de Ana' }).click();
  await expect.poll(() => cellOf(player, 'Guerreiro')).toEqual([col - 7, row + 1]);
  await expect(gm.getByTestId('move-request')).toHaveCount(0);

  // Recarregar a página devolve o mesmo personagem.
  await player.reload();
  await ready(player);
  await expect(player.getByText('Seu personagem', { exact: true })).toBeVisible();

  // Bloqueado.
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Bloqueado' }).click();
  await expect(player.getByText('O mestre bloqueou o movimento por enquanto.')).toBeVisible();
});

test('sala online no celular: escolhe o personagem e move com o dedo', async ({ browser }, info) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  await context.addInitScript(() => { (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true; });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTokenTemplate('guerreiro');
    editor.pointerDown({ x: 656, y: 400 }); editor.pointerUp();
  });
  await gm.setViewportSize({ width: 1280, height: 800 });
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();
  const player = await context.newPage();
  await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await ready(player);
  await enterRoom(gm, player, 'Ana');
  await player.getByRole('button', { name: 'Guerreiro' }).tap();
  // O painel sai da frente do mapa.
  await expect(player.getByTestId('table-dock')).toHaveCount(0);
  const [col, row] = await cellOf(gm, 'Guerreiro');
  // O mapa só ocupa a tela toda um instante depois de o painel sair: mirar antes disso erra o token.
  await expect.poll(() => player.evaluate(() => (window as unknown as { atlas: { view: { camera: { viewHeight: number } } } }).atlas.view.camera.viewHeight)).toBe(780);
  const [a, b] = await player.evaluate(() => {
    const { editor, view } = (window as unknown as Win).atlas;
    const t = editor.doc.tokens.all()[0];
    return [t, { x: t.x - 160, y: t.y }].map((w) => view.camera.worldToScreen(w));
  });
  const cdp = await context.newCDPSession(player);
  // Toca um pouco fora do token: o alvo é maior para o dedo.
  const touch = (type: string, x: number, y: number) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', a.x, a.y + 12);
  for (let i = 1; i <= 5; i++) await touch('touchMove', a.x + ((b.x - a.x) * i) / 5, a.y + 12);
  await touch('touchEnd', 0, 0);
  await expect.poll(() => cellOf(gm, 'Guerreiro')).toEqual([col - 5, row]);
  await player.screenshot({ path: info.outputPath('celular.png') });
  // Dois dedos aproximam o mapa, sem mover o token.
  const zoom = () => player.evaluate(() => (window as unknown as { atlas: { view: { camera: { zoom: number } } } }).atlas.view.camera.zoom);
  const before = await zoom();
  const pinch = (type: 'touchStart' | 'touchMove', gap: number) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [{ x: 195 - gap, y: 500, id: 0 }, { x: 195 + gap, y: 500, id: 1 }] });
  await pinch('touchStart', 40);
  await pinch('touchMove', 60);
  await pinch('touchMove', 80);
  await touch('touchEnd', 0, 0);
  await expect.poll(zoom).toBeGreaterThan(before * 1.7);
  expect(await cellOf(gm, 'Guerreiro')).toEqual([col - 5, row]);
  await context.close();
});
