import { defineConfig } from '@playwright/test';

const executablePath = process.env.PW_CHROMIUM_PATH || undefined;

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://localhost:4173',
    launchOptions: { executablePath },
    // O uso sem internet tem testes próprios (sem-internet.spec.ts). Nos outros, cada
    // página nova guardaria o app inteiro no navegador sem precisar.
    serviceWorkers: 'block',
    // A tela de início e as dicas têm testes próprios (primeiro-uso.spec.ts).
    storageState: {
      cookies: [],
      origins: [{
        origin: 'http://localhost:4173',
        localStorage: [{ name: 'atlas-board:primeiro-uso', value: '{"welcomed":true,"tips":false,"seen":[]}' }],
      }],
    },
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
