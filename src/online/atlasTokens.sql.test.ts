import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testDb, type TestDb } from './testDb';

const ANA = '00000000-0000-4000-8000-00000000000a';
const BIA = '00000000-0000-4000-8000-00000000000b';
const FILE = '20261230190000_atlas_tokens.sql';

let db: TestDb;
beforeAll(async () => { db = await testDb(); }, 60_000);
beforeEach(async () => {
  await db.pg.exec('delete from auth.users');
  await db.addUser(ANA, 'ana@exemplo.com');
  await db.addUser(BIA, 'bia@exemplo.com');
});

type Listed = { id: string; rev: string; deleted: boolean };
const list = (as: string | null, user = as) => db.as<Listed>(as, 'select * from public.atlas_list_tokens($1)', [user]);
const get = (as: string | null, ids: string[], user = as) =>
  db.as<{ id: string; data: string }>(as, 'select * from public.atlas_get_tokens($1, $2)', [user, ids]);
const put = async (as: string | null, id: string, data: string, rev: string | null = null, user = as) =>
  (await db.as<{ r: string | null }>(as, 'select public.atlas_put_token($1, $2, $3, $4) r', [user, id, data, rev]))[0].r;
const del = async (as: string | null, id: string, rev: string | null, user = as) =>
  (await db.as<{ r: boolean }>(as, 'select public.atlas_delete_token($1, $2, $3) r', [user, id, rev]))[0].r;

describe('cada conta só acessa os próprios tokens', () => {
  it('a Bia não lista, não lê, não muda e não apaga os da Ana', async () => {
    const rev = await put(ANA, 'tk-lyra', 'da ana');
    expect(await list(BIA)).toEqual([]);
    expect(await get(BIA, ['tk-lyra'])).toEqual([]);
    // Mesmo sabendo o id e a versão, o que ela grava ou apaga fica na conta dela.
    await put(BIA, 'tk-lyra', 'da bia', rev);
    expect(await get(ANA, ['tk-lyra'])).toEqual([{ id: 'tk-lyra', rev, data: 'da ana' }]);
    await del(BIA, 'tk-lyra', rev);
    expect(await get(ANA, ['tk-lyra'])).toEqual([{ id: 'tk-lyra', rev, data: 'da ana' }]);
  });

  it('dizer que é a Ana não adianta', async () => {
    const rev = await put(ANA, 'tk-lyra', 'da ana');
    await expect(list(BIA, ANA)).rejects.toThrow('a conta mudou');
    await expect(get(BIA, ['tk-lyra'], ANA)).rejects.toThrow('a conta mudou');
    await expect(put(BIA, 'tk-x', 'x', null, ANA)).rejects.toThrow('a conta mudou');
    await expect(del(BIA, 'tk-lyra', rev, ANA)).rejects.toThrow('a conta mudou');
    await expect(list(BIA, null)).rejects.toThrow('a conta mudou');
  });

  it('sem conta, nenhuma função abre', async () => {
    await expect(list(null, ANA)).rejects.toThrow('permission denied');
    await expect(get(null, ['tk-lyra'], ANA)).rejects.toThrow('permission denied');
    await expect(put(null, 'tk-x', 'x', null, ANA)).rejects.toThrow('permission denied');
    await expect(del(null, 'tk-x', null, ANA)).rejects.toThrow('permission denied');
  });

  it('a tabela não abre direto pela API, nem para o dono, e tem RLS sem políticas', async () => {
    await put(ANA, 'tk-lyra', 'da ana');
    for (const user of [ANA, BIA, null]) {
      await expect(db.as(user, 'select * from public.atlas_tokens')).rejects.toThrow('permission denied');
      await expect(db.as(user, `update public.atlas_tokens set data = 'x'`)).rejects.toThrow('permission denied');
      await expect(db.as(user, 'delete from public.atlas_tokens')).rejects.toThrow('permission denied');
      await expect(db.as(user, `insert into public.atlas_tokens (owner_id, id) values ('${ANA}', 'tk-x')`)).rejects.toThrow('permission denied');
    }
    const { rows } = await db.pg.query(`select relrowsecurity, (select count(*)::int from pg_policies where tablename = 'atlas_tokens') policies from pg_class where relname = 'atlas_tokens'`);
    expect(rows).toEqual([{ relrowsecurity: true, policies: 0 }]);
  });
});

