import { expect, test, type Page } from '@playwright/test';
import { enterRoom, liveAction, sideTab } from './ui';

type Sheet = { hp: number; conds?: string[]; attacks?: { name: string; roll: string; dmg: string }[] };
type Win = {
  atlas: {
    editor: {
      setTokenTemplate(k: string): void;
      pointerDown(p: { x: number; y: number }): void;
      pointerUp(): void;
      selectToken(id: string): void;
      updateTokenSheet(p: Partial<Sheet>): void;
      doc: { tokens: { all(): { id: string; template?: string; sheet: Sheet }[] } };
    };
  };
};

/** Põe os tokens e troca o ataque do goblin por um que não depende da sorte (sem teste, 5 a 6 de dano). */
async function scene(page: Page, attack = { name: 'Sopro', roll: '', dmg: '1d2+4' }) {
  await expect(page.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await page.evaluate((attack) => {
    const { editor } = (window as unknown as Win).atlas;
    for (const [tpl, x, y] of [['goblin', 400, 300], ['guerreiro', 464, 300], ['mago', 700, 300]] as const) {
      editor.setTokenTemplate(tpl); editor.pointerDown({ x, y }); editor.pointerUp();
    }
    const id = (k: string) => editor.doc.tokens.all().find((t) => t.template === k)!.id;
    editor.selectToken(id('goblin'));
    editor.updateTokenSheet({ attacks: [attack] });
  }, attack);
}
const sheetOf = (page: Page, key: string) => page.evaluate((k) => (window as unknown as Win).atlas.editor.doc.tokens.all().find((t) => t.template === k)!.sheet, key);
const select = (page: Page, key: string) => page.evaluate((k) => {
  const { editor } = (window as unknown as Win).atlas;
  editor.selectToken(editor.doc.tokens.all().find((t) => t.template === k)!.id);
}, key);

test.beforeEach(async ({ context }) => {
  await context.addInitScript(() => {
    (window as unknown as { __atlasFakeRealtime: boolean }).__atlasFakeRealtime = true;
    localStorage.setItem('atlas-board:dados-3d', 'desligado');
  });
});

test('ataque pela ficha: escolhe alvos, tira o PV e desfaz; tudo pelo teclado', async ({ page }) => {
  await page.goto('/');
  await scene(page);
  await page.getByRole('button', { name: /Ficha completa/ }).click();
  await page.getByRole('button', { name: 'Atacar um alvo com Sopro' }).press('Enter');
  const picker = page.getByTestId('attack-picker');
  await expect(picker).toBeVisible();
  await expect(page.getByTestId('sheet-dialog')).toHaveCount(0);
  await expect(picker.getByRole('heading')).toBeFocused();
  // Mais perto primeiro; sem teste, aceita vários alvos.
  await expect(picker.locator('.target-info strong')).toHaveText(['Guerreiro', 'Mago']);
  await picker.getByRole('checkbox', { name: /Guerreiro/ }).press('Space');
  await picker.getByRole('checkbox', { name: /Mago/ }).press('Space');
  await picker.getByRole('button', { name: 'Atacar 2 alvos' }).press('Enter');
  await expect(picker).toHaveCount(0);
  const [g, m] = [await sheetOf(page, 'guerreiro'), await sheetOf(page, 'mago')];
  expect([6, 7]).toContain(g.hp);
  expect(12 - g.hp).toBe(8 - m.hp);
  const results = page.getByTestId('combat-result');
  await expect(results).toHaveCount(2);
  await expect(results.first()).toContainText(`(12 → ${g.hp})`);
  await results.first().getByRole('button', { name: /Desfazer/ }).click();
  await expect(results.first()).toContainText('Desfeito');
  expect((await sheetOf(page, 'guerreiro')).hp).toBe(12);
  expect((await sheetOf(page, 'mago')).hp).toBe(m.hp);
});

test('alvo tocado no mapa e Esc cancela', async ({ page }) => {
  await page.goto('/');
  await scene(page, { name: 'Cimitarra', roll: '1d20+4', dmg: '1d6' });
  const start = async () => {
    await page.getByRole('button', { name: /Ficha completa/ }).click();
    await page.getByRole('button', { name: 'Atacar um alvo com Cimitarra' }).click();
  };
  await start();
  const picker = page.getByTestId('attack-picker');
  await expect(picker.getByRole('button', { name: 'Atacar', exact: true })).toBeDisabled();
  await select(page, 'mago');
  await expect(picker.getByRole('radio', { name: /Mago/ })).toBeChecked();
  await select(page, 'guerreiro');
  await expect(picker.getByRole('radio', { name: /Guerreiro/ })).toBeChecked();
  await expect(picker.getByRole('radio', { name: /Mago/ })).not.toBeChecked();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  expect((await sheetOf(page, 'guerreiro')).hp).toBe(12);
});

test('condições: mudam a rolagem, têm duração e aceitam efeito próprio', async ({ page }) => {
  await page.goto('/');
  await scene(page, { name: 'Cimitarra', roll: '1d20+4', dmg: '1d6' });
  await sideTab(page, 'Dados');
  await page.getByRole('button', { name: /Ficha completa/ }).click();
  const sheet = page.getByTestId('sheet-dialog');
  await sheet.getByRole('button', { name: 'Envenenado', exact: true }).click();
  await expect(sheet.getByTestId('active-effects')).toContainText('Desvantagem em ataques');
  await expect(sheet.getByText('2d20kl1+4 · desvantagem (Envenenado)')).toBeVisible();
  await sheet.getByRole('button', { name: '🎲 Teste' }).click();
  await expect(page.getByTestId('roll').first()).toContainText('2d20kl1');
  await sheet.getByRole('button', { name: 'Tirar o efeito Envenenado' }).click();
  await sheet.getByRole('button', { name: '🎲 Teste' }).click();
  await expect(page.getByTestId('roll').first()).toContainText('1d20');

  await sheet.getByRole('button', { name: '+ Efeito próprio' }).click();
  const form = sheet.getByRole('form', { name: 'Novo efeito' });
  await form.getByLabel('Nome do efeito').fill('Maldição da bruxa');
  await form.getByLabel('Bônus na CA').fill('-2');
  await form.getByLabel('Rodadas').fill('3');
  await expect(form.getByRole('status')).toHaveText('−2 na CA.');
  await form.getByRole('button', { name: 'Criar e aplicar' }).click();
  await expect(sheet.getByTestId('effective')).toContainText('CA 13');
  await expect(sheet.getByLabel(/Rodadas de Maldição da bruxa/)).toHaveValue('3');
});

test('mestre confirma, dano por rodada e vez pulada na iniciativa; o jogador vê o resultado', async ({ context }) => {
  test.slow();
  const gm = await context.newPage();
  await gm.goto('/');
  await scene(gm);
  await liveAction(gm, 'Sala online');
  await gm.getByRole('button', { name: 'Abrir sala' }).click();
  const link = await gm.getByTestId('room-link').inputValue();
  await gm.getByRole('button', { name: 'Fechar' }).click();
  const player = await context.newPage();
  await player.goto(link.replace(/^https?:\/\/[^/]+/, ''));
  await expect(player.locator('canvas[data-testid="map-canvas"]')).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await enterRoom(gm, player, 'Ana');
  await player.getByRole('tab', { name: 'Iniciativa' }).click();

  await select(gm, 'mago');
  await gm.evaluate(() => (window as unknown as Win).atlas.editor.updateTokenSheet({ conds: ['Sangrando', 'Paralisado'] }));
  await sideTab(gm, 'Iniciativa');
  await gm.getByRole('button', { name: /Rolar iniciativa/ }).click();
  // Ordem conhecida: goblin, mago, guerreiro.
  for (const [name, v] of [['Goblin', '90'], ['Mago', '80'], ['Guerreiro', '70']]) {
    await gm.getByLabel(`Iniciativa de ${name}`).fill(v);
    await gm.getByLabel(`Iniciativa de ${name}`).press('Enter');
  }
  const active = gm.locator('.ini-row.active');
  while (!(await active.innerText()).includes('Goblin')) await gm.getByRole('button', { name: /Próxima/ }).click();
  await gm.evaluate(() => (window as unknown as Win).atlas.editor.updateTokenSheet({ hp: 8 }));

  // Mestre confirma: nada muda até ajustar e aplicar.
  await gm.getByRole('checkbox', { name: /Confirmar cada dano/ }).check();
  await gm.getByRole('button', { name: '⚔ Sopro' }).click();
  await gm.getByRole('checkbox', { name: /Guerreiro/ }).check();
  await gm.getByRole('button', { name: 'Atacar', exact: true }).click();
  expect((await sheetOf(gm, 'guerreiro')).hp).toBe(12);
  await gm.getByLabel('Dano em Guerreiro', { exact: true }).fill('4');
  await gm.getByRole('button', { name: 'Aplicar em Guerreiro' }).click();
  expect((await sheetOf(gm, 'guerreiro')).hp).toBe(8);
  await expect(player.getByTestId('ini-row').filter({ hasText: 'Guerreiro' })).toContainText('PV 8/12');

  // Automático de novo: o mago sangra e, paralisado, é pulado.
  await gm.getByRole('checkbox', { name: /Confirmar cada dano/ }).uncheck();
  const before = (await sheetOf(gm, 'mago')).hp;
  await gm.getByRole('button', { name: /Próxima/ }).click();
  await expect(active).toContainText('Guerreiro');
  await gm.getByText(/Registro do combate/).click();
  await expect(gm.locator('.combat-log')).toContainText('Mago perde a vez (Paralisado).');
  expect((await sheetOf(gm, 'mago')).hp).toBeLessThan(before);
  await gm.getByRole('button', { name: /Tirar Paralisado de Mago/ }).click();
  await expect(player.getByTestId('ini-row').filter({ hasText: 'Mago' })).not.toContainText('Paralisado');
  // O jogador não tem como tirar condições nem atacar por aqui.
  await expect(player.getByRole('button', { name: /^Tirar/ })).toHaveCount(0);
});
