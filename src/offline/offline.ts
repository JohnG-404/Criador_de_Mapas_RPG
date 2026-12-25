import { isDesktop } from '../desktop';

/**
 * Uso da versão web sem internet: registra o service worker (sw.js), acompanha o
 * que já está guardado e baixa o resto quando a pessoa pede.
 */

/** Marca de quem pediu tudo: a cada versão nova, o que mudou é baixado sozinho. */
const FULL_KEY = 'atlas-board:tudo-sem-internet';
const PARALLEL = 4;

export interface OfflineState {
  online: boolean;
  /**
   * 'unsupported': este navegador (ou o app de desktop) não usa isto. 'preparing': guardando o editor.
   * 'basic': o editor 2D já abre sem internet. 'downloading': baixando 3D e sons. 'full': tudo guardado.
   */
  phase: 'unsupported' | 'preparing' | 'basic' | 'downloading' | 'full';
  /** Bytes que faltam para ter tudo. */
  missingBytes: number;
  /** Andamento do download, de 0 a 1. */
  done: number;
  failed: boolean;
  /** O navegador oferece instalar o app. */
  canInstall: boolean;
}

interface InstallPrompt extends Event { prompt(): Promise<unknown> }
interface Missing { url: string; size: number }

let state: OfflineState = {
  online: typeof navigator === 'undefined' || navigator.onLine !== false,
  phase: 'unsupported', missingBytes: 0, done: 0, failed: false, canInstall: false,
};
const listeners = new Set<() => void>();
let installPrompt: InstallPrompt | null = null;
let started = false;

const set = (patch: Partial<OfflineState>) => {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
};

export const offlineStore = {
  subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
  get: () => state,
};

const wantsAll = () => { try { return localStorage.getItem(FULL_KEY) === '1'; } catch { return false; } };

/** Liga tudo. Só o editor chama: quem entra numa sala pelo celular não baixa o app inteiro. */
export function startOffline() {
  if (started) return;
  started = true;
  if (isDesktop()) return;
  window.addEventListener('online', () => { set({ online: true }); void refresh(); });
  window.addEventListener('offline', () => set({ online: false }));
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e as InstallPrompt;
    set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => { installPrompt = null; set({ canInstall: false }); });

  set({ phase: 'preparing' });
  navigator.serviceWorker.addEventListener('controllerchange', () => void refresh());
  const register = () => {
    // Rejeita, por exemplo, em navegação privada de alguns navegadores.
    navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(refresh)
      .catch(() => { if (!navigator.serviceWorker.controller) set({ phase: 'unsupported' }); });
  };
  // Depois de o editor abrir, para não disputar a internet com ele.
  if (document.readyState === 'complete') register(); else window.addEventListener('load', register, { once: true });
}

function askMissing(): Promise<Missing[]> {
  return new Promise((resolve, reject) => {
    const sw = navigator.serviceWorker.controller;
    if (!sw) { reject(new Error('sem service worker')); return; }
    const { port1, port2 } = new MessageChannel();
    const timer = window.setTimeout(() => reject(new Error('sem resposta')), 10_000);
    port1.onmessage = (e) => { window.clearTimeout(timer); resolve((e.data as { missing: Missing[] }).missing); };
    sw.postMessage('faltam', [port2]);
  });
}

const bytes = (list: Missing[]) => list.reduce((sum, f) => sum + f.size, 0);

/** Confere o que está guardado. Quem já pediu tudo recebe o que faltar da versão nova. */
async function refresh() {
  if (state.phase === 'unsupported' || state.phase === 'downloading' || !navigator.serviceWorker.controller) return;
  const missing = await askMissing().catch(() => null);
  // Enquanto perguntava, a pessoa pode ter começado o download.
  if (!missing || offlineStore.get().phase === 'downloading') return;
  set({ phase: missing.length ? 'basic' : 'full', missingBytes: bytes(missing) });
  if (missing.length && wantsAll() && state.online) await downloadAll();
}

/** Guarda também os modelos 3D e os sons. */
export async function downloadAll() {
  if (state.phase !== 'basic') return;
  set({ phase: 'downloading', done: 0, failed: false });
  try { localStorage.setItem(FULL_KEY, '1'); } catch { /* sem a marca, só não se renova sozinho */ }
  // Pede ao navegador para não apagar o app nem os mapas quando faltar espaço.
  void navigator.storage?.persist?.().catch(() => {});
  let left: Missing[] | null = null;
  try {
    const queue = await askMissing();
    const total = bytes(queue);
    let got = 0;
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        // Passa pelo service worker, que guarda o arquivo antes de responder.
        // Um que falhe não para os outros: o que faltar aparece na conferência do fim.
        const ok = await fetch(f.url).then(async (res) => { await res.arrayBuffer(); return res.ok; }).catch(() => false);
        if (!ok) continue;
        got += f.size;
        set({ done: total ? got / total : 1 });
      }
    }));
    left = await askMissing();
  } catch { /* fica como falha */ }
  set(left
    ? { phase: left.length ? 'basic' : 'full', missingBytes: bytes(left), failed: left.length > 0 }
    : { phase: 'basic', failed: true });
}

/** Abre a janela do navegador que instala o app. */
export async function installApp() {
  const prompt = installPrompt;
  if (!prompt) return;
  // Cada pedido do navegador só serve uma vez.
  installPrompt = null;
  set({ canInstall: false });
  await prompt.prompt().catch(() => {});
}

export const megabytes = (n: number) => `${Math.max(1, Math.round(n / 1e6))}\u00a0MB`;
