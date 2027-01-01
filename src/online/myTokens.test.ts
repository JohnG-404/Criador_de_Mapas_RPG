import { IDBFactory } from 'fake-indexeddb';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { blankSheet, type CustomToken } from '../core/tokens/library';
import { TokenLibrary } from '../core/tokens/store';
import { AccountTokens } from './accountTokens';
import type { Account } from './auth';
import { MyTokens } from './myTokens';
import { testDb, type TestDb } from './testDb';
import { remoteError, type TokenRemote } from './tokenRemote';

// O app inteiro de "Meus tokens" contra as funções de verdade do banco (Postgres em memória).

const ANA: Account = { id: '00000000-0000-4000-8000-00000000000a', email: 'ana@exemplo.com' };
const BIA: Account = { id: '00000000-0000-4000-8000-00000000000b', email: 'bia@exemplo.com' };

let db: TestDb;
beforeAll(async () => { db = await testDb(); }, 60_000);
beforeEach(async () => {
  await db.pg.exec('delete from auth.users');
  for (const u of [ANA, BIA]) await db.addUser(u.id, u.email);
});

const token = (name: string, patch: Partial<CustomToken> = {}): CustomToken => ({
  id: `tk-${name.toLowerCase()}`, name, kind: 'npc', system: 'dnd', size: 1, color: '#2e6fb5', sheet: blankSheet('dnd'), updatedAt: 1, ...patch,
});

/** Um navegador: banco local, sessão e internet próprios. */
class Device {
  readonly idb = new IDBFactory();
  account: Account | null = null;
  online = true;
  /** O banco ainda não recebeu a migração. */
  missing = false;
  /** Roda uma vez, no meio de um envio. */
  duringPut: (() => Promise<void>) | null = null;
  private listeners = new Set<() => void>();
  private store = new Map<string, string>();
  app: MyTokens = this.open();

  open(): MyTokens {
    return (this.app = new MyTokens({
      idb: this.idb,
      remote: () => this.remote(),
      auth: { get: () => ({ account: this.account }), subscribe: (fn) => { this.listeners.add(fn); return () => this.listeners.delete(fn); } },
      hasSession: () => this.session,
      storage: { getItem: (k) => this.store.get(k) ?? null, setItem: (k, v) => { this.store.set(k, v); }, removeItem: (k) => { this.store.delete(k); } },
    }));
  }
  /** Fica guardada mesmo quando, sem internet, a conta não abre. */
  session = false;

  set(a: Account | null) { this.account = a; this.session = !!a; this.listeners.forEach((fn) => fn()); }
  async enter(a: Account) {
    await this.app.load();
    this.set(a);
    // O login agenda uma sincronização para o próximo instante. Espera ela começar, para o
    // sync() abaixo a incluir; senão ela pode cair no meio do passo seguinte do teste.
    await new Promise((r) => setTimeout(r, 0));
    await this.app.sync();
  }
  leave() { return this.app.leave(async () => this.set(null)); }
  /** Fecha e abre o app de novo. */
  async reload() { this.listeners.clear(); this.open(); await this.app.load(); await this.app.sync(); }
  names() { return this.app.tokens.map((t) => t.name); }

  private remote(): TokenRemote {
    const call = async <T>(sql: string, params: unknown[]): Promise<T[]> => {
      if (!this.online) throw remoteError({ message: 'TypeError: Failed to fetch' });
      if (this.missing) throw remoteError({ code: 'PGRST202', message: 'Could not find the function' });
      try { return await db.as<T>(this.account?.id ?? null, sql, params); } catch (e) { throw remoteError(e as Error); }
    };
    return {
      list: (u) => call('select * from public.atlas_list_tokens($1)', [u]),
      get: (u, ids) => call('select * from public.atlas_get_tokens($1, $2)', [u, ids]),
      put: async (u, id, data, rev) => {
        const r = (await call<{ r: string | null }>('select public.atlas_put_token($1, $2, $3, $4) r', [u, id, data, rev]))[0].r;
        const hook = this.duringPut;
        this.duringPut = null;
        await hook?.();
        return r;
      },
      remove: async (u, id, rev) => (await call<{ r: boolean }>('select public.atlas_delete_token($1, $2, $3) r', [u, id, rev]))[0].r,
    };
  }
}

