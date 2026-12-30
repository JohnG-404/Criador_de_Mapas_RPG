/**
 * Banco de "Meus tokens" (IndexedDB, só neste navegador). É separado do banco do
 * salvamento automático, para um não depender da versão do outro.
 */
import { Store } from '../../online/store';
import { cleanCustomToken, MAX_LIBRARY_TOKENS, type CustomToken } from './library';

const DB_NAME = 'atlas-board-tokens';
const STORE = 'tokens';

export class TokenLibrary extends Store {
  private list: CustomToken[] = [];
  private db: Promise<IDBDatabase> | null = null;
  private loading: Promise<void> | null = null;
  private channel: BroadcastChannel | null = null;
  /** Falha ao abrir ou ler o banco (mostrada na paleta). */
  error = '';

  constructor(private readonly idb: IDBFactory | undefined = typeof indexedDB === 'undefined' ? undefined : indexedDB) {
    super();
  }

  /** Em ordem de nome. */
  get tokens(): readonly CustomToken[] { return this.list; }

  load(): Promise<void> {
    if (!this.channel && typeof BroadcastChannel !== 'undefined' && typeof window !== 'undefined') {
      // Outra aba mudou a lista: lê de novo.
      this.channel = new BroadcastChannel(DB_NAME);
      this.channel.onmessage = () => void this.read();
    }
    return (this.loading ??= this.read());
  }

  async put(token: CustomToken): Promise<void> {
    await this.load();
    if (this.list.length >= MAX_LIBRARY_TOKENS && !this.list.some((t) => t.id === token.id)) {
      throw new Error(`"Meus tokens" está cheio (máximo de ${MAX_LIBRARY_TOKENS}). Apague algum antes.`);
    }
    await this.write((s) => s.put(token));
    this.set([...this.list.filter((t) => t.id !== token.id), token]);
  }

  async remove(id: string): Promise<void> {
    await this.load();
    await this.write((s) => s.delete(id));
    this.set(this.list.filter((t) => t.id !== id));
  }

  private set(list: CustomToken[]) {
    this.list = list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.id.localeCompare(b.id));
    this.emit();
  }

  private async read() {
    try {
      const db = await this.open();
      const rows = await new Promise<unknown[]>((resolve, reject) => {
        const r = db.transaction(STORE).objectStore(STORE).getAll();
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      this.error = '';
      this.set(rows.map(cleanCustomToken).filter((t): t is CustomToken => !!t));
    } catch {
      this.error = 'Este navegador não deixou abrir "Meus tokens".';
      this.loading = null;
      this.emit();
    }
  }

  private async write(op: (s: IDBObjectStore) => void) {
    try {
      const db = await this.open();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        op(tx.objectStore(STORE));
      });
    } catch {
      throw new Error('Não foi possível guardar: o navegador recusou ou está sem espaço.');
    }
    this.channel?.postMessage('mudou');
  }

  private open(): Promise<IDBDatabase> {
    return (this.db ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (!this.idb) throw new DOMException('Sem IndexedDB.', 'NotSupportedError');
      const r = this.idb.open(DB_NAME, 1);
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

export const tokenLibrary = new TokenLibrary();
