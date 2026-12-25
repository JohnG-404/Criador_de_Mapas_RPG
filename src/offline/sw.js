/**
 * Service worker: deixa a versão web abrir sem internet.
 *
 * Este arquivo não passa pelo Vite. No fim do build, tools/offline.ts troca
 * __ATLAS_BUILD__ pela lista de arquivos e pela página daquela versão e grava
 * o resultado em dist/sw.js.
 *
 * - `core`: o editor 2D inteiro. É guardado sozinho, na instalação.
 * - `extras`: modelos 3D e sons. São guardados quando usados, ou todos de uma vez
 *   quando a pessoa pede em Arquivo → Usar sem internet.
 */
const BUILD = __ATLAS_BUILD__;
const CACHE = 'atlas-board-arquivos';
/** Com a internet ruim, espera a página até este tempo antes de usar a cópia guardada. */
const PAGE_TIMEOUT_MS = 4000;
const PARALLEL = 6;

const scope = new URL('./', self.location.href);
const absolute = (path) => new URL(path, scope).href;
const files = [...BUILD.core, ...BUILD.extras];
const known = new Set(files.map((f) => absolute(f.path)));
/** Lista de arquivos da versão ativa, guardada para a versão seguinte saber o que ainda pode estar em uso. */
const LIST_URL = absolute('__arquivos-da-versao__');
/** Arquivos com o hash no nome nunca mudam de conteúdo. */
const immutable = (url) => url.startsWith(absolute('assets/'));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const queue = BUILD.core.map((f) => absolute(f.path));
    await Promise.all(Array.from({ length: PARALLEL }, async () => {
      for (let url = queue.shift(); url; url = queue.shift()) {
        if (immutable(url) && await cache.match(url, { ignoreVary: true })) continue;
        const res = await fetch(url, { cache: immutable(url) ? 'default' : 'reload' });
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        await cache.put(url, res);
      }
    }));
    // Pode assumir já: os arquivos da versão anterior continuam guardados para as abas abertas nela.
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const previous = await cache.match(LIST_URL).then((r) => (r ? r.json() : []));
    const keep = new Set([...known, ...previous, LIST_URL]);
    for (const req of await cache.keys()) if (!keep.has(req.url)) await cache.delete(req, { ignoreVary: true });
    await cache.put(LIST_URL, new Response(JSON.stringify([...known])));
    await self.clients.claim();
  })());
});

const savedPage = () => new Response(BUILD.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

/** Página: a da internet, para vir sempre a versão mais nova; sem ela, a guardada. */
async function page(request) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(null), PAGE_TIMEOUT_MS); });
  const res = await Promise.race([fetch(request).catch(() => null), late]);
  clearTimeout(timer);
  return res && res.status < 500 ? res : savedPage();
}

/**
 * Arquivo do app: o guardado (desta versão ou da anterior, que uma aba aberta
 * antes ainda pode pedir). Se não estiver, baixa, e guarda se for desta versão.
 */
async function file(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request.url, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status === 200 && known.has(request.url)) {
    // Sem espaço no navegador, o arquivo só não fica guardado.
    await cache.put(request.url, res.clone()).catch(() => {});
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    if (url.origin === scope.origin && (url.pathname === scope.pathname || url.pathname === `${scope.pathname}index.html`)) {
      event.respondWith(page(request));
    }
  } else if (known.has(url.href) || immutable(url.href)) {
    event.respondWith(file(request));
  }
});

// A página pergunta o que ainda falta guardar e baixa ela mesma (o navegador
// pode encerrar o service worker no meio de um download longo).
self.addEventListener('message', (event) => {
  if (event.data !== 'faltam') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const have = new Set((await cache.keys()).map((r) => r.url));
    const missing = files.map((f) => ({ url: absolute(f.path), size: f.size })).filter((f) => !have.has(f.url));
    event.ports[0].postMessage({ missing });
  })());
});
