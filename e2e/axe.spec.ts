import { expect, test, type Page } from '@playwright/test';
import { checkA11y } from './axe';
import { fileAction, liveAction, sideTab } from './ui';

// Cada tela, painel e diálogo passa pelo axe. Diálogo ou painel novo entra aqui.

type Win = {
  atlas: {
    editor: {
      setTool(t: string): void;
      setTokenTemplate(k: string): void;
      pointerDown(p: { x: number; y: number }): void;
      pointerMove(p: { x: number; y: number }): void;
      pointerUp(): void;
      selectToken(id: string): void;
      updateTokenSheet(patch: Record<string, unknown>): void;
      copySelection(): void;
      startPaste(): void;
      doc: { tokens: { all(): { id: string }[] } };
    };
  };
};

// Cada teste olha muitas telas: no CI, sem placa de vídeo, passa fácil dos 30 s.
test.describe.configure({ timeout: 120_000 });

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    // Sem acesso ao Supabase nos testes: nuvem e sala são simuladas no navegador.
    const w = window as unknown as { __atlasFakeCloud: boolean; __atlasFakeRealtime: boolean };
    w.__atlasFakeCloud = true;
    w.__atlasFakeRealtime = true;
    localStorage.setItem('atlas-board:dados-3d', 'desligado');
  });
});

const ready = (page: Page) => expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });

async function open(page: Page, url = '/') {
  await page.goto(url);
  await ready(page);
}

/** Um clique ou arrasto direto no editor, em coordenadas do mapa. */
async function stroke(page: Page, tool: string, ...points: [number, number][]) {
  await page.evaluate(({ tool, points }) => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTool(tool);
    const [first, ...rest] = points.map(([x, y]) => ({ x, y }));
    editor.pointerDown(first);
    for (const p of rest) editor.pointerMove(p);
    editor.pointerUp();
  }, { tool, points });
}

async function close(page: Page, name: string | RegExp) {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name })).toBeHidden();
}

test('axe: editor, ferramentas e menus', async ({ page }) => {
  await open(page);
  await checkA11y(page, 'editor');
  const tools = await page.getByRole('navigation', { name: 'Ferramentas' }).getByRole('radio').all();
  expect(tools.length).toBeGreaterThanOrEqual(18);
  for (const tool of tools) {
    await tool.click();
    await checkA11y(page, `ferramenta ${await tool.getAttribute('aria-label')}`);
  }
  for (const menu of ['Arquivo', /^Mesa ao vivo/]) {
    await page.getByRole('button', { name: menu }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    await checkA11y(page, `menu ${menu}`);
    await page.keyboard.press('Escape');
  }
  await page.getByTestId('map-switcher').click();
  await checkA11y(page, 'seletor de mapa');
  await close(page, 'Trocar de mapa');
  await page.keyboard.press('Control+k');
  await checkA11y(page, 'buscar ação');
  await close(page, 'Buscar ação');
});

test('axe: painéis do lado, seleção e ficha', async ({ page }) => {
  await open(page);
  await page.evaluate(() => (window as unknown as Win).atlas.editor.setTokenTemplate('goblin'));
  await stroke(page, 'token', [400, 300]);
  await stroke(page, 'note', [300, 300]);
  await stroke(page, 'label', [500, 200]);
  await stroke(page, 'light', [200, 200]);
  await stroke(page, 'path', [100, 500], [300, 520]);
  await stroke(page, 'path', [300, 520]);
  await page.keyboard.press('Enter');
  for (const tab of ['Campanha', 'Camadas', 'Dados', 'Iniciativa'] as const) {
    await sideTab(page, tab);
    await checkA11y(page, `aba ${tab}`);
  }
  await page.getByRole('button', { name: /Rolar iniciativa/ }).click();
  await checkA11y(page, 'iniciativa em combate');
  await sideTab(page, 'Dados');
  await page.getByRole('button', { name: 'Rolar d20' }).click();
  await checkA11y(page, 'dados com rolagem');

  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.setTool('select');
    editor.selectToken(editor.doc.tokens.all()[0].id);
  });
  await checkA11y(page, 'token selecionado');
  await page.getByRole('button', { name: /Ficha completa/ }).click();
  await expect(page.getByTestId('sheet-dialog')).toBeVisible();
  await checkA11y(page, 'ficha completa');
  await page.getByRole('button', { name: 'Fechar ficha' }).click();

  await stroke(page, 'select', [500, 200]);
  await checkA11y(page, 'rótulo selecionado');
  await stroke(page, 'select', [300, 300]);
  await checkA11y(page, 'nota selecionada');
  await stroke(page, 'select', [50, 50], [700, 600]);
  await checkA11y(page, 'área selecionada');
  await page.getByRole('button', { name: 'Gerar nesta área…' }).click();
  await checkA11y(page, 'gerar na área');
  await close(page, 'Gerar na área');
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    editor.copySelection();
    editor.startPaste();
  });
  await checkA11y(page, 'colando');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Ver em 3D' }).click();
  await expect(page.getByRole('button', { name: 'Ver em 3D' })).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(1500);
  await checkA11y(page, 'vista 3D');
});

