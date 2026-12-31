-- Atlas Board: "Meus tokens" guardados na conta.
-- Só acrescenta: uma tabela e cinco funções novas (prefixo atlas_). Nada que já
-- existe é alterado. "create" sem "or replace" e sem "if not exists" de propósito:
-- se algum nome já existir, a migração para inteira em vez de mudar algo.

create table public.atlas_tokens (
  -- Dado pessoal: sai junto com a conta.
  owner_id uuid not null references auth.users (id) on delete cascade,
  -- Id criado no navegador. Só é único dentro da conta.
  id text not null check (id ~ '^tk-[A-Za-z0-9_-]{1,40}$'),
  -- O token em JSON (nome, imagem e ficha). Nulo = apagado: a linha fica como
  -- aviso, para os outros aparelhos da pessoa apagarem a cópia deles.
  data text check (length(data) <= 700000),
  -- Muda a cada gravação. O aparelho diz qual versão conhecia, e assim não passa
  -- por cima de uma mudança que ainda não viu.
  rev uuid not null default gen_random_uuid(),
  updated_at timestamptz not null default now(),
  primary key (owner_id, id)
);

alter table public.atlas_tokens enable row level security;
-- Sem políticas: só as funções abaixo leem e escrevem.
revoke all on public.atlas_tokens from public, anon, authenticated;

-- A conta de quem chama. p_user é a conta que o app acha que está usando: se a
-- pessoa trocou de conta no meio da sincronização, para antes de misturar as duas.
create function public.atlas_token_user(p_user uuid)
returns uuid
language plpgsql
stable
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'entre na sua conta';
  end if;
  if p_user is distinct from v_uid then
    raise exception 'a conta mudou';
  end if;
  return v_uid;
end;
$$;

-- Lista leve, sem o conteúdo: o app baixa só o que mudou. No máximo 700 linhas
-- (200 tokens e 500 avisos de "apagado"): a API corta respostas acima de 1000.
create function public.atlas_list_tokens(p_user uuid)
returns table (id text, rev uuid, deleted boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.atlas_token_user(p_user);
begin
  return query
    select t.id, t.rev, t.data is null from public.atlas_tokens t where t.owner_id = v_uid;
end;
$$;

create function public.atlas_get_tokens(p_user uuid, p_ids text[])
returns table (id text, rev uuid, data text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.atlas_token_user(p_user);
begin
  if coalesce(cardinality(p_ids), 0) > 10 then
    raise exception 'pedido grande demais';
  end if;
  return query
    select t.id, t.rev, t.data
      from public.atlas_tokens t
     where t.owner_id = v_uid and t.id = any (p_ids) and t.data is not null;
end;
$$;

-- Guarda um token. p_rev é a versão que o aparelho conhecia (nula se é novo).
-- Devolve a versão nova, ou nulo se outro aparelho mudou o token antes: aí nada
-- é gravado e o app fica com os dois.
create function public.atlas_put_token(p_user uuid, p_id text, p_data text, p_rev uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.atlas_token_user(p_user);
  v_row public.atlas_tokens%rowtype;
  v_known boolean;
  v_count bigint;
  v_bytes bigint;
  v_rev uuid;
begin
  if p_id is null or p_id !~ '^tk-[A-Za-z0-9_-]{1,40}$' or p_data is null then
    raise exception 'token inválido';
  end if;
  if length(p_data) > 700000 then
    raise exception 'token grande demais';
  end if;
  -- Uma gravação por vez em cada conta: os limites abaixo valem mesmo com pedidos juntos.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('atlas_tokens:' || v_uid::text, 0));

  select * into v_row from public.atlas_tokens t where t.owner_id = v_uid and t.id = p_id;
  v_known := found;
  if v_known and v_row.data is not null and v_row.rev is distinct from p_rev then
    -- O mesmo conteúdo de novo (a resposta anterior se perdeu no caminho): já está guardado.
    if v_row.data = p_data then
      return v_row.rev;
    end if;
    return null;
  end if;

  select count(*), coalesce(sum(octet_length(t.data)), 0) into v_count, v_bytes
    from public.atlas_tokens t
   where t.owner_id = v_uid and t.id <> p_id and t.data is not null;
  if v_count >= 200 then
    raise exception 'limite de tokens';
  end if;
  if v_bytes + octet_length(p_data) > 31457280 then
    raise exception 'limite de espaço';
  end if;

  if v_known then
    update public.atlas_tokens t
       set data = p_data, rev = gen_random_uuid(), updated_at = now()
     where t.owner_id = v_uid and t.id = p_id
    returning t.rev into v_rev;
  else
    insert into public.atlas_tokens as t (owner_id, id, data) values (v_uid, p_id, p_data)
    returning t.rev into v_rev;
  end if;
  return v_rev;
end;
$$;

-- Apaga um token. Falso se outro aparelho mudou o token antes: ele fica.
create function public.atlas_delete_token(p_user uuid, p_id text, p_rev uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.atlas_token_user(p_user);
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('atlas_tokens:' || v_uid::text, 0));
  update public.atlas_tokens t
     set data = null, rev = gen_random_uuid(), updated_at = now()
   where t.owner_id = v_uid and t.id = p_id and t.data is not null and t.rev = p_rev;
  if not found then
    return not exists (
      select 1 from public.atlas_tokens t where t.owner_id = v_uid and t.id = p_id and t.data is not null);
  end if;
  -- Guarda só os 500 avisos de "apagado" mais novos.
  delete from public.atlas_tokens t
   where t.owner_id = v_uid and t.data is null
     and t.id in (
       select o.id from public.atlas_tokens o
        where o.owner_id = v_uid and o.data is null
        order by o.updated_at desc, o.id
        offset 500);
  return true;
end;
$$;

-- Permissões: só quem entrou na conta chama; a função interna não fica exposta.
revoke all on function public.atlas_token_user(uuid) from public, anon, authenticated;
revoke all on function public.atlas_list_tokens(uuid) from public, anon;
revoke all on function public.atlas_get_tokens(uuid, text[]) from public, anon;
revoke all on function public.atlas_put_token(uuid, text, text, uuid) from public, anon;
revoke all on function public.atlas_delete_token(uuid, text, uuid) from public, anon;

grant execute on function public.atlas_list_tokens(uuid) to authenticated;
grant execute on function public.atlas_get_tokens(uuid, text[]) to authenticated;
grant execute on function public.atlas_put_token(uuid, text, text, uuid) to authenticated;
grant execute on function public.atlas_delete_token(uuid, text, uuid) to authenticated;
