/**
 * Banco do salvamento automático (IndexedDB). As imagens importadas ficam à
 * parte, uma vez só, e os mapas apontam para elas: assim cada pincelada regrava
 * só o mapa, e as versões anteriores não repetem as imagens.
 */

const DB_NAME = 'atlas-board';
const DB_VERSION = 1;
const CURRENT = 'atual';
/** Navegador que não responde (ex.: banco travado por outra aba) não pode prender a abertura do app. */
const OPEN_TIMEOUT_MS = 5000;

/** De quanto em quanto tempo de edição uma cópia vai para as versões anteriores. */
export const VERSION_INTERVAL_MS = 10 * 60_000;
export const MAX_VERSIONS = 20;

/** Uma campanha pronta para gravar: o JSON sem as imagens, e as imagens separadas. */
export interface Snapshot extends SnapshotRecord {
  imageData: Map<string, string>;
}

export interface SnapshotRecord {
  /** JSON da campanha com `ref:<id>` no lugar de cada imagem. */
  file: string;
  /** Ids das imagens usadas. */
  images: string[];
  name: string;
  maps: number;
  /** Mapa sem nada desenhado: não vale uma versão. */
  blank: boolean;
  savedAt: number;
  /** Aba (carregamento da página) que gravou. */
  session: string;
}

interface VersionRecord extends SnapshotRecord {
  id?: number;
  archivedAt: number;
}

/** O que a lista de versões mostra. */
export interface VersionInfo {
  id: number;
  name: string;
  maps: number;
  savedAt: number;
}

interface Stores {
  current: IDBObjectStore;
  versions: IDBObjectStore;
  images: IDBObjectStore;
}

const NAMES = ['current', 'versions', 'images'] as const;

export class AutosaveStore {
  private db: Promise<IDBDatabase> | null = null;

  constructor(private readonly idb: IDBFactory | undefined) {}

  /**
   * Grava o salvamento atual. O que ele substitui vai antes para as versões
   * quando já faz tempo desde a última cópia ou quando `foreign` diz que é de
   * outra aba. Retorna a aba dona do que foi substituído.
   */
  save(snap: Snapshot, foreign: (old: SnapshotRecord) => boolean): Promise<string | null> {
    return this.withRoom(() => this.write(async (s) => {
      const old = await req<SnapshotRecord | undefined>(s.current.get(CURRENT));
      if (old && old.file !== snap.file) {
        const versions = await allVersions(s);
        const last = versions.at(-1);
        if (foreign(old) || !last || Math.abs(snap.savedAt - last.archivedAt) >= VERSION_INTERVAL_MS) {
          await addVersion(s, versions, old, snap.savedAt);
        }
      }
      await putImages(s, snap);
      await req(s.current.put(toRecord(snap), CURRENT));
      return old?.session ?? null;
    }));
  }

  /** Guarda uma campanha direto nas versões anteriores. */
  archive(snap: Snapshot): Promise<void> {
    return this.withRoom(() => this.write(async (s) => {
      await putImages(s, snap);
      await addVersion(s, await allVersions(s), toRecord(snap), snap.savedAt);
    }));
  }

  current(): Promise<SnapshotRecord | undefined> {
    return this.run('readonly', (s) => req<SnapshotRecord | undefined>(s.current.get(CURRENT)));
  }

  /** Da mais nova para a mais antiga. */
  versions(): Promise<VersionInfo[]> {
    return this.run('readonly', async (s) => (await allVersions(s))
      .map((v) => ({ id: v.id!, name: v.name, maps: v.maps, savedAt: v.savedAt }))
      .sort((a, b) => b.savedAt - a.savedAt || b.id - a.id));
  }

  version(id: number): Promise<SnapshotRecord | undefined> {
    return this.run('readonly', (s) => req<SnapshotRecord | undefined>(s.versions.get(id)));
  }

  images(ids: string[]): Promise<Map<string, string>> {
    return this.run('readonly', async (s) => {
      const out = new Map<string, string>();
      for (const id of ids) {
        const data = await req<string | undefined>(s.images.get(id));
        if (data) out.set(id, data);
      }
      return out;
    });
  }

  imageCount(): Promise<number> {
    return this.run('readonly', (s) => req(s.images.count()));
  }

