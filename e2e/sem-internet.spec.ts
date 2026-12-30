import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { fileAction, liveAction } from './ui';

test.use({ serviceWorkers: 'allow' });
// Cada teste guarda o app inteiro e abre a página mais de uma vez.
test.setTimeout(60_000);

const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp',
  '.png': 'image/png', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.webmanifest': 'application/manifest+json',
};

/** Site próprio de cada teste: dá para derrubar (sem internet de verdade) e publicar outra versão. */
class Site {
  private server!: Server;
  /** Muda o conteúdo de um arquivo, ou responde 404 com null. */
  edit: (path: string, body: Buffer) => Buffer | null = (_p, b) => b;
  /** Arquivo do build que responde por um endereço. */
  alias = (path: string) => path;
  requests: string[] = [];
  url = '';

  async start() {
    this.server = createServer(async (req, res) => {
      const path = new URL(req.url!, 'http://x').pathname.replace(/^\/app\//, '') || 'index.html';
      this.requests.push(path);
      const body = await readFile(join('dist', this.alias(path))).then((b) => this.edit(path, b), () => null);
      if (!body) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store', Vary: 'Origin' }).end(body);
    });
    await new Promise<void>((r) => { this.server.listen(0, '127.0.0.1', r); });
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}/app/`;
  }

  async stop() {
    if (!this.server.listening) return;
    this.server.closeAllConnections();
    await new Promise((r) => { this.server.close(r); });
  }
}

let site: Site;
test.beforeEach(async () => { site = new Site(); await site.start(); });
test.afterEach(() => site.stop());

const ready = (page: Page) => page.waitForFunction(() => 'atlas' in window);
const openDialog = async (page: Page) => {
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByRole('menuitem', { name: /Usar sem internet/ }).click();
};
const status = (page: Page) => page.getByTestId('offline-status');

/** Primeira visita, até o editor estar guardado. */
async function visit(page: Page) {
  await page.goto(site.url);
  await ready(page);
  await page.getByRole('button', { name: 'Explorar sem escolher' }).click();
  await openDialog(page);
  await expect(status(page)).toContainText('já abre sem internet', { timeout: 15_000 });
}

test('depois da primeira visita, abre sem internet com o mapa salvo', async ({ page, context }) => {
  await visit(page);
  await page.getByRole('button', { name: 'Fechar' }).click();
  await fileAction(page, 'Abrir mapa de exemplo');
  await page.getByRole('button', { name: 'Abrir exemplo' }).click();
  await expect(page.getByTestId('map-info')).toContainText('Estalagem da Estrada');
  await expect(page.getByTestId('save-state')).toContainText('Salvo há');

  await site.stop();
  await context.setOffline(true);
  const errors: string[] = [];
  // ERR_ABORTED é o próprio navegador cancelando um pedido (o ícone da aba, no meio do
  // recarregamento), e não arquivo que faltou: falta de verdade dá outro erro.
  page.on('requestfailed', (r) => { if (r.failure()?.errorText !== 'net::ERR_ABORTED') errors.push(r.url()); });
  await page.reload();
  await expect(page.getByTestId('notice')).toContainText('Sem internet');
  await ready(page);
  await expect(page.getByTestId('map-info')).toContainText('Estalagem da Estrada');
  await expect(page.getByTestId('net-state')).toHaveText('Sem internet');
  // Partes que só carregam quando usadas.
  await fileAction(page, 'Exportar');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Cancelar' }).click();
  // A janela dos jogadores também abre.
  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  await expect((await popup).locator('canvas')).toBeVisible();
  expect(errors.filter((u) => u.startsWith(site.url) && !/\.(glb|mp3)$/.test(u))).toEqual([]);

  await context.setOffline(false);
  await expect(page.getByTestId('net-state')).toHaveCount(0);
});

test('baixar tudo deixa o 3D e os sons prontos sem internet', async ({ page, context }) => {
  await visit(page);
  expect(site.requests.filter((p) => /\.(glb|mp3)$/.test(p))).toEqual([]);
  await page.getByRole('button', { name: /Baixar 3D e sons \(\d+ MB\)/ }).click();
  await expect(status(page)).toContainText('Tudo pronto', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Fechar' }).click();

  await site.stop();
  await context.setOffline(true);
  await page.reload();
  await ready(page);
  await openDialog(page);
  await expect(status(page)).toContainText('Tudo pronto');
  await page.getByRole('button', { name: 'Fechar' }).click();
  const sizes = await page.evaluate(async () => {
    const cache = await caches.open('atlas-board-arquivos');
    const urls = (await cache.keys()).map((r) => r.url).filter((u) => /\.(glb|mp3)$/.test(u));
    return Promise.all(urls.map(async (u) => (await (await fetch(u)).arrayBuffer()).byteLength));
  });
  expect(sizes.length).toBeGreaterThan(70);
  expect(Math.min(...sizes)).toBeGreaterThan(1000);
  await page.getByRole('button', { name: 'Ver em 3D' }).click();
  await page.waitForFunction(() => !!(window as unknown as { atlas: { view3d?: unknown } }).atlas.view3d);
});

test('download que falha avisa, guarda o que veio e continua depois', async ({ page }) => {
  await visit(page);
  site.edit = (p, b) => (p.endsWith('.mp3') ? null : b);
  await page.getByRole('button', { name: /Baixar 3D e sons/ }).click();
  await expect(page.getByRole('alert')).toContainText('Não foi possível baixar tudo', { timeout: 15_000 });
  site.edit = (_p, b) => b;
  await page.getByRole('button', { name: /Baixar 3D e sons/ }).click();
  await expect(status(page)).toContainText('Tudo pronto', { timeout: 15_000 });
  const glbs = site.requests.filter((p) => p.endsWith('.glb'));
  expect(new Set(glbs).size).toBe(glbs.length);
});

test('com internet abre a versão nova, e a aba antiga continua funcionando', async ({ page, context }) => {
  await visit(page);
  const cached = (re: string) => page.evaluate(async (r) => (
    (await (await caches.open('atlas-board-arquivos')).keys()).map((q) => q.url.split('/').pop()!).find((n) => new RegExp(r).test(n))
  ), re);
  const old = (await cached('^exampleMap-.*js$'))!;
  const renamed = 'exampleMap-NOVO1234.js';
  // Versão nova publicada: um arquivo mudou de nome e o antigo saiu do ar.
  site.alias = (p) => (p === `assets/${renamed}` ? `assets/${old}` : p);
  site.edit = (p, b) => {
    if (p === `assets/${old}`) return null;
    if (!/\.(js|html)$/.test(p)) return b;
    return Buffer.from(b.toString().replaceAll(old, renamed).replaceAll('<title>Atlas Board', '<title>Versão nova'));
  };

  const tab = await context.newPage();
  await tab.goto(site.url);
  await expect(tab).toHaveTitle('Versão nova');
  await expect.poll(() => cached(renamed), { timeout: 15_000 }).toBe(renamed);

  // A aba antiga ainda abre a parte que nunca tinha usado.
  await page.getByRole('button', { name: 'Fechar' }).click();
  await fileAction(page, 'Abrir mapa de exemplo');
  await page.getByRole('button', { name: 'Abrir exemplo' }).click();
  await expect(page.getByTestId('notice')).toContainText('Aberto:');

  // E a versão nova já abre sem internet.
  await site.stop();
  await tab.reload();
  await expect(tab).toHaveTitle('Versão nova');
  await ready(tab);
});
