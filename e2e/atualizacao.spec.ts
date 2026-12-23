import { expect, test, type Page } from '@playwright/test';

interface Fake { version: string; update: string | null; failDownload: boolean; calls: string[] }

/** Finge ser o app de desktop: responde às chamadas do Tauri que a página faz. */
async function asDesktop(page: Page, fake: Partial<Fake> = {}) {
  await page.addInitScript((opts) => {
    const saved = sessionStorage.getItem('fake');
    const state = saved ? JSON.parse(saved) : { version: '0.7.0', update: '0.8.0', failDownload: false, calls: [], ...opts };
    const keep = () => sessionStorage.setItem('fake', JSON.stringify(state));
    let next = 1;
    const callbacks = new Map<number, (m: unknown) => void>();
    const w = window as unknown as Record<string, unknown>;
    w.fake = state;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      transformCallback(cb: (m: unknown) => void) { callbacks.set(next, cb); return next++; },
      unregisterCallback(id: number) { callbacks.delete(id); },
      async invoke(cmd: string, args: { onEvent?: { id: number } }) {
        state.calls.push(cmd);
        keep();
        if (cmd === 'plugin:app|version') return state.version;
        if (cmd === 'initial_map_file') return { name: 'antigo.rpgmap', text: 'não abre' };
        if (cmd === 'plugin:updater|check') {
          return state.update ? { rid: 1, currentVersion: state.version, version: state.update, rawJson: {} } : null;
        }
        if (cmd === 'plugin:updater|download') {
          if (state.failDownload) throw new Error('sem internet');
          const send = callbacks.get(args.onEvent!.id)!;
          send({ index: 0, message: { event: 'Started', data: { contentLength: 100 } } });
          send({ index: 1, message: { event: 'Progress', data: { chunkLength: 40 } } });
          await new Promise((r) => { w.finishDownload = r; });
          return 2;
        }
        if (cmd === 'restart_app') {
          state.version = state.update;
          state.update = null;
          state.calls = [];
          keep();
          location.reload();
        }
        return null;
      },
    };
  }, fake);
  await page.goto('/');
  await page.waitForFunction(() => 'atlas' in window);
}

const calls = (page: Page) => page.evaluate(() => (window as unknown as { fake: Fake }).fake.calls);
const banner = (page: Page) => page.getByTestId('update-banner');

test('avisa da versão nova, instala e volta com o mesmo mapa', async ({ page }) => {
  await asDesktop(page);
  await expect(banner(page)).toContainText('Atlas Board 0.8.0 disponível');
  await banner(page).getByRole('button', { name: 'Atualizar agora' }).click();
  await expect(banner(page).getByRole('progressbar')).toHaveAttribute('value', '40');
  // Editado durante o download: não pode se perder.
  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: { editor: { addMap(o: object): void; doc: { options: object } } } }).atlas;
    editor.addMap({ ...editor.doc.options, name: 'Feito no download' });
    (window as unknown as { finishDownload(): void }).finishDownload();
  });
  await expect(page.getByTestId('notice')).toContainText('atualizado para a versão 0.8.0');
  await expect(page.getByTestId('map-info')).toContainText('Feito no download');
  // O arquivo com que o app foi aberto antes da atualização não volta por cima do mapa.
  expect(await calls(page)).not.toContain('initial_map_file');
  await expect(banner(page)).toBeHidden();
});

test('download que falha avisa e deixa tentar de novo', async ({ page }) => {
  await asDesktop(page, { failDownload: true });
  await banner(page).getByRole('button', { name: 'Atualizar agora' }).click();
  await expect(banner(page)).toContainText('Não foi possível baixar');
  await page.evaluate(() => { (window as unknown as { fake: Fake }).fake.failDownload = false; });
  await banner(page).getByRole('button', { name: 'Tentar de novo' }).click();
  await expect(banner(page)).toContainText('Baixando a versão 0.8.0');
});

test('não instala se o mapa não puder ser salvo', async ({ page }) => {
  await asDesktop(page);
  await banner(page).getByRole('button', { name: 'Atualizar agora' }).click();
  await expect(banner(page).getByRole('progressbar')).toBeVisible();
  await page.evaluate(() => {
    const full = () => { throw new DOMException('cheio', 'QuotaExceededError'); };
    IDBObjectStore.prototype.put = full;
    IDBObjectStore.prototype.add = full;
    Storage.prototype.setItem = full;
    const { editor } = (window as unknown as { atlas: { editor: { addMap(o: object): void; doc: { options: object } } } }).atlas;
    editor.addMap({ ...editor.doc.options, name: 'Sem espaço' });
    (window as unknown as { finishDownload(): void }).finishDownload();
  });
  await expect(page.getByTestId('save-alert')).toBeVisible();
  await page.getByRole('button', { name: 'Fechar aviso' }).click();
  await expect(banner(page)).toContainText('Não consegui salvar o mapa');
  expect(await calls(page)).not.toContain('plugin:updater|install');
});

test('"Depois" esconde o aviso, e o menu Arquivo procura de novo', async ({ page }) => {
  await asDesktop(page);
  await banner(page).getByRole('button', { name: 'Depois' }).click();
  await expect(banner(page)).toBeHidden();
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByRole('menuitem', { name: /Procurar atualizações/ }).click();
  await expect(banner(page)).toContainText('0.8.0 disponível');
});

test('sem versão nova, só responde quando a pessoa procura', async ({ page }) => {
  await asDesktop(page, { update: null });
  await expect.poll(() => calls(page)).toContain('plugin:updater|check');
  await expect(banner(page)).toBeHidden();
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByRole('menuitem', { name: /Procurar atualizações/ }).click();
  await expect(page.getByTestId('notice')).toContainText('Você já tem a versão mais recente');
});

test('no navegador não há aviso nem item de atualização', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await expect(page.getByRole('menuitem', { name: 'Exportar' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: /Procurar atualizações/ })).toHaveCount(0);
});
