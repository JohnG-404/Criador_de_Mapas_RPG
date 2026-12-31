/** "Meus tokens" no Supabase (tabela atlas_tokens, só pelas funções atlas_*_token(s)). */
import { MAX_LIBRARY_TOKENS } from '../core/tokens/library';
import { isFakeCloud } from './auth';
import { getSupabase } from './supabase';

export interface RemoteEntry { id: string; rev: string; deleted: boolean }
export interface RemoteToken { id: string; rev: string; data: string }

/** `user` é sempre a conta que o app acha que está usando: o banco recusa se for outra. */
export interface TokenRemote {
  list(user: string): Promise<RemoteEntry[]>;
  /** No máximo GET_BATCH por vez. */
  get(user: string, ids: string[]): Promise<RemoteToken[]>;
  /** Versão nova, ou null se outro aparelho mudou o token antes (nada é gravado). */
  put(user: string, id: string, data: string, rev: string | null): Promise<string | null>;
  /** false se outro aparelho mudou o token antes (ele fica). */
  remove(user: string, id: string, rev: string | null): Promise<boolean>;
}

/** Igual ao limite da função no banco. */
export const GET_BATCH = 10;

/** `refused`: o banco recusou só este token (limite), os outros seguem. `missing`: o banco ainda não tem a tabela. */
export class TokenRemoteError extends Error {
  constructor(message: string, readonly kind: 'refused' | 'missing' | 'failed' = 'failed') { super(message); }
}

export function remoteError(e: { code?: string; message: string }): TokenRemoteError {
  if (e.code === 'PGRST202') return new TokenRemoteError('A conta ainda não guarda tokens.', 'missing');
  if (e.message.includes('limite de tokens')) return new TokenRemoteError(`Sua conta já tem ${MAX_LIBRARY_TOKENS} tokens, o máximo. Apague algum para guardar os outros.`, 'refused');
  if (e.message.includes('limite de espaço')) return new TokenRemoteError('O espaço dos tokens na sua conta acabou (30 MB). Apague algum para guardar os outros.', 'refused');
  if (e.message.includes('grande demais') || e.message.includes('token inválido')) return new TokenRemoteError('Um token é grande demais para a conta. Use uma imagem menor.', 'refused');
  return new TokenRemoteError('Não foi possível falar com a sua conta.');
}

function realRemote(): TokenRemote {
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await (await getSupabase()).rpc(fn, args);
    if (error) throw remoteError(error);
    return data as T;
  };
  return {
    list: (user) => rpc('atlas_list_tokens', { p_user: user }),
    get: (user, ids) => rpc('atlas_get_tokens', { p_user: user, p_ids: ids }),
    put: (user, id, data, rev) => rpc('atlas_put_token', { p_user: user, p_id: id, p_data: data, p_rev: rev }),
    remove: (user, id, rev) => rpc('atlas_delete_token', { p_user: user, p_id: id, p_rev: rev }),
  };
}

/** Nos testes de tela: guarda no localStorage, com as mesmas regras do banco. */
function fakeRemote(): TokenRemote {
  type Rows = Record<string, { rev: string; data: string | null }>;
  const key = (user: string) => `atlas-board:fake-tokens:${user}`;
  const read = (user: string): Rows => {
    const session = JSON.parse(localStorage.getItem('atlas-board:fake-session') || 'null') as { id: string } | null;
    if (session?.id !== user) throw remoteError({ message: 'a conta mudou' });
    return JSON.parse(localStorage.getItem(key(user)) || '{}') as Rows;
  };
  const write = (user: string, rows: Rows) => localStorage.setItem(key(user), JSON.stringify(rows));
  return {
    list: async (user) => Object.entries(read(user)).map(([id, r]) => ({ id, rev: r.rev, deleted: r.data === null })),
    get: async (user, ids) => Object.entries(read(user)).flatMap(([id, r]) => (ids.includes(id) && r.data !== null ? [{ id, rev: r.rev, data: r.data }] : [])),
    async put(user, id, data, rev) {
      const rows = read(user);
      const cur = rows[id];
      if (cur && cur.data !== null && cur.rev !== rev) return cur.data === data ? cur.rev : null;
      rows[id] = { rev: crypto.randomUUID(), data };
      write(user, rows);
      return rows[id].rev;
    },
    async remove(user, id, rev) {
      const rows = read(user);
      const cur = rows[id];
      if (!cur || cur.data === null) return true;
      if (cur.rev !== rev) return false;
      rows[id] = { rev: crypto.randomUUID(), data: null };
      write(user, rows);
      return true;
    },
  };
}

export const defaultRemote = () => (isFakeCloud() ? fakeRemote() : realRemote());
