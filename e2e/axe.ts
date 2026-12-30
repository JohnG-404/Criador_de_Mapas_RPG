import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/**
 * Roda o axe na tela como está e falha o teste se houver problema grave ou crítico.
 * É "soft": o teste segue e lista todas as telas com problema de uma vez.
 */
export async function checkA11y(page: Page, where: string) {
  // Espera as transições: no meio de um fade o contraste medido é outro.
  await page.evaluate(() => Promise.all(document.getAnimations()
    .filter((a) => a.effect?.getTiming().iterations !== Infinity)
    .map((a) => a.finished.catch(() => null))));
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}) ${n.target.join(' ')}: ${n.failureSummary?.replace(/\s+/g, ' ')}`));
  expect.soft(serious, `acessibilidade: ${where}`).toEqual([]);
}
