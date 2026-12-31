/**
 * "Meus tokens" como a paleta vê: os da conta (se a pessoa entrou) e os que estão só
 * neste navegador, numa lista só.
 *
 * Os do navegador só vão para a conta quando a pessoa manda (moveToAccount): num
 * computador dividido, eles podem ser de outra pessoa. E só saem do navegador depois
 * que a conta confirma que guardou.
 */
import { defaultIdb } from '../core/tokens/db';
import { byName, MAX_LIBRARY_TOKENS, newTokenId, sameToken, type CustomToken } from '../core/tokens/library';
import { TokenLibrary } from '../core/tokens/store';
import { AccountTokens } from './accountTokens';
import { authStore, hasStoredSession, type Account } from './auth';
import { Store } from './store';
import { defaultRemote, TokenRemoteError, type TokenRemote } from './tokenRemote';

/** A conta cujos tokens aparecem neste navegador, para abrirem também sem internet. Sair da conta apaga. */
const USER_KEY = 'atlas-board:tokens-account';
/** Voltar para a aba busca o que mudou em outro aparelho, no máximo uma vez a cada: */
const FOCUS_MS = 30_000;
const RETRY_MS = 60_000;
/** Ao sair da conta, espera no máximo isto para mandar o que falta. */
const LEAVE_MS = 5_000;

interface Deps {
  idb: IDBFactory | undefined;
  remote: () => TokenRemote;
  auth: { get(): { account: Account | null }; subscribe(fn: () => void): () => void };
  /** Há uma sessão guardada, mesmo que sem internet ela não abra? */
  hasSession: () => boolean;
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | undefined;
}

const browserDeps = (): Deps => ({
  idb: defaultIdb(),
  remote: defaultRemote,
  auth: authStore,
  hasSession: hasStoredSession,
  storage: typeof localStorage === 'undefined' ? undefined : localStorage,
});

export class MyTokens extends Store {
  private readonly browser: TokenLibrary;
  private account: AccountTokens | null = null;
  /** Última conta que o login avisou. A conta só passa a valer depois da primeira sincronização. */
  private seen: string | null = null;
  private started: Promise<void> | null = null;
  private running: Promise<void> | null = null;
  private queued = false;
  private leaving = false;
  private lastSync = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  /** A última tentativa de falar com a conta falhou. */
  offline = false;

  constructor(private readonly deps: Deps = browserDeps()) {
    super();
    this.browser = new TokenLibrary(deps.idb);
    this.browser.subscribe(() => this.emit());
  }

  get tokens(): readonly CustomToken[] {
    if (!this.account) return this.browser.tokens;
    const mine = this.account.tokens;
    return [...mine, ...this.browser.tokens.filter((t) => !this.account!.get(t.id))].sort(byName);
  }

  get error() { return this.browser.error || this.account?.error || ''; }
  /** Os tokens novos vão para a conta? */
  get inAccount() { return !!this.account; }
  /** Entrou de verdade (e não só com a cópia de quando havia internet)? */
  get signedIn() { return !!this.account && this.deps.auth.get().account?.id === this.account.user; }
  /** Tokens que estão só neste navegador, quando há uma conta para onde levar. */
  get onlyHere() { return this.signedIn ? this.browser.tokens.length : 0; }
  get pending() { return this.account?.pending ?? 0; }
  get refused() { return this.account?.refused ?? ''; }