  /** Uma transação de escrita: ou grava tudo, ou nada. */
  write<T>(fn: (s: Stores) => Promise<T>): Promise<T> {
    return this.run('readwrite', fn);
  }

  /** Disco cheio: abre mão das versões mais antigas antes de desistir de salvar. */
  private async withRoom<T>(op: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        return await op();
      } catch (e) {
        if ((e as Error)?.name !== 'QuotaExceededError' || !(await this.dropOldest())) throw e;
      }
    }
  }

  /** Apaga a metade mais antiga das versões. Retorna false se não havia nenhuma. */
  private dropOldest(): Promise<boolean> {
    return this.run('readwrite', async (s) => {
      const versions = await allVersions(s);
      if (!versions.length) return false;
      await prune(s, versions, Math.floor(versions.length / 2));
      return true;
    });
  }

  private async run<T>(mode: IDBTransactionMode, fn: (s: Stores) => Promise<T>): Promise<T> {
    const db = await this.open();
    // "strict": só confirma depois de chegar ao disco.
    const tx = db.transaction(NAMES, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    const done = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error ?? new DOMException('Gravação cancelada.', 'AbortError'));
    });
    // Se fn falhar primeiro, o erro dela é o que interessa.
    done.catch(() => {});
    let result: T;
    try {
      result = await fn({ current: tx.objectStore('current'), versions: tx.objectStore('versions'), images: tx.objectStore('images') });
    } catch (e) {
      try { tx.abort(); } catch { /* já terminou */ }
      throw e;
    }
    await done;
    return result;
  }

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!this.idb) throw new DOMException('Sem IndexedDB.', 'NotSupportedError');
      const r = this.idb.open(DB_NAME, DB_VERSION);
      const timer = setTimeout(() => reject(new DOMException('O banco não respondeu.', 'TimeoutError')), OPEN_TIMEOUT_MS);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('current');
        r.result.createObjectStore('versions', { keyPath: 'id', autoIncrement: true });
        r.result.createObjectStore('images');
      };
      r.onsuccess = () => {
        clearTimeout(timer);
        const db = r.result;
        // O navegador pode fechar o banco (limpeza de dados, versão nova): reabre na próxima gravação.
        db.onclose = () => { this.db = null; };
        db.onversionchange = () => { db.close(); this.db = null; };
        resolve(db);
      };
      r.onerror = () => { clearTimeout(timer); reject(r.error); };
    }).catch((e) => { this.db = null; throw e; });
    return this.db;
  }
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function toRecord({ imageData: _, ...record }: Snapshot): SnapshotRecord {
  return record;
}

function allVersions(s: Stores): Promise<VersionRecord[]> {
  return req(s.versions.getAll() as IDBRequest<VersionRecord[]>);
}

/** Mesmo conteúdo, ainda que os campos estejam em outra ordem (acontece ao reabrir um mapa). */
function sameFile(a: string, b: string) {
  return a === b || (a.length === b.length && canonical(a) === canonical(b));
}

function canonical(json: string) {
  return JSON.stringify(JSON.parse(json), (_k, v) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1)))
    : v));
}

async function putImages(s: Stores, snap: Snapshot) {
  for (const [id, data] of snap.imageData) {
    if ((await req(s.images.getKey(id))) === undefined) await req(s.images.put(data, id));
  }
}

async function addVersion(s: Stores, versions: VersionRecord[], rec: SnapshotRecord, archivedAt: number) {
  if (rec.blank || versions.some((v) => sameFile(v.file, rec.file))) return;
  const v: VersionRecord = { ...rec, archivedAt };
  v.id = (await req(s.versions.add(v))) as number;
  await prune(s, [...versions, v], MAX_VERSIONS);
}

/** Deixa só as `keep` versões mais novas e apaga as imagens que sobraram sem uso. */
async function prune(s: Stores, versions: VersionRecord[], keep: number) {
  const cut = Math.max(0, versions.length - keep);
  if (!cut) return;
  for (const v of versions.slice(0, cut)) await req(s.versions.delete(v.id!));
  const used = new Set(versions.slice(cut).flatMap((v) => v.images));
  const current = await req<SnapshotRecord | undefined>(s.current.get(CURRENT));
  for (const id of current?.images ?? []) used.add(id);
  for (const key of await req(s.images.getAllKeys())) if (!used.has(key as string)) await req(s.images.delete(key));
}
