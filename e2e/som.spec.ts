import { expect, test, type Page } from '@playwright/test';
import { liveAction } from './ui';

const canvas = (page: Page) => page.locator('canvas[data-testid="map-canvas"]');
const toggle = (page: Page) => page.getByTestId('sound-toggle');

/** Mede o que sai de cada AudioContext, sem depender de placa de som. */
async function listen(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { soundLevel: () => number };
    const meters: AnalyserNode[] = [];
    const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode, ...rest: number[]) => AudioNode;
    AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode, ...rest: number[]) {
      if (to instanceof AudioDestinationNode && !(this instanceof AnalyserNode)) {
        const meter = this.context.createAnalyser();
        meters.push(meter);
        connect.call(this, meter);
      }
      return connect.call(this, to, ...rest);
    } as typeof AudioNode.prototype.connect;
    w.soundLevel = () => {
      let sum = 0;
      for (const m of meters) {
        if (m.context.state !== 'running') continue;
        const d = new Float32Array(m.fftSize);
        m.getFloatTimeDomainData(d);
        sum += Math.sqrt(d.reduce((a, v) => a + v * v, 0) / d.length);
      }
      return sum;
    };
  });
}
const level = (page: Page) => page.evaluate(() => (window as unknown as { soundLevel: () => number }).soundLevel());

async function open(page: Page) {
  await listen(page);
  await page.goto('/');
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
}
const choose = (page: Page, name: string) => page.getByRole('radiogroup', { name: 'Som ambiente' }).getByRole('radio', { name, exact: true }).click();

test('cada som toca de verdade, e Nenhum para', async ({ page }) => {
  test.setTimeout(60_000);
  await open(page);
  await expect(toggle(page)).toHaveCount(0);
  await page.keyboard.press('f');
  for (const name of ['Chuva', 'Tempestade', 'Vento', 'Floresta', 'Noite', 'Rio', 'Mar', 'Caverna', 'Fogueira', 'Taverna']) {
    await choose(page, name);
    await expect(toggle(page)).toHaveAccessibleName(`Som do mapa: ${name}`);
    await expect(toggle(page)).toHaveAttribute('data-sound', 'playing');
    await expect.poll(() => level(page)).toBeGreaterThan(0.001);
  }
  await choose(page, 'Nenhum');
  await expect(toggle(page)).toHaveCount(0);
  await expect.poll(() => level(page)).toBeLessThan(0.0001);
});

test('volume, silenciar neste computador, desfazer e recarregar', async ({ page }) => {
  await open(page);
  await page.keyboard.press('f');
  await choose(page, 'Rio');
  const slider = page.getByLabel('Volume do som ambiente');
  await expect(slider).toHaveValue('60');
  await slider.focus();
  await slider.press('ArrowRight');
  await expect(slider).toHaveValue('65');
  await page.getByRole('button', { name: 'Desfazer' }).click();
  await expect(slider).toHaveValue('60');

  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => level(page)).toBeLessThan(0.0001);
  await expect(page.getByTestId('save-state')).toContainText('Salvo');
  await page.reload();
  await expect(canvas(page)).toHaveAttribute('data-ready', 'true', { timeout: 20_000 });
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('data-sound', 'playing');
});

test('trocar de mapa troca o som', async ({ page }) => {
  await open(page);
  await page.keyboard.press('f');
  await choose(page, 'Mar');
  await page.evaluate(() => {
    const { editor } = (window as unknown as { atlas: { editor: { doc: { options: object }; addMap(o: object): void } } }).atlas;
    editor.addMap({ ...editor.doc.options, name: 'Outro' });
  });
  await expect(toggle(page)).toHaveCount(0);
  await choose(page, 'Caverna');
  await expect(toggle(page)).toHaveAttribute('data-sound', 'playing');
  await page.keyboard.press('Alt+Digit1');
  await expect(toggle(page)).toHaveAccessibleName('Som do mapa: Mar');
  await expect(toggle(page)).toHaveAttribute('data-sound', 'playing');
});

test('janela dos jogadores: começa muda e toca ao ligar', async ({ page, context }) => {
  await open(page);
  await listen(context as unknown as Page);
  await page.keyboard.press('f');
  await choose(page, 'Taverna');
  const popup = page.waitForEvent('popup');
  await liveAction(page, 'Janela dos jogadores');
  const player = await popup;
  await expect(toggle(player)).toHaveAttribute('aria-pressed', 'false', { timeout: 20_000 });
  expect(await level(player)).toBe(0);
  await toggle(player).click();
  await expect(toggle(player)).toHaveAttribute('data-sound', 'playing');
  await expect.poll(() => level(player)).toBeGreaterThan(0.001);
  await player.getByLabel('Volume neste aparelho').fill('20');
  await expect(player.getByLabel('Volume neste aparelho')).toHaveValue('20');
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
});

test('sem conseguir baixar o som, avisa e deixa tentar de novo', async ({ page }) => {
  await open(page);
  await page.route('**/*.mp3', (r) => r.abort());
  await page.keyboard.press('f');
  await choose(page, 'Vento');
  await expect(page.getByTestId('sound-panel').getByRole('alert')).toBeVisible();
  await page.unroute('**/*.mp3');
  await choose(page, 'Vento');
  await expect(toggle(page)).toHaveAttribute('data-sound', 'playing');
});
