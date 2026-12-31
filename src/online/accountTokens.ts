/**
 * Os tokens de uma conta: uma cópia no navegador (um banco por conta), que funciona
 * sem internet, e a sincronização com o Supabase.
 *
 * Regra que vale em tudo aqui: na dúvida, nenhum token some. O que ainda não subiu
 * nunca é trocado pelo que veio da conta; se o mesmo token mudou em dois aparelhos,
 * ficam os dois; e só some daqui o que a conta diz, com todas as letras, que foi apagado.
 */
import { defaultIdb, RowDb } from '../core/tokens/db';
import { byName, cleanCustomToken, MAX_LIBRARY_TOKENS, newTokenId, sameToken, type CustomToken } from '../core/tokens/library';
import { LIBRARY_BLOCKED, LIBRARY_FULL } from '../core/tokens/store';
import { Store } from './store';
import { GET_BATCH, TokenRemoteError, type TokenRemote } from './tokenRemote';

interface Row {
  id: string;
  /** Nulo em linha apagada, ou se veio num formato que esta versão não lê. */
  token: CustomToken | null;
  /** Última versão da conta que este aparelho conhece. */
  rev: string | null;
  /** Mudou aqui e ainda não subiu. */
  dirty: boolean;
  /** Apagado aqui e a conta ainda não sabe. */
  gone: boolean;
}

const isRow = (r: unknown): r is Row => !!r && typeof r === 'object' && typeof (r as Row).id === 'string';
const waiting = (r: Row) => r.dirty || r.gone;

export class AccountTokens extends Store {
  private rows = new Map<string, Row>();
  private readonly db: RowDb<Row>;
  private loading: Promise<void> | null = null;
  private closed = false;
  error = '';
  /** Por que a conta recusou algum token na última sincronização. */
  refused = '';

  constructor(readonly user: string, private readonly remote: TokenRemote, idb: IDBFactory | undefined = defaultIdb()) {
    super();
    this.db = new RowDb(`atlas-board-tokens-conta-${user}`, idb);
  }

  get tokens(): CustomToken[] {
    return [...this.rows.values()].flatMap((r) => (r.token && !r.gone ? [r.token] : [])).sort(byName);
  }

  /** Quantas mudanças ainda não subiram. */
  get pending(): number { return [...this.rows.values()].filter(waiting).length; }

  get(id: string): CustomToken | null { return this.rows.get(id)?.token ?? null; }

  /** Este token, com este conteúdo, está guardado na conta (e não só aqui)? */
  isSafe(t: CustomToken) {
    const r = this.rows.get(t.id);
    return !!r && !!r.rev && !waiting(r) && sameToken(r.token, t);
  }

  load(): Promise<void> {
    this.db.watch(() => void this.read());
    return (this.loading ??= this.read());
  }

  async put(token: CustomToken): Promise<void> {
    await this.load();
    if (!this.get(token.id) && this.tokens.length >= MAX_LIBRARY_TOKENS) throw new Error(LIBRARY_FULL);
    await this.edit(token.id, (cur) => ({ id: token.id, token, rev: cur?.rev ?? null, dirty: true, gone: false }));
  }

  async remove(id: string): Promise<void> {
    await this.load();
    await this.edit(id, (cur) => cur && { ...cur, token: null, dirty: false, gone: true });
  }

  close() {
    this.closed = true;
    this.db.close();
  }

  /** Ao sair da conta: tira deste navegador o que já está na conta. O que não subiu espera a volta da pessoa. */
  async forgetSynced(): Promise<void> {
    await this.read();
    for (const id of [...this.rows.keys()]) await this.edit(id, (cur) => (cur && !waiting(cur) ? null : undefined));
  }

  /** Manda o que mudou aqui e traz o que mudou na conta. */
  async sync(): Promise<void> {
    await this.load();
    if (this.error) throw new Error(this.error);
    // Uma aba por vez: evita mandar tudo em dobro.
    const once = async () => {
      this.refused = '';
      // Um conflito resolvido ou uma mudança feita no meio pede mais uma volta.
      for (let i = 0; i < 4 && !this.closed; i++) if (!(await this.pass())) break;
    };
    if (typeof navigator !== 'undefined' && navigator.locks) await navigator.locks.request(`atlas-tokens-${this.user}`, once);
    else await once();
    this.emit();
  }

