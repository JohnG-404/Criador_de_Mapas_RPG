import type { Page } from '@playwright/test';

/** Item do menu Arquivo (Novo mapa, Gerar, Abrir mapa de exemplo, Abrir, Salvar, Nuvem, Exportar). */
export async function fileAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

/** Item do menu Mesa ao vivo (Janela dos jogadores, Mostrar esta área, Sala online). */
export async function liveAction(page: Page, name: string) {
  await page.getByRole('button', { name: /^Mesa ao vivo/ }).click();
  await page.getByRole('menuitem', { name, exact: true }).click();
}

/** Aba da barra lateral direita (Campanha, Camadas, Dados, Iniciativa). */
export async function sideTab(page: Page, name: 'Campanha' | 'Camadas' | 'Dados' | 'Iniciativa') {
  await page.getByRole('tab', { name }).click();
}

/** Jogador diz o nome e pede; o mestre aceita (no aviso do mapa ou na janela Sala online, a que estiver aberta). */
export async function enterRoom(gm: Page, player: Page, name: string) {
  await player.getByTestId('join-card').getByLabel('Seu nome').fill(name);
  await player.getByRole('button', { name: 'Pedir para entrar' }).click();
  await gm.getByRole('button', { name: `Aceitar ${name} na sala` }).last().click();
}