const inBrowser = async (d: Device) => { const l = new TokenLibrary(d.idb); await l.load(); return l.tokens.map((t) => t.name); };
const inDb = async (a: Account) => (await db.pg.query<{ data: string }>('select data from public.atlas_tokens where owner_id = $1 and data is not null', [a.id])).rows.map((r) => (JSON.parse(r.data) as CustomToken).name).sort();

/** Aparelho que já tinha tokens antes de existir conta. */
async function oldBrowser(...names: string[]) {
  const d = new Device();
  const lib = new TokenLibrary(d.idb);
  for (const n of names) await lib.put(token(n));
  return d;
}

describe('levar os tokens do navegador para a conta', () => {
  it('entrar não mexe em nada; Guardar na conta leva todos e aparecem em outro aparelho', async () => {
    const pc = await oldBrowser('Lyra', 'Goblin');
    await pc.enter(ANA);
    expect(pc.names()).toEqual(['Goblin', 'Lyra']);
    expect(pc.app.onlyHere).toBe(2);
    expect(await inDb(ANA)).toEqual([]);

    expect(await pc.app.moveToAccount()).toBe(2);
    expect(pc.names()).toEqual(['Goblin', 'Lyra']);
    expect(pc.app.onlyHere).toBe(0);
    expect(await inDb(ANA)).toEqual(['Goblin', 'Lyra']);
    expect(await inBrowser(pc)).toEqual([]);

    const tablet = new Device();
    await tablet.enter(ANA);
    expect(tablet.app.tokens).toEqual(pc.app.tokens);
  });

  it('sem internet não começa, e nada sai do navegador', async () => {
    const pc = await oldBrowser('Lyra');
    await pc.enter(ANA);
    pc.online = false;
    await expect(pc.app.moveToAccount()).rejects.toThrow('Não foi possível falar com a sua conta');
    expect(await inBrowser(pc)).toEqual(['Lyra']);
    expect(pc.names()).toEqual(['Lyra']);
  });

  it('a internet cai no meio: continuam no navegador até a conta confirmar', async () => {
    const pc = await oldBrowser('Goblin', 'Lyra');
    await pc.enter(ANA);
    pc.duringPut = async () => { pc.online = false; };
    await expect(pc.app.moveToAccount()).rejects.toThrow();
    expect(await inBrowser(pc)).toEqual(['Goblin', 'Lyra']);
    expect(pc.names()).toEqual(['Goblin', 'Lyra']);
    pc.online = true;
    await pc.reload();
    expect(pc.names()).toEqual(['Goblin', 'Lyra']);
    expect(await inBrowser(pc)).toEqual([]);
    expect(await inDb(ANA)).toEqual(['Goblin', 'Lyra']);
  });

  it('a conta cheia recusa: o token fica no navegador e o motivo aparece', async () => {
    await db.pg.query(`insert into public.atlas_tokens (owner_id, id, data) select $1, 'tk-' || i, $2 from generate_series(1, 200) i`, [ANA.id, JSON.stringify(token('Orc'))]);
    const pc = await oldBrowser('Lyra');
    await pc.enter(ANA);
    await expect(pc.app.moveToAccount()).rejects.toThrow('até 200 tokens. 1 ficou só neste navegador');
    expect(await inBrowser(pc)).toEqual(['Lyra']);
    expect(pc.names()).toContain('Lyra');
  });

  it('com o mesmo id e conteúdo diferente na conta, ficam os dois', async () => {
    const a = await oldBrowser('Lyra');
    const b = new Device();
    await new TokenLibrary(b.idb).put(token('Outra', { id: 'tk-lyra' }));
    await a.enter(ANA);
    await a.app.moveToAccount();
    await b.enter(ANA);
    await b.app.moveToAccount();
    expect(await inDb(ANA)).toEqual(['Lyra', 'Outra']);
  });
});