test('axe: combate, ataque e condições', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const { editor } = (window as unknown as Win).atlas;
    for (const [tpl, x] of [['guerreiro', 464], ['goblin', 400]] as const) {
      editor.setTokenTemplate(tpl);
      editor.setTool('token');
      editor.pointerDown({ x, y: 300 });
      editor.pointerUp();
    }
    editor.selectToken(editor.doc.tokens.all()[1].id);
    // Sem teste de acerto: o dano acontece sempre.
    editor.updateTokenSheet({ conds: ['Envenenado'], attacks: [{ name: 'Sopro', roll: '', dmg: '1d2' }] });
  });
  await page.getByRole('button', { name: /Ficha completa/ }).click();
  const sheet = page.getByTestId('sheet-dialog');
  await expect(sheet.getByTestId('active-effects')).toBeVisible();
  await checkA11y(page, 'ficha com condição');
  await sheet.getByRole('button', { name: '+ Efeito próprio' }).click();
  await expect(sheet.getByRole('form', { name: 'Novo efeito' })).toBeVisible();
  await checkA11y(page, 'novo efeito');
  await page.getByRole('button', { name: 'Fechar ficha' }).click();

  await sideTab(page, 'Iniciativa');
  await page.getByRole('button', { name: /Rolar iniciativa/ }).click();
  await page.getByRole('checkbox', { name: /Confirmar cada dano/ }).check();
  const active = page.locator('.ini-row.active');
  while (!(await active.innerText()).includes('Goblin')) await page.getByRole('button', { name: /Próxima/ }).click();
  await page.getByRole('button', { name: '⚔ Sopro' }).click();
  const picker = page.getByTestId('attack-picker');
  await picker.getByRole('checkbox', { name: /Guerreiro/ }).check();
  await checkA11y(page, 'escolher o alvo');
  await picker.getByRole('button', { name: 'Atacar', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Aplicar em Guerreiro' })).toBeVisible();
  await checkA11y(page, 'dano à espera do mestre');
  await page.getByRole('button', { name: 'Aplicar em Guerreiro' }).click();
  await expect(page.getByTestId('combat-result')).toHaveCount(1);
  await checkA11y(page, 'resultado do ataque');
  await page.getByText(/Registro do combate/).click();
  await expect(page.locator('.combat-log')).toBeVisible();
  await checkA11y(page, 'registro do combate');
});

test('axe: levar Meus tokens para a conta', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('atlas-board:fake-session', '{"id":"u1","email":"ana@exemplo.com"}'));
  await open(page);
  await page.keyboard.press('t');
  await expect(page.getByTestId('my-tokens')).toContainText('na sua conta');
  // Como se tivesse sido guardado antes de entrar na conta.
  await page.evaluate(() => new Promise<void>((resolve, reject) => {
    const r = indexedDB.open('atlas-board-tokens');
    r.onerror = () => reject(r.error);
    r.onsuccess = () => {
      const tx = r.result.transaction('tokens', 'readwrite');
      tx.objectStore('tokens').put({ id: 'tk-a', name: 'Lyra', kind: 'npc', sheet: { hp: 5, hpMax: 5, def: 10 } });
      tx.oncomplete = () => { new BroadcastChannel('atlas-board-tokens').postMessage('mudou'); resolve(); };
    };
  }));
  await expect(page.getByRole('button', { name: 'Guardar na conta' })).toBeVisible();
  await checkA11y(page, 'aviso de tokens só neste navegador');
});

