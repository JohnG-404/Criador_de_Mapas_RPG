/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { offline } from './tools/offline';
import pkg from './package.json';

// Versão que aparece no relatório de erro, com o commit quando o build é do GitHub.
const commit = process.env.GITHUB_SHA?.slice(0, 7);

export default defineConfig({
  plugins: [react(), offline()],
  // Caminho relativo: funciona no GitHub Pages (subpasta) e no app desktop futuro.
  base: './',
  define: { __APP_VERSION__: JSON.stringify(commit ? `${pkg.version} (${commit})` : pkg.version) },
  test: {
    include: ['src/**/*.test.ts', 'carga/**/*.test.ts'],
    environment: 'node',
  },
});