describe('cada pessoa com os seus', () => {
  it('no mesmo computador, a Bia não vê nem recebe os da Ana', async () => {
    const pc = await oldBrowser('Lyra');
    await pc.enter(ANA);
    await pc.app.moveToAccount();
    await pc.app.put(token('Capitã', { id: 'tk-capita' }));
    expect(await pc.leave()).toBe(0);
    expect(pc.names()).toEqual([]);

    await pc.enter(BIA);
    expect(pc.names()).toEqual([]);
    await pc.app.put(token('Da Bia', { id: 'tk-bia' }));
    await pc.app.sync();
    expect(await inDb(BIA)).toEqual(['Da Bia']);
    expect(await inDb(ANA)).toEqual(['Capitã', 'Lyra']);
    await pc.leave();

    await pc.enter(ANA);
    expect(pc.names()).toEqual(['Capitã', 'Lyra']);
  });

  it('trocar de conta sem sair esconde na hora, e o que não subiu espera a dona', async () => {
    const pc = new Device();
    await pc.enter(ANA);
    pc.online = false;
    await pc.app.put(token('Lyra'));
    pc.set(BIA);
    expect(pc.names()).toEqual([]);
    pc.online = true;
    await pc.app.sync();
    expect(pc.names()).toEqual([]);
    expect(await inDb(BIA)).toEqual([]);
    await pc.leave();
    await pc.enter(ANA);
    expect(pc.names()).toEqual(['Lyra']);
    expect(await inDb(ANA)).toEqual(['Lyra']);
  });

  it('trocar de conta no meio do envio não grava na conta errada', async () => {
    const pc = await oldBrowser('Goblin', 'Lyra');
    await pc.enter(ANA);
    pc.duringPut = async () => pc.set(BIA);
    await pc.app.moveToAccount().catch(() => undefined);
    await pc.app.sync();
    expect(await inDb(BIA)).toEqual([]);
    expect(await inBrowser(pc)).toEqual(['Goblin', 'Lyra']);
  });

  it('sair sem internet avisa quantas mudanças esperam e não perde nenhuma', async () => {
    const pc = new Device();
    await pc.enter(ANA);
    pc.online = false;
    await pc.app.put(token('Lyra'));
    expect(await pc.leave()).toBe(1);
    expect(pc.names()).toEqual([]);
    pc.online = true;
    await pc.enter(ANA);
    expect(pc.names()).toEqual(['Lyra']);
    expect(await inDb(ANA)).toEqual(['Lyra']);
  });
});

describe('sair da conta', () => {
  it('sai na hora, sem esperar o banco do navegador, e tira a cópia mesmo sem abrir a paleta', async () => {
    const pc = new Device();
    await pc.enter(ANA);
    await pc.app.put(token('Lyra'));
    await pc.app.sync();
    const app = pc.open();
    let out = false;
    const leaving = app.leave(async () => { out = true; pc.set(null); });
    expect(out).toBe(true);
    expect(await leaving).toBe(0);
    const left = new AccountTokens(ANA.id, null as never, pc.idb);
    await left.load();
    expect(left.tokens).toEqual([]);
    expect(await inDb(ANA)).toEqual(['Lyra']);
  });
});