test('axe: diálogos', async ({ page }) => {
  await open(page);
  for (const item of ['Novo mapa', 'Gerar', 'Abrir mapa de exemplo', 'Primeiros passos', 'Versões anteriores', 'Exportar', 'Usar sem internet', 'Copiar relatório de erro']) {
    await fileAction(page, item);
    await expect(page.locator('dialog[open]')).toBeVisible();
    await checkA11y(page, item);
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
  }
  await page.getByRole('tab', { name: 'Campanha' }).click();
  await page.getByRole('button', { name: 'Adicionar mapa' }).click();
  await checkA11y(page, 'novo mapa na campanha');
  await page.keyboard.press('Escape');

  await liveAction(page, 'Cartão de revelação');
  await page.getByRole('dialog', { name: 'Cartão de revelação' }).getByLabel('Texto').fill('Uma carta selada.');
  await checkA11y(page, 'cartão de revelação');
  await page.getByRole('button', { name: 'Mostrar aos jogadores' }).click();
  await checkA11y(page, 'aviso de cartão à mostra');

  await page.getByRole('button', { name: 'Acessibilidade', exact: true }).click();
  await checkA11y(page, 'acessibilidade');
  await page.getByRole('checkbox', { name: 'Alto contraste' }).check({ force: true });
  await checkA11y(page, 'acessibilidade em alto contraste');
  await page.keyboard.press('Escape');
  await checkA11y(page, 'editor em alto contraste');
});

test('axe: conta e nuvem', async ({ page }) => {
  await open(page);
  await page.getByTestId('account-button').click();
  await checkA11y(page, 'entrar');
  await page.getByRole('tab', { name: 'Criar conta' }).click();
  await checkA11y(page, 'criar conta');
  await page.getByLabel('E-mail', { exact: true }).fill('ana@exemplo.com');
  await page.getByLabel('Senha').fill('segredo123');
  await page.locator('dialog').getByRole('button', { name: 'Criar conta', exact: true }).click();
  await expect(page.getByTestId('account-button')).toHaveText('ana');
  await page.getByTestId('account-button').click();
  await checkA11y(page, 'minha conta');
  await page.keyboard.press('Escape');

  await fileAction(page, 'Nuvem');
  await checkA11y(page, 'nuvem sem o mapa');
  await page.getByRole('button', { name: 'Salvar na nuvem' }).click();
  await expect(page.getByTestId('link-access')).toBeVisible();
  await page.getByLabel('E-mail para convidar').fill('bia@exemplo.com');
  await page.getByRole('button', { name: 'Convidar' }).click();
  await page.getByTestId('link-access').selectOption('view');
  await checkA11y(page, 'nuvem com o mapa compartilhado');
});