describe('versões', () => {
  it('não passa por cima de uma mudança que o aparelho não viu', async () => {
    const r1 = await put(ANA, 'tk-a', 'v1');
    const r2 = await put(ANA, 'tk-a', 'v2', r1);
    expect(await put(ANA, 'tk-a', 'outra', r1)).toBeNull();
    expect(await put(ANA, 'tk-a', 'outra')).toBeNull();
    expect(await del(ANA, 'tk-a', r1)).toBe(false);
    expect((await get(ANA, ['tk-a']))[0].data).toBe('v2');
    // Repetir o mesmo envio (resposta perdida) não é conflito.
    expect(await put(ANA, 'tk-a', 'v2', r1)).toBe(r2);
  });

  it('apagar deixa o aviso e uma edição feita em outro aparelho traz de volta', async () => {
    const r1 = await put(ANA, 'tk-a', 'v1');
    expect(await del(ANA, 'tk-a', r1)).toBe(true);
    expect(await del(ANA, 'tk-a', r1)).toBe(true);
    expect(await list(ANA)).toEqual([expect.objectContaining({ id: 'tk-a', deleted: true })]);
    expect(await get(ANA, ['tk-a'])).toEqual([]);
    expect(await put(ANA, 'tk-a', 'editado', r1)).toMatch(/^[0-9a-f-]{36}$/);
    expect((await list(ANA))[0].deleted).toBe(false);
  });
});

describe('limites', () => {
  it('200 tokens por conta, sem contar os apagados', async () => {
    await db.pg.query(`insert into public.atlas_tokens (owner_id, id, data) select $1, 'tk-' || i, 'x' from generate_series(1, 200) i`, [ANA]);
    await expect(put(ANA, 'tk-novo', 'x')).rejects.toThrow('limite de tokens');
    const r = (await list(ANA)).find((t) => t.id === 'tk-1')!.rev;
    expect(await put(ANA, 'tk-1', 'mudar pode', r)).toBeTruthy();
    expect(await put(BIA, 'tk-novo', 'x')).toBeTruthy();
    await del(ANA, 'tk-2', (await list(ANA)).find((t) => t.id === 'tk-2')!.rev);
    expect(await put(ANA, 'tk-novo', 'x')).toBeTruthy();
  });

  it('30 MB por conta, 700 mil letras por token e id no formato certo', async () => {
    await db.pg.query(`insert into public.atlas_tokens (owner_id, id, data) select $1, 'tk-' || i, repeat('x', 650000) from generate_series(1, 48) i`, [ANA]);
    await expect(put(ANA, 'tk-novo', 'x'.repeat(650_000))).rejects.toThrow('limite de espaço');
    await expect(put(BIA, 'tk-novo', 'x'.repeat(700_001))).rejects.toThrow('grande demais');
    await expect(put(BIA, '../x', 'x')).rejects.toThrow('token inválido');
    await expect(get(BIA, Array.from({ length: 11 }, (_, i) => `tk-${i}`))).rejects.toThrow('pedido grande demais');
  });
});

describe('migração', () => {
  it('não muda nada do que já existe', async () => {
    const before = await testDb(FILE);
    await before.addUser(ANA, 'ana@exemplo.com');
    await before.as(ANA, `select public.atlas_put_map(null, repeat('a', 48), 'Mapa', '{}')`);
    const snapshot = async () => ({
      maps: (await before.pg.query('select * from public.atlas_maps')).rows,
      tables: (await before.pg.query(`select table_name, column_name, data_type, column_default, is_nullable from information_schema.columns where table_schema in ('public', 'auth') and table_name <> 'atlas_tokens' order by 1, 2`)).rows,
      functions: (await before.pg.query(`select proname, pg_get_functiondef(oid) def, proacl::text from pg_proc where pronamespace in ('public'::regnamespace, 'auth'::regnamespace) and proname not in ('atlas_token_user', 'atlas_list_tokens', 'atlas_get_tokens', 'atlas_put_token', 'atlas_delete_token') order by 1`)).rows,
      grants: (await before.pg.query(`select relname, relacl::text, relrowsecurity from pg_class where relkind = 'r' and relnamespace in ('public'::regnamespace, 'auth'::regnamespace) and relname <> 'atlas_tokens' order by 1`)).rows,
    });
    const old = await snapshot();
    expect(old.maps).toHaveLength(1);
    await before.pg.exec(readFileSync(new URL(`../../supabase/migrations/${FILE}`, import.meta.url), 'utf8'));
    expect(await snapshot()).toEqual(old);
  });

  it('os tokens saem junto com a conta', async () => {
    await put(ANA, 'tk-a', 'x');
    await db.pg.query('delete from auth.users where id = $1', [ANA]);
    expect((await db.pg.query('select * from public.atlas_tokens')).rows).toEqual([]);
  });
});