describe('dois aparelhos', () => {
  async function pair() {
    const pc = new Device(), tablet = new Device();
    await pc.enter(ANA);
    await pc.app.put(token('Lyra'));
    await pc.app.sync();
    await tablet.enter(ANA);
    return { pc, tablet };
  }

  it('editar e apagar chegam no outro', async () => {
    const { pc, tablet } = await pair();
    await pc.app.put(token('Lyra', { size: 2 }));
    await pc.app.sync();
    await tablet.app.sync();
    expect(tablet.app.tokens[0].size).toBe(2);
    await tablet.app.remove('tk-lyra');
    await tablet.app.sync();
    await pc.app.sync();
    expect(pc.names()).toEqual([]);
  });

  it('editado nos dois sem internet: ficam as duas versões', async () => {
    const { pc, tablet } = await pair();
    tablet.online = false;
    await tablet.app.put(token('Lyra', { size: 3 }));
    await pc.app.put(token('Lyra', { size: 2 }));
    await pc.app.sync();
    tablet.online = true;
    await tablet.app.sync();
    await pc.app.sync();
    for (const d of [pc, tablet]) expect(d.app.tokens.map((t) => [t.name, t.size])).toEqual([['Lyra', 2], ['Lyra (conflito)', 3]]);
  });

  it('apagado em um e editado no outro: a edição fica', async () => {
    const { pc, tablet } = await pair();
    tablet.online = false;
    await tablet.app.remove('tk-lyra');
    await pc.app.put(token('Lyra', { size: 2 }));
    await pc.app.sync();
    tablet.online = true;
    await tablet.app.sync();
    expect(tablet.app.tokens.map((t) => t.size)).toEqual([2]);
    expect(await inDb(ANA)).toEqual(['Lyra']);
  });

  it('editar de novo enquanto sobe não perde a segunda edição', async () => {
    const { pc, tablet } = await pair();
    pc.duringPut = () => pc.app.put(token('Lyra', { size: 3 }));
    await pc.app.put(token('Lyra', { size: 2 }));
    await pc.app.sync();
    await tablet.app.sync();
    expect(tablet.app.tokens.map((t) => t.size)).toEqual([3]);
    expect(pc.app.pending).toBe(0);
  });

  it('se a conta voltar vazia, sem aviso de apagado, os tokens daqui sobem de novo', async () => {
    const { pc } = await pair();
    await db.pg.exec('delete from public.atlas_tokens');
    await pc.app.sync();
    expect(pc.names()).toEqual(['Lyra']);
    expect(await inDb(ANA)).toEqual(['Lyra']);
  });
});

describe('sem a conta à mão', () => {
  it('sem internet, abre com a cópia da conta e sobe as mudanças depois', async () => {
    const pc = new Device();
    await pc.enter(ANA);
    await pc.app.put(token('Lyra'));
    await pc.app.sync();
    // O Supabase não consegue renovar a sessão sem internet: ela fica guardada, mas a conta não abre.
    pc.online = false;
    pc.account = null;
    await pc.reload();
    expect(pc.names()).toEqual(['Lyra']);
    await pc.app.put(token('Goblin'));
    pc.online = true;
    pc.set(ANA);
    await pc.app.sync();
    expect(await inDb(ANA)).toEqual(['Goblin', 'Lyra']);
  });

  it('a sessão acabou de vez: os tokens da conta somem da tela e voltam ao entrar', async () => {
    const pc = new Device();
    await pc.enter(ANA);
    await pc.app.put(token('Lyra'));
    await pc.app.sync();
    pc.set(null);
    expect(pc.names()).toEqual([]);
    await pc.enter(ANA);
    expect(pc.names()).toEqual(['Lyra']);
  });

  it('com o banco ainda sem a tabela, tudo segue só no navegador', async () => {
    const pc = await oldBrowser('Lyra');
    pc.missing = true;
    await pc.enter(ANA);
    await pc.app.put(token('Goblin'));
    expect(pc.names()).toEqual(['Goblin', 'Lyra']);
    expect(await inBrowser(pc)).toEqual(['Goblin', 'Lyra']);
    expect([pc.app.onlyHere, pc.app.offline, pc.app.refused, pc.app.error]).toEqual([0, false, '', '']);
  });
});
