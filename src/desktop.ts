/**
 * Integração com o app de desktop (Tauri). No navegador nada daqui é usado:
 * os módulos do Tauri só são carregados quando o app roda no desktop.
 */

/** Endereço público da versão web, usado nos links que vão para os jogadores. */
const PUBLIC_URL: string = import.meta.env.VITE_PUBLIC_URL || 'https://johng-404.github.io/Criador_de_Mapas_RPG/';

export const isDesktop = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/**
 * Base dos links de sala e de nuvem. No desktop o endereço da página é
 * interno do app e não abre em outro computador, então usa a versão web.
 */
export function shareBaseUrl(): string {
  return isDesktop() ? PUBLIC_URL : `${location.origin}${location.pathname}`;
}

type FileType = { description: string; accept: Record<string, string[]> };

/** "Salvar como" do sistema. Retorna false se a pessoa cancelar. */
export async function desktopSaveBlob(blob: Blob, name: string, type: FileType): Promise<boolean> {
  const [{ save }, { writeFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const extensions = Object.values(type.accept).flat().map((e) => e.replace(/^\./, ''));
  const path = await save({ defaultPath: name, filters: [{ name: type.description, extensions }] });
  if (!path) return false;
  await writeFile(path, new Uint8Array(await blob.arrayBuffer()));
  return true;
}

const PLAYER_LABEL = 'jogadores';

/** Janela dos jogadores como janela nativa do app (dá para levar a outro monitor ou TV). */
export async function openDesktopPlayerWindow(url: string) {
  const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
  const existing = await WebviewWindow.getByLabel(PLAYER_LABEL);
  if (existing) {
    await existing.setFocus();
    return;
  }
  new WebviewWindow(PLAYER_LABEL, {
    url,
    title: 'Atlas Board · Jogadores',
    width: 1280,
    height: 800,
    dragDropEnabled: false,
  });
}

/** F11 liga e desliga a tela cheia, como no navegador. */
export function installFullscreenKey() {
  if (!isDesktop()) return;
  window.addEventListener('keydown', async (e) => {
    if (e.key !== 'F11') return;
    e.preventDefault();
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    const w = getCurrentWindow();
    await w.setFullscreen(!(await w.isFullscreen()));
  });
}

/** Se a gravação travar, a janela fecha mesmo assim depois deste tempo. */
const CLOSE_TIMEOUT_MS = 5000;

/**
 * Espera `fn` antes de fechar a janela do app. No desktop, fechar a janela
 * encerra a página sem avisar ("pagehide" não chega). Retorna a função que desliga.
 */
export function beforeDesktopClose(fn: () => Promise<unknown>): () => void {
  if (!isDesktop()) return () => {};
  const off = import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().onCloseRequested(async () => {
    await Promise.race([fn().catch(() => {}), new Promise((r) => setTimeout(r, CLOSE_TIMEOUT_MS))]);
  }));
  off.catch(() => {});
  return () => { off.then((f) => f(), () => {}); };
}

/** Mapa aberto com duplo clique num arquivo .rpgmap, se o app foi aberto assim. */
export async function initialDesktopMap(): Promise<{ name: string; text: string } | null> {
  if (!isDesktop()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<{ name: string; text: string } | null>('initial_map_file');
}

/** Versão de onde saiu a atualização em andamento, para reconhecer a primeira abertura depois dela. */
const UPDATING_KEY = 'atlas-board:atualizando-de';

export interface DesktopUpdate {
  version: string;
  /** Baixa a versão nova. `onProgress` recebe de 0 a 1, ou null se o tamanho não for conhecido. */
  download(onProgress: (done: number | null) => void): Promise<void>;
  /** Instala o que foi baixado e abre o app de novo. `flush` roda antes de o app fechar. */
  install(flush: () => Promise<unknown>): Promise<void>;
}

/** Procura uma versão mais nova do app. Retorna null se já for a mais recente. */
export async function checkDesktopUpdate(): Promise<DesktopUpdate | null> {
  if (!isDesktop()) return null;
  const { check } = await import('@tauri-apps/plugin-updater');
  const update = await check({ timeout: 30_000 });
  if (!update) return null;
  return {
    version: update.version,
    async download(onProgress) {
      let total = 0;
      let done = 0;
      await update.download((e) => {
        if (e.event === 'Started') total = e.data.contentLength ?? 0;
        else if (e.event === 'Progress') done += e.data.chunkLength;
        onProgress(total ? Math.min(1, done / total) : null);
      });
    },
    async install(flush) {
      await flush();
      localStorage.setItem(UPDATING_KEY, update.currentVersion);
      try {
        // No Windows o app fecha aqui e o instalador o abre de novo.
        await update.install();
      } catch (e) {
        localStorage.removeItem(UPDATING_KEY);
        throw e;
      }
      // Instalar pode demorar (no Linux, até a senha): guarda o que mudou enquanto isso.
      await flush().catch(() => {});
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('restart_app');
    },
  };
}

/** Versão instalada do app de desktop. */
export async function desktopVersion(): Promise<string | null> {
  if (!isDesktop()) return null;
  const { getVersion } = await import('@tauri-apps/api/app');
  return getVersion();
}

/**
 * Se esta é a primeira abertura depois de uma atualização, retorna a versão nova.
 * O app reaberto recebe os mesmos argumentos de antes, então quem chama não deve
 * abrir de novo o arquivo inicial: ele apagaria o que foi editado depois.
 */
export async function finishDesktopUpdate(): Promise<string | null> {
  if (!isDesktop()) return null;
  const from = localStorage.getItem(UPDATING_KEY);
  if (from === null) return null;
  localStorage.removeItem(UPDATING_KEY);
  const now = await desktopVersion();
  return now !== from ? now : null;
}
