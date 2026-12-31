/**
 * Banco de "Meus tokens" (IndexedDB) deste navegador, para quem usa sem conta. É
 * separado do banco do salvamento automático, para um não depender da versão do
 * outro. Os tokens da conta ficam em online/accountTokens.ts; a paleta usa os dois
 * juntos por online/myTokens.ts.
 */
import { Store } from '../../online/store';
import { defaultIdb, RowDb } from './db';
import { byName, cleanCustomToken, MAX_LIBRARY_TOKENS, sameToken, type CustomToken } from './library';

export const LIBRARY_FULL = `"Meus tokens" está cheio (máximo de ${MAX_LIBRARY_TOKENS}). Apague algum antes.`;
export const LIBRARY_BLOCKED = 'Este navegador não deixou abrir "Meus tokens".';

export class TokenLibrary extends Store {
  private list: CustomToken[] = [];
  private readonly db: RowDb<CustomToken>;
  private loading: Promise<void> | null = null;
  /** Falha ao abrir ou ler o banco (mostrada na paleta). */
  error = '';

  constructor(idb: IDBFactory | undefined = defaultIdb()) {
    super();
    this.db = new RowDb('atlas-board-tokens', idb);
  }

  /** Em ordem de nome. */
  get tokens(): readonly CustomToken[] { return this.list; }

  load(): Promise<void> {
    this.db.watch(() => void this.read());
    return (this.loading ??= this.read());
  }

  async put(token: CustomToken): Promise<void> {
    await this.load();
    if (this.list.length >= MAX_LIBRARY_TOKENS && !this.list.some((t) => t.id === token.id)) throw new Error(LIBRARY_FULL);
    await this.db.edit(token.id, () => token);
    this.set([...this.list.filter((t) => t.id !== token.id), token]);
  }

  async remove(id: string): Promise<void> {
    await this.load();
    await this.db.edit(id, () => null);
    this.set(this.list.filter((t) => t.id !== id));
  }

  /** Apaga só se ninguém mudou o token desde que ele foi lido. */
  async removeIfSame(token: CustomToken): Promise<void> {
    await this.db.edit(token.id, (cur) => (cur && sameToken(cleanCustomToken(cur), token) ? null : undefined));
    await this.read();
  }

  /** Troca o id de um token, sem momento em que ele não esteja guardado. */
  async rename(token: CustomToken, id: string): Promise<CustomToken> {
    const next = { ...token, id };
    await this.db.edit(token.id, () => next);
    this.set([...this.list.filter((t) => t.id !== token.id), next]);
    return next;
  }

  private set(list: CustomToken[]) {
    this.list = list.sort(byName);
    this.emit();
  }

  private async read() {
    try {
      const rows = await this.db.all();
      this.error = '';
      this.set(rows.map(cleanCustomToken).filter((t): t is CustomToken => !!t));
    } catch {
      this.error = LIBRARY_BLOCKED;
      this.loading = null;
      this.emit();
    }
  }
}
