import { appendFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { avaliar, melhor, MEDIDAS, nomeDe, type Medidas } from './comparar';
import { LADO, mapaEnorme, OBJETOS, TOKENS } from './mapa';

const RODADAS = 3;
const ATUAL = 'http://localhost:4173';
/** Segundo servidor, com o app de antes da mudança (ver playwright.carga.config.ts). */
const BASE = process.env.CARGA_BASE_DIR ? 'http://localhost:4174' : null;

type Vista = {
  doc: { options: { cols: number } };
  content: unknown;
  dirty: boolean;
  zoomBy(f: number): void;
};
type Atlas = { atlas: { view: Vista; editor: { doc: unknown; setTool(t: string): void; setTerrain(t: number): void } } };

const quadros = (page: Page) => page.evaluate(() => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok()))));
// Média, e não mediana: aproximar e afastar custam diferente, e a mediana pularia de um para o outro.
const media = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
async function cronometrar(acao: () => Promise<unknown>) {
  const inicio = performance.now();
  await acao();
  return performance.now() - inicio;
}

async function medir(browser: Browser, url: string, mapa: Buffer): Promise<Medidas> {
  const context = await browser.newContext({ baseURL: url, serviceWorkers: 'block', viewport: { width: 1280, height: 800 } });
  // Nada sai da máquina: o teste não pode tocar o Supabase de verdade.
  await context.route((u) => u.hostname !== 'localhost', (r) => r.abort());
  await context.routeWebSocket((u) => u.hostname !== 'localhost', (ws) => void ws.close());
  await context.addInitScript(() => localStorage.setItem('atlas-board:primeiro-uso', '{"welcomed":true,"tips":false,"seen":[]}'));
  try {
    const page = await context.newPage();
    await page.goto('/');
    await page.locator('canvas[data-testid="map-canvas"][data-ready="true"]').waitFor({ timeout: 60_000 });

    const abrir = await cronometrar(async () => {
      await page.getByTestId('open-file').setInputFiles({ name: 'carga.rpgmap', mimeType: 'application/json', buffer: mapa });
      await page.waitForFunction((lado) => {
        const { view, editor } = (window as unknown as Atlas).atlas;
        return view.doc.options.cols === lado && view.doc === editor.doc && !!view.content && !view.dirty;
      }, LADO, { timeout: 120_000, polling: 'raf' });
    });

    // Perto o bastante para ver objetos e tokens, como numa mesa.
    await page.evaluate(() => (window as unknown as Atlas).atlas.view.zoomBy(8));
    await quadros(page);
    const tempos: number[] = [];
    for (let i = 0; i < 10; i++) {
      tempos.push(await cronometrar(async () => {
        await page.evaluate((f) => (window as unknown as Atlas).atlas.view.zoomBy(f), i % 2 ? 1.05 : 1 / 1.05);
        await quadros(page);
      }));
    }
    const mover = media(tempos);

    await page.evaluate(() => {
      const { editor } = (window as unknown as Atlas).atlas;
      editor.setTool('brush');
      editor.setTerrain(3);
    });
    const caixa = (await page.getByTestId('map-canvas').boundingBox())!;
    const y = caixa.y + caixa.height / 2;
    await page.mouse.move(caixa.x + caixa.width * 0.3, y);
    await page.mouse.down();
    const passos: number[] = [];
    for (let i = 1; i <= 10; i++) {
      passos.push(await cronometrar(async () => {
        await page.mouse.move(caixa.x + caixa.width * (0.3 + i * 0.03), y);
        await quadros(page);
      }));
    }
    await page.mouse.up();
    const pintar = media(passos);

    const tresD = await cronometrar(async () => {
      await page.getByRole('button', { name: 'Ver em 3D' }).click();
      await page.locator('canvas[data-testid="map-3d"][data-ready="true"]').waitFor({ timeout: 180_000 });
      await quadros(page);
    });
    return { abrir, mover, pintar, tresD };
  } finally {
    await context.close();
  }
}

function relatorio(atual: Medidas, base: Medidas | undefined, falhas: string[]) {
  const ms = (v: number) => `${Math.round(v)} ms`;
  return [
    `### Teste de carga: mapa ${LADO}×${LADO}, ${OBJETOS} objetos, ${TOKENS} tokens`,
    '',
    '| Medida | Base | Agora |',
    '|---|---|---|',
    ...MEDIDAS.map((m) => `| ${nomeDe(m)} | ${base ? ms(base[m]) : 'sem base'} | ${ms(atual[m])} |`),
    '',
    falhas.length ? `**Ficou lento:**\n${falhas.map((f) => `- ${f}`).join('\n')}` : 'Dentro dos limites.',
    '',
  ].join('\n');
}

test('o app não fica mais lento num mapa enorme', async ({ browser }) => {
  const mapa = Buffer.from(mapaEnorme());
  const atuais: Medidas[] = [];
  const bases: Medidas[] = [];
  let comBase = !!BASE;
  // Base e atual se alternam: se a máquina ficar ocupada, atrasa as duas.
  for (let i = 0; i < RODADAS; i++) {
    if (comBase) {
      try {
        bases.push(await medir(browser, BASE!, mapa));
      } catch (e) {
        comBase = false;
        console.warn(`::warning::A base não passou pelo roteiro; vale só o teto. ${(e as Error).message}`);
      }
    }
    atuais.push(await medir(browser, ATUAL, mapa));
  }
  const atual = melhor(atuais);
  const base = comBase ? melhor(bases) : undefined;
  const falhas = avaliar(atual, base);
  const texto = relatorio(atual, base, falhas);
  console.log(texto);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, texto);
  expect(falhas).toEqual([]);
});