  /** Uma volta da sincronização. true se sobrou trabalho para outra. */
  private async pass(): Promise<boolean> {
    const remote = new Map((await this.remote.list(this.user)).map((r) => [r.id, r]));
    await this.read();
    let again = false;
    const want: string[] = [];
    for (const row of [...this.rows.values()]) {
      const there = remote.get(row.id);
      remote.delete(row.id);
      if (row.gone) {
        // Se outro aparelho editou depois, o token fica: a linha sai e ele é baixado de novo.
        const done = !there || there.deleted || await this.remote.remove(this.user, row.id, row.rev);
        await this.edit(row.id, (cur) => (cur?.gone && cur.rev === row.rev ? null : undefined));
        if (!done) again = true;
      } else if (row.dirty && row.token) {
        if (await this.upload(row, row.token)) again = true;
      } else if (!there) {
        // Estava na conta e não há nem aviso de "apagado": sobe de novo em vez de sumir.
        await this.edit(row.id, (cur) => (!cur || waiting(cur) ? undefined : cur.token ? { ...cur, dirty: true } : null));
        again = true;
      } else if (there.deleted) {
        await this.edit(row.id, (cur) => (cur && !waiting(cur) ? null : undefined));
      } else if (there.rev !== row.rev) {
        want.push(row.id);
      }
    }
    for (const r of remote.values()) if (!r.deleted) want.push(r.id);
    for (let i = 0; i < want.length; i += GET_BATCH) {
      for (const t of await this.remote.get(this.user, want.slice(i, i + GET_BATCH))) {
        await this.edit(t.id, (cur) => (cur && waiting(cur) ? undefined : fromRemote(t)));
      }
    }
    return again;
  }

  private async upload(row: Row, sent: CustomToken): Promise<boolean> {
    let rev: string | null;
    try {
      rev = await this.remote.put(this.user, row.id, JSON.stringify(sent), row.rev);
    } catch (e) {
      if (!(e instanceof TokenRemoteError) || e.kind !== 'refused') throw e;
      this.refused = e.message;
      return false;
    }
    if (rev) {
      let more = false;
      await this.edit(row.id, (cur) => {
        if (!cur) return undefined;
        // Mudou de novo enquanto subia: continua esperando, agora em cima da versão nova.
        more = cur.gone || !sameToken(cur.token, sent);
        return more ? { ...cur, rev } : { ...cur, rev, dirty: false };
      });
      return more;
    }
    // Mudou aqui e em outro aparelho: o da conta fica com o id, o daqui vira outro token.
    const [there] = await this.remote.get(this.user, [row.id]);
    if (!there) return true;
    const copy: CustomToken = { ...sent, id: newTokenId(), name: `${sent.name.slice(0, 13)} (conflito)` };
    // Primeiro a cópia, para não haver momento em que a versão daqui não esteja guardada.
    await this.edit(copy.id, () => ({ id: copy.id, token: copy, rev: null, dirty: true, gone: false }));
    let replaced = false;
    await this.edit(row.id, (cur) => {
      if (!cur || cur.gone || !sameToken(cur.token, sent)) return undefined;
      replaced = true;
      return fromRemote(there);
    });
    if (!replaced) await this.edit(copy.id, () => null);
    return true;
  }

  private async edit(id: string, fn: (cur: Row | undefined) => Row | null | undefined) {
    if (this.closed) return;
    let next: Row | null | undefined;
    await this.db.edit(id, (cur) => (next = fn(cur)));
    if (next === undefined) return;
    if (next) this.rows.set(id, next);
    else this.rows.delete(id);
    this.emit();
  }

  private async read() {
    try {
      const rows = (await this.db.all()).filter(isRow);
      this.rows = new Map(rows.map((r) => [r.id, { ...r, token: r.token && clean(r.token, r.id) }]));
      this.error = '';
    } catch {
      this.error = LIBRARY_BLOCKED;
      this.loading = null;
    }
    this.emit();
  }
}

/** Valida como qualquer token de fora; o id é o da linha. */
function clean(raw: unknown, id: string): CustomToken | null {
  const t = cleanCustomToken(raw);
  return t && { ...t, id };
}

function fromRemote(t: { id: string; rev: string; data: string }): Row {
  let raw: unknown = null;
  try { raw = JSON.parse(t.data); } catch { /* fica sem token: some da lista, mas não da conta */ }
  return { id: t.id, token: clean(raw, t.id), rev: t.rev, dirty: false, gone: false };
}
