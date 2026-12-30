/**
 * Só para os testes: um Postgres de verdade, na memória (PGlite), com as migrações
 * de supabase/migrations e o mínimo do Supabase de que elas precisam (auth.users,
 * auth.uid(), auth.jwt() e os papéis da API, com as permissões padrão de lá).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS = new URL('../../supabase/migrations/', import.meta.url);

const SUPABASE = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
  create schema auth;
  create table auth.users (id uuid primary key, email text);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
  grant usage on schema auth to anon, authenticated, service_role;
`;

export interface TestDb {
  pg: PGlite;
  addUser(id: string, email: string): Promise<void>;
  /** Roda como a API rodaria: papel authenticated com a conta, ou anon sem conta. */
  as<T>(user: string | null, sql: string, params?: unknown[]): Promise<T[]>;
}

export async function testDb(upTo?: string): Promise<TestDb> {
  const pg = await PGlite.create();
  await pg.exec(SUPABASE);
  for (const f of readdirSync(MIGRATIONS).sort()) {
    if (f.endsWith('.sql') && (!upTo || f < upTo)) await pg.exec(readFileSync(new URL(f, MIGRATIONS), 'utf8'));
  }
  return {
    pg,
    addUser: async (id, email) => { await pg.query('insert into auth.users values ($1, $2)', [id, email]); },
    as: (user, sql, params) => pg.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [user ? JSON.stringify({ sub: user, role: 'authenticated' }) : '']);
      await tx.exec(`set local role ${user ? 'authenticated' : 'anon'}`);
      return (await tx.query(sql, params)).rows as never[];
    }),
  };
}