  load(): Promise<void> {
    return (this.started ??= (async () => {
      this.deps.auth.subscribe(() => this.accountChanged());
      if (typeof window !== 'undefined') {
        window.addEventListener('online', () => void this.sync());
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible' && Date.now() - this.lastSync > FOCUS_MS) void this.sync();
        });
      }
      this.accountChanged();
      await Promise.all([this.browser.load(), this.account?.load()]);
    })());
  }

  async put(token: CustomToken): Promise<void> {
    await this.load();
    const account = this.account;
    // Editar um token que está só neste navegador não o leva para a conta.
    if (!account || (!account.get(token.id) && this.browser.tokens.some((t) => t.id === token.id))) return this.browser.put(token);
    await account.put(token);
    void this.sync();
  }

  async remove(id: string): Promise<void> {
    await this.load();
    await this.browser.remove(id);
    if (!this.account?.get(id)) return;
    await this.account.remove(id);
    void this.sync();
  }

  /** Leva para a conta os tokens deste navegador. Devolve quantos foram. */
  async moveToAccount(): Promise<number> {
    await this.load();
    const account = this.account;
    if (!account || !this.signedIn) throw new Error('Entre na sua conta primeiro.');
    // Sem conexão, não começa: melhor tudo no navegador do que metade em cada lugar.
    await this.syncOrThrow();
    const before = this.browser.tokens.length;
    let free = MAX_LIBRARY_TOKENS - account.tokens.length;
    let left = 0;
    for (let t of [...this.browser.tokens]) {
      const there = account.get(t.id);
      if (there && sameToken(there, t)) continue;
      if (free <= 0) { left++; continue; }
      // O mesmo id com outro conteúdo na conta: ficam os dois.
      if (there) t = await this.browser.rename(t, newTokenId());
      await account.put(t);
      free--;
    }
    await this.syncOrThrow();
    if (account.refused) throw new Error(account.refused);
    if (left) throw new Error(`Sua conta guarda até ${MAX_LIBRARY_TOKENS} tokens. ${left} ${left === 1 ? 'ficou' : 'ficaram'} só neste navegador.`);
    return before - this.browser.tokens.length;
  }

  /** Sai da conta por `signOut`. Devolve quantas mudanças ficaram esperando a pessoa voltar. */
  async leave(signOut: () => Promise<void>): Promise<number> {
    // Só espera se há algo para mandar: quem clica em sair e fecha a aba tem que sair mesmo.
    if (this.signedIn && this.pending) {
      await Promise.race([this.sync(), new Promise((r) => setTimeout(r, LEAVE_MS))]);
    }
    this.leaving = true;
    // Antes de sair, para as outras abas já encontrarem sem a marca.
    const user = this.remembered();
    this.remember(null);
    try {
      await signOut();
    } finally {
      this.leaving = false;
      if (this.deps.auth.get().account) this.remember(user);
    }
    if (this.deps.auth.get().account) return 0;
    this.seen = null;
    // A paleta pode nem ter sido aberta: a cópia da conta sai do mesmo jeito.
    const account = this.account ?? (user ? new AccountTokens(user, this.deps.remote(), this.deps.idb) : null);
    if (!account) return 0;
    // Se não der para limpar, sai do mesmo jeito.
    await account.forgetSynced().catch(() => undefined);
    const waiting = account.pending;
    account.close();
    this.use(null);
    return waiting;
  }

  /** Sincroniza agora, sem reclamar: o estado fica em `offline` e `refused`. */
  async sync(): Promise<void> {
    await this.syncOrThrow().catch(() => undefined);
  }

  private async syncOrThrow(): Promise<void> {
    if (this.running) {
      // Uma mudança feita no meio espera a volta seguinte.
      this.queued = true;
      return this.running;
    }
    clearTimeout(this.retry);
    this.running = (async () => {
      try {
        do { this.queued = false; await this.syncOnce(); } while (this.queued);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  private async syncOnce(): Promise<void> {
    const user = this.deps.auth.get().account?.id;
    if (!user || this.leaving) return;
    const account = this.account?.user === user ? this.account : new AccountTokens(user, this.deps.remote(), this.deps.idb);
    this.lastSync = Date.now();
    try {
      await account.sync();
      // Trocou de conta ou saiu enquanto sincronizava.
      if (this.leaving || this.deps.auth.get().account?.id !== user) {
        if (account !== this.account) account.close();
        return;
      }
      this.offline = false;
      if (account !== this.account) {
        this.remember(user);
        this.use(account);
      }
      for (const t of [...this.browser.tokens]) if (account.isSafe(t)) await this.browser.removeIfSame(t);
      this.emit();
    } catch (e) {
      if (account !== this.account) account.close();
      // O banco ainda não tem a tabela: segue só no navegador, como antes.
      if (!(e instanceof TokenRemoteError && e.kind === 'missing')) {
        this.offline = true;
        this.retry = setTimeout(() => void this.sync(), RETRY_MS);
      }
      this.emit();
      throw e;
    }
  }

  private accountChanged() {
    if (this.leaving) return;
    const user = this.deps.auth.get().account?.id ?? null;
    const known = this.deps.hasSession() ? this.remembered() : null;
    // Sem internet a sessão não abre, mas continua guardada: segue com a cópia da conta.
    // Saiu, a sessão acabou ou entrou outra conta: esconde na hora (sem apagar).
    const show = user && user !== known ? null : known;
    if (show !== (this.account?.user ?? null)) this.use(show ? new AccountTokens(show, this.deps.remote(), this.deps.idb) : null);
    if (user && user !== this.seen) {
      // Fora do aviso de login: o Supabase ainda está com a sessão presa nele.
      setTimeout(() => void this.sync(), 0);
    }
    this.seen = user;
    this.emit();
  }

  private use(next: AccountTokens | null) {
    this.account?.close();
    this.account = next;
    this.offline = false;
    next?.subscribe(() => this.emit());
    void next?.load();
    this.emit();
  }

  private remembered(): string | null {
    try { return this.deps.storage?.getItem(USER_KEY) ?? null; } catch { return null; }
  }
  private remember(user: string | null) {
    try {
      if (user) this.deps.storage?.setItem(USER_KEY, user);
      else this.deps.storage?.removeItem(USER_KEY);
    } catch {
      // Armazenamento bloqueado: só não lembra da conta quando estiver sem internet.
    }
  }
}

export const myTokens = new MyTokens();
