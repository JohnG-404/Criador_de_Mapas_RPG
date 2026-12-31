/** Um banco IndexedDB com uma tabela só, de linhas com `id`. Avisa as outras abas quando muda. */
const STORE = 'tokens';

export const defaultIdb = () => (typeof indexedDB === 'undefined' ? undefined : indexedDB);

export class RowDb<Row extends { id: string }> {
  private db: Promise<IDBDatabase> | null = null;
  private channel: BroadcastChannel | null = null;

  constructor(private readonly name: string, private readonly idb: IDBFactory | undefined) {}

  /** Outra aba mudou o banco. */
  watch(fn: () => void) {
    if (this.channel || typeof BroadcastChannel === 'undefined' || typeof window === 'undefined') return;
    this.channel = new BroadcastChannel(this.name);
    this.channel.onmessage = fn;
  }

  close() {
    this.channel?.close();
    this.channel = null;
    void this.db?.then((db) => db.close(), () => undefined);
    this.db = null;
  }

  async all(): Promise<unknown[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const r = db.transaction(STORE).objectStore(STORE).getAll();
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }

  /**
   * Lê e grava uma linha de uma vez só (nenhuma outra aba entra no meio).
   * `fn` devolve a linha nova, null para apagar ou undefined para deixar como está.
   */
  async edit(id: string, fn: (cur: Row | undefined) => Row | null | undefined): Promise<void> {
    let changed = false;
    try {
      const db = await this.open();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        const s = tx.objectStore(STORE);
        const r = s.get(id);
        r.onsuccess = () => {
          const next = fn(r.result as Row | undefined);
          if (next === undefined) return;
          changed = true;
          // Linha com id novo: a antiga sai na mesma gravação.
          if (!next || next.id !== id) s.delete(id);
          if (next) s.put(next);
        };
      });
    } catch {
      throw new Error('Não foi possível guardar: o navegador recusou ou está sem espaço.');
    }
    if (changed) this.channel?.postMessage('mudou');
  }

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!this.idb) throw new DOMException('Sem IndexedDB.', 'NotSupportedError');
      const r = this.idb.open(this.name, 1);
      r.onupgradeneeded = () => { r.result.createObjectStore(STORE, { keyPath: 'id' }); };
      r.onsuccess = () => {
        const db = r.result;
        db.onclose = () => { this.db = null; };
        db.onversionchange = () => { db.close(); this.db = null; };
        resolve(db);
      };
      r.onerror = () => reject(r.error);
    }).catch((e) => { this.db = null; throw e; }));
  }
}
