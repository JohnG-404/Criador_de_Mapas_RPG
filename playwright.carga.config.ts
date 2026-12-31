import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/**
 * Teste de carga (`npm run test:carga`), separado dos outros para medir sem
 * disputar a máquina. Com CARGA_BASE_DIR apontando para uma cópia já compilada
 * do app de antes da mudança, compara os dois na mesma máquina.
 */
const baseDir = process.env.CARGA_BASE_DIR;

export default defineConfig({
  ...base,
  testDir: 'carga',
  testMatch: '**/*.spec.ts',
  workers: 1,
  retries: 0,
  timeout: 900_000,
  webServer: [
    base.webServer as Exclude<typeof base.webServer, unknown[] | undefined>,
    ...(baseDir ? [{ command: 'npx vite preview --port 4174 --strictPort', cwd: baseDir, url: 'http://localhost:4174', timeout: 60_000 }] : []),
  ],
});
