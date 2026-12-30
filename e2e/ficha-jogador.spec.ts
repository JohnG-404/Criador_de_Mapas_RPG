import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { enterRoom, liveAction } from './ui';

type P = { x: number; y: number };
type Tok = { id: string; name: string; sheet?: Record<string, unknown> };
type Win = {
  atlas: {
    editor: {
      setTool(t: string): void; setTokenTemplate(t: string | null): void; pointerDown(p: P): void; pointerUp(): void;
      selectToken(id: string): void; updateTokenSheet(patch: Record<string, unknown>): void;
      doc: { tokens: { all(): Tok[] } };
    };
  };
};
const ready = (p: Page) => expect(p.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
const edit = (p: Page, name: string, patch: Record<string, unknown>) => p.evaluate(([n, s]) => {
  const { editor } = (window as unknown as Win).atlas;
  editor.selectToken(editor.doc.tokens.all().find((t) => t.name === n)!.id);
  editor.updateTokenSheet(s as Record<string, unknown>);
}, [name, patch] as const);

/** Mestre com os tokens pedidos no mapa e a sala aberta; Ana já dentro. */
async function table(context: BrowserContext, templates: string[]) {
  await context.addInitScript(() => {
    (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true;
    localStorage.setItem('atlas-board:dados-3d', 'desligado');
  });
  const gm = await context.newPage();
  await gm.goto('/');
  await ready(gm);
  await gm.evaluate((list) => {
    const { editor } = (window as unknown as Win).atlas;
    list.forEach((tpl, i) => { editor.setTokenTemplate(tpl); editor.pointerDown({ x: 656 + i * 64, y: 400 }); editor.pointerUp(); });
    editor.setTool('select');
  }, templates);
  await gm.setViewportSize({ width: 1280, height: 800 });
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();
  const player = await context.newPage();
  await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await ready(player);
  await enterRoom(gm, player, 'Ana');
  await gm.getByRole('button', { name: 'Fechar' }).click();
  return { gm, player };
}

test('sala online: o jogador vê a própria ficha, rola por ela e não recebe a dos inimigos', async ({ context }, info) => {
  test.setTimeout(90_000);
  const { gm, player } = await table(context, ['guerreiro', 'goblin']);
  await edit(gm, 'Guerreiro', { notes: 'É o herdeiro perdido' });
  // Sem personagem, não há ficha.
  await expect(player.getByRole('tab', { name: 'Ficha' })).toHaveCount(0);
  await player.getByRole('button', { name: 'Guerreiro' }).click();
  await player.getByRole('button', { name: 'Minha ficha' }).click();
  const sheet = player.getByTestId('player-sheet');
  await expect(sheet.getByRole('heading', { name: 'Guerreiro' })).toBeVisible();
  await expect(player.getByRole('button', { name: 'Fechar painel da mesa' })).toBeInViewport({ ratio: 1 });
  await expect(sheet).toContainText('12 / 12');
  await expect(sheet).toContainText('Espada longa');
  // Só leitura, e sem as notas do mestre.
  await expect(sheet.locator('input, select, textarea')).toHaveCount(0);
  await expect(sheet).not.toContainText('herdeiro');

  // O mestre muda a ficha e ela muda na tela do jogador.
  await edit(gm, 'Guerreiro', { hp: 2, conds: ['Envenenado'] });
  await expect(sheet).toContainText('2 / 12');
  await expect(sheet).toContainText('Crítico');
  await expect(sheet.getByRole('list', { name: 'Condições ativas' })).toContainText('Envenenado');
  await expect(sheet.getByRole('list', { name: 'Condições ativas' })).toContainText('Desvantagem em ataques');

  // Rola pelo teclado; o resultado aparece na ficha e na crônica do mestre.
  // A condição entra na rolagem, e o botão diz por quê.
  await sheet.getByRole('button', { name: /^Rolar Espada longa: 2d20↓\+5\s*, desvantagem \(Envenenado\)$/ }).focus();
  await player.keyboard.press('Enter');
  await expect(player.getByTestId('sheet-last')).toHaveText(/^Espada longa: \d+$/);
  await gm.getByRole('tab', { name: 'Dados' }).click();
  await expect(gm.getByText('Guerreiro · Espada longa')).toBeVisible();
  await expect(sheet.getByRole('button', { name: /^Rolar Arcanismo/ })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Mostrar todas as perícias' }).click();
  await expect(sheet.getByRole('button', { name: /^Rolar Arcanismo/ })).toBeVisible();
  await player.screenshot({ path: info.outputPath('ficha.png') });

  // Do inimigo só chega o que aparece no mapa.
  const goblin = await player.evaluate(() => (window as unknown as Win).atlas.editor.doc.tokens.all().find((t) => t.name === 'Goblin')!.sheet);
  expect(goblin).toEqual({ hp: 1, hpMax: 1, def: 0, move: 0, sys: 'dnd' });

  // Largou o personagem: a ficha some.
  await player.getByRole('tab', { name: 'Personagem' }).click();
  await player.getByRole('button', { name: 'Trocar de personagem' }).click();
  await expect(player.getByRole('tab', { name: 'Ficha' })).toHaveCount(0);
});

test('sala online no celular: a ficha de horror cabe na tela e abre com o painel fechado', async ({ browser }, info) => {
  test.setTimeout(90_000);
  const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const { gm, player } = await table(context, ['policial', 'possuido']);
  await player.getByRole('button', { name: 'Policial' }).tap();
  // A escolha fecha o painel; o atalho leva direto à ficha.
  await expect(player.getByTestId('table-dock')).toHaveCount(0);
  // O atalho não cobre o botão Mesa.
  await player.getByRole('button', { name: 'Mesa', exact: false }).tap();
  await expect(player.getByTestId('character-panel')).toBeVisible();
  await player.getByRole('button', { name: 'Fechar painel da mesa' }).tap();
  await player.getByRole('button', { name: 'Minha ficha' }).tap();
  const sheet = player.getByTestId('player-sheet');
  await edit(gm, 'Policial', { san: 5 });
  await expect(sheet).toContainText('5 / 14');
  await expect(sheet.getByRole('button', { name: 'Rolar Pontaria: 2d20+10' })).toBeVisible();
  // Nada passa da largura da tela.
  expect(await player.getByTestId('table-dock').evaluate((el) => [...el.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0);
  await player.screenshot({ path: info.outputPath('ficha-celular.png') });
  // O ataque inteiro cabe no celular.
  await sheet.getByRole('button', { name: /^Atacar um alvo/ }).first().tap();
  await player.getByTestId('player-attack').getByRole('radio').first().tap();
  expect(await player.getByTestId('table-dock').evaluate((el) => [...el.querySelectorAll('*')].filter((c) => c.getBoundingClientRect().right > innerWidth + 1).length)).toBe(0);
  await player.screenshot({ path: info.outputPath('alvo-celular.png') });
  await player.getByRole('button', { name: 'Confirmar ataque' }).tap();
  await expect(player.getByTestId('sheet-last')).toContainText(/→ .+: \d+, (acertou|crítico|errou)/);
  await context.close();
});

test('sala online: o jogador ataca um alvo, o mestre vê o resultado e o PV do inimigo não vaza', async ({ context }, info) => {
  test.setTimeout(90_000);
  const { gm, player } = await table(context, ['guerreiro', 'goblin', 'ogro']);
  // Teste que quase sempre acerta; o Sopro não tem teste e pega vários alvos.
  await edit(gm, 'Guerreiro', { attacks: [{ name: 'Espada', roll: '1d20+90', dmg: '1d4+1' }, { name: 'Sopro', roll: '', dmg: '1d4+1' }] });
  await edit(gm, 'Goblin', { hp: 50, hpMax: 50 });
  const hp = (name: string) => gm.evaluate((n) => (window as unknown as Win).atlas.editor.doc.tokens.all().find((t) => t.name === n)!.sheet!.hp as number, name);
  const ogre = await hp('Ogro');
  await player.getByRole('button', { name: 'Guerreiro' }).click();
  await player.getByRole('button', { name: 'Minha ficha' }).click();
  const last = player.getByTestId('sheet-last');

  // Escape cancela e devolve o foco ao botão.
  const go = player.getByRole('button', { name: 'Atacar um alvo com Espada' });
  await go.click();
  const picker = player.getByTestId('player-attack');
  await expect(picker).toBeFocused();
  await player.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(go).toBeFocused();

  // Tudo pelo teclado. O mais perto vem primeiro, sem PV nem CA.
  await player.keyboard.press('Enter');
  await expect(picker.getByRole('listitem')).toHaveCount(2);
  await expect(picker.getByRole('listitem').first()).toContainText('Goblin');
  await expect(picker).toContainText('a leste');
  await expect(picker).not.toContainText(/PV|CA/);
  await expect(picker.getByRole('button', { name: 'Confirmar ataque' })).toBeDisabled();
  await player.keyboard.press('Tab');
  await player.keyboard.press('Space');
  await player.screenshot({ path: info.outputPath('alvo.png') });
  await picker.getByRole('button', { name: 'Confirmar ataque' }).press('Enter');
  await expect(last).toContainText(/Guerreiro → Goblin: \d+, (acertou|crítico|errou)\./);
  await expect(gm.getByTestId('combat-result')).toContainText('Guerreiro ataca Goblin com Espada');

  // Em área, com metade para quem passou na salvaguarda.
  const before = await hp('Goblin');
  await player.getByRole('button', { name: 'Atacar um alvo com Sopro' }).click();
  await picker.getByRole('checkbox', { name: /^Goblin/ }).check();
  await picker.getByRole('checkbox', { name: /^Ogro/ }).check();
  await picker.getByRole('checkbox', { name: 'Metade do dano em Ogro' }).check();
  await picker.getByRole('button', { name: 'Atacar 2 alvos' }).click();
  await expect(last).toContainText(/^Dano · Sopro: \d\./);
  const dealt = before - await hp('Goblin');
  expect(dealt).toBeGreaterThan(1);
  expect(await hp('Ogro')).toBe(ogre - Math.floor(dealt / 2));
  const seen = await player.evaluate(() => (window as unknown as Win).atlas.editor.doc.tokens.all().find((t) => t.name === 'Goblin')!.sheet);
  expect(seen).toMatchObject({ hp: 1, hpMax: 1, def: 0 });

  // Com o mestre confirmando cada dano, o jogador fica sabendo que falta ele.
  await gm.getByRole('tab', { name: 'Iniciativa' }).click();
  await gm.getByLabel('Confirmar cada dano antes de aplicar').check();
  await player.getByRole('button', { name: 'Atacar um alvo com Sopro' }).click();
  await picker.getByRole('checkbox', { name: /^Goblin/ }).check();
  await picker.getByRole('button', { name: 'Confirmar ataque' }).click();
  await expect(last).toContainText('O mestre vai confirmar o dano.');
  await expect(gm.getByTestId('pending-hit')).toContainText('Guerreiro ataca Goblin com Sopro');
  expect(await hp('Goblin')).toBe(before - dealt);
});