test('axe: sala online, mestre e jogador no celular', async ({ context }) => {
  const gm = await context.newPage();
  await open(gm);
  await gm.evaluate(() => (window as unknown as Win).atlas.editor.setTokenTemplate('goblin'));
  await stroke(gm, 'token', [500, 300]);
  await gm.evaluate(() => (window as unknown as Win).atlas.editor.setTokenTemplate('guerreiro'));
  await stroke(gm, 'token', [400, 300]);
  await gm.evaluate(() => (window as unknown as Win).atlas.editor.updateTokenSheet({ hp: 2, conds: ['Caído'] }));
  await liveAction(gm, 'Sala online');
  await checkA11y(gm, 'sala online fechada');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = (await gm.getByTestId('room-link').inputValue()).replace(/^https?:\/\/[^/]+/, '');
  await checkA11y(gm, 'sala online aberta');

  const player = await context.newPage();
  await player.setViewportSize({ width: 390, height: 780 });
  await open(player, link);
  await checkA11y(player, 'pedido de entrada');
  await player.getByTestId('join-card').getByLabel('Seu nome').fill('Ana');
  await player.getByRole('button', { name: 'Pedir para entrar' }).click();
  await checkA11y(player, 'esperando o mestre');
  await checkA11y(gm, 'pedido na janela do mestre');
  await gm.getByRole('button', { name: 'Aceitar Ana na sala' }).last().click();
  await expect(player.getByTestId('table-dock')).toBeAttached();
  await gm.getByRole('button', { name: 'Fechar' }).click();
  await checkA11y(player, 'jogador na sala');
  // Com um personagem escolhido, a aba Ficha entra na lista.
  await player.getByRole('button', { name: 'Guerreiro' }).click();
  await player.getByRole('button', { name: 'Minha ficha' }).click();
  await expect(player.getByTestId('player-sheet')).toContainText('Caído');
  await player.getByRole('button', { name: 'Mostrar todas as perícias' }).click();
  await player.getByRole('button', { name: /^Atacar um alvo/ }).first().click();
  await player.getByTestId('player-attack').getByRole('radio', { name: /^Goblin/ }).check();
  await checkA11y(player, 'jogador, escolha do alvo');
  await player.getByRole('button', { name: 'Confirmar ataque' }).click();
  await expect(player.getByTestId('sheet-last')).toContainText('Guerreiro → Goblin');
  for (const tab of await player.getByRole('tab').all()) {
    if (!(await tab.isVisible())) continue;
    await tab.click();
    await checkA11y(player, `jogador, aba ${await tab.textContent()}`);
  }

  await liveAction(gm, 'Cartão de revelação');
  await gm.getByRole('dialog', { name: 'Cartão de revelação' }).getByLabel('Texto').fill('Uma carta selada.');
  await gm.getByRole('button', { name: 'Mostrar aos jogadores' }).click();
  await expect(player.getByRole('dialog', { name: 'Cartão do mestre' })).toBeVisible();
  await checkA11y(player, 'cartão na tela do jogador');
});

test('axe: janela dos jogadores', async ({ page }) => {
  await open(page, '/?jogador');
  await checkA11y(page, 'janela dos jogadores');
});

test('axe: modo tablet', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
  const page = await context.newPage();
  await open(page);
  const bar = page.getByRole('navigation', { name: 'Mesa no tablet' });
  for (const name of ['Selecionar', 'Névoa', 'Régua', 'Apontar', 'Iniciativa', 'Mais']) {
    await bar.getByRole('button', { name, exact: true }).click();
    await checkA11y(page, `tablet, ${name}`);
  }
  await context.close();
});

test('axe: celular', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await open(page);
  await checkA11y(page, 'celular');
  const bar = page.getByRole('navigation', { name: 'Painéis' });
  for (const name of [/^Ferramenta:/, 'Opções', 'Campanha', 'Mesa', 'Camadas']) {
    const button = bar.getByRole('button', { name });
    await button.click();
    await checkA11y(page, `celular, ${name}`);
    await button.click();
  }
  await page.getByRole('button', { name: 'Menu' }).click();
  await checkA11y(page, 'celular, menu');
});

test('axe: Meus tokens e assistente de token novo', async ({ page }) => {
  await open(page);
  await page.keyboard.press('t');
  await page.getByTestId('my-tokens').getByRole('button', { name: 'Novo token' }).click();
  const dialog = page.getByTestId('token-dialog');
  await checkA11y(page, 'token novo, imagem');
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByLabel('Nome').fill('Lyra');
  await checkA11y(page, 'token novo, quem é');
  await dialog.getByRole('button', { name: 'Avançar' }).click();
  await dialog.getByLabel('A partir de um modelo pronto').check();
  await checkA11y(page, 'token novo, ficha');
  await dialog.getByRole('button', { name: /Ficha completa/ }).click();
  await checkA11y(page, 'token novo, ficha completa');
  await page.getByRole('button', { name: 'Fechar ficha' }).click();
  await dialog.getByRole('button', { name: 'Salvar em Meus tokens' }).click();
  await checkA11y(page, 'Meus tokens com um token');
  await page.getByRole('button', { name: 'Opções de Lyra' }).click();
  await checkA11y(page, 'menu de um token');
  await page.getByRole('menuitem', { name: 'Apagar…' }).click();
  await checkA11y(page, 'apagar token');
});
