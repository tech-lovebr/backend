-- ==============================================================================
-- LOVE — Indicar um amigo (programa de indicação de anfitriões)
--
-- Rode no SQL Editor. É idempotente (pode rodar mais de uma vez).
--
-- Como funciona:
--   1. O anfitrião digita o e-mail de um amigo em "Indicar um amigo"
--      (/indicar-amigo). criar_indicacao() grava a indicação e a plataforma
--      chama /api/indicar-amigo, que manda o e-mail com o link
--      love.com.br/cadastro?indicacao=<id>.
--   2. O amigo cria a conta. Ao entrar na plataforma, vincular_indicacao()
--      liga a conta nova à indicação (pelo link guardado no navegador ou,
--      sem ele, pelo mesmo e-mail). Só vale para conta criada DEPOIS da
--      indicação, e cada conta só pode ter sido indicada por uma pessoa.
--   3. Quando os convidados do amigo compram presentes, quem indicou ganha
--      a porcentagem definida pelo Admin sobre a comissão da Love
--      (presentes_contribuicoes.comissao_love, só presentes pagos).
--
-- A porcentagem fica em afiliados_config (uma linha só), editada no Admin.
-- A página do anfitrião lê o valor dali, então muda junto.
-- ==============================================================================

-- 1. Configuração do programa (uma linha, id = 1) ------------------------------
create table if not exists afiliados_config (
  id int primary key default 1 check (id = 1),
  comissao_percentual numeric(5,2) not null default 10 check (comissao_percentual >= 0 and comissao_percentual <= 100),
  ativo boolean not null default true,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid references auth.users (id) on delete set null
);
insert into afiliados_config (id) values (1) on conflict (id) do nothing;

comment on table afiliados_config is
  'Indicar um amigo: % que quem indicou ganha sobre a comissão da Love nos presentes do indicado. Editado no Admin.';

alter table afiliados_config enable row level security;
drop policy if exists afiliados_config_ler on afiliados_config;
create policy afiliados_config_ler on afiliados_config
  for select to authenticated using (true);
drop policy if exists afiliados_config_admin on afiliados_config;
create policy afiliados_config_admin on afiliados_config
  for all to authenticated using (is_admin()) with check (is_admin() and id = 1);

-- 2. Indicações ---------------------------------------------------------------
create table if not exists indicacoes (
  id uuid primary key default gen_random_uuid(),
  indicador_id uuid not null references clientes (id) on delete cascade,
  email text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 254),
  status text not null default 'enviado' check (status in ('enviado', 'cadastrado')),
  indicado_id uuid references clientes (id) on delete set null,
  criado_em timestamptz not null default now(),
  enviado_em timestamptz,
  cadastrado_em timestamptz
);
create unique index if not exists indicacoes_indicador_email_idx on indicacoes (indicador_id, lower(email));
create unique index if not exists indicacoes_indicado_idx on indicacoes (indicado_id) where indicado_id is not null;
create index if not exists indicacoes_email_idx on indicacoes (lower(email));

comment on table indicacoes is
  'Indicar um amigo: quem indicou (indicador_id), o e-mail indicado e, depois do cadastro, a conta criada (indicado_id).';

alter table indicacoes enable row level security;
-- O anfitrião vê as próprias indicações; o Admin vê todas. Gravar, só pelas funções abaixo.
drop policy if exists indicacoes_ler on indicacoes;
create policy indicacoes_ler on indicacoes
  for select to authenticated using (indicador_id = auth.uid() or is_admin());
drop policy if exists indicacoes_admin on indicacoes;
create policy indicacoes_admin on indicacoes
  for all to authenticated using (is_admin()) with check (is_admin());

-- 3. Criar uma indicação (página Indicar um amigo) -----------------------------
-- Erros: email_invalido, proprio_email, ja_tem_conta, ja_indicado, limite_diario.
-- Indicar de novo o mesmo e-mail (ainda sem conta) só reenvia: devolve o mesmo id.
create or replace function criar_indicacao(p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_eu uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_meu_email text;
  v_existente indicacoes%rowtype;
  v_id uuid;
begin
  if v_eu is null or not exists (select 1 from clientes where id = v_eu) then
    return jsonb_build_object('ok', false, 'erro', 'sem_conta');
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 254 then
    return jsonb_build_object('ok', false, 'erro', 'email_invalido');
  end if;
  select lower(email) into v_meu_email from auth.users where id = v_eu;
  if v_email = v_meu_email then
    return jsonb_build_object('ok', false, 'erro', 'proprio_email');
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    return jsonb_build_object('ok', false, 'erro', 'ja_tem_conta');
  end if;

  select * into v_existente from indicacoes where indicador_id = v_eu and lower(email) = v_email;
  if found then
    return jsonb_build_object('ok', true, 'id', v_existente.id, 'reenvio', true);
  end if;

  -- Outra pessoa já indicou este e-mail: o amigo fica com quem indicou primeiro.
  if exists (select 1 from indicacoes where lower(email) = v_email) then
    return jsonb_build_object('ok', false, 'erro', 'ja_indicado');
  end if;

  if (select count(*) from indicacoes where indicador_id = v_eu and criado_em > now() - interval '1 day') >= 20 then
    return jsonb_build_object('ok', false, 'erro', 'limite_diario');
  end if;

  insert into indicacoes (indicador_id, email) values (v_eu, v_email) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'reenvio', false);
end;
$$;
revoke all on function criar_indicacao(text) from public, anon;
grant execute on function criar_indicacao(text) to authenticated;

-- 4. Ligar a conta nova à indicação (chamada ao entrar na plataforma) ----------
-- p_indicacao: id do link /cadastro?indicacao=<id> guardado no navegador (pode
-- ser null; aí procura pelo e-mail da conta).
create or replace function vincular_indicacao(p_indicacao uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_eu uuid := auth.uid();
  v_criado timestamptz;
  v_email text;
  v_ind indicacoes%rowtype;
begin
  if v_eu is null then return jsonb_build_object('ok', false, 'erro', 'sem_sessao'); end if;
  select created_at into v_criado from clientes where id = v_eu;
  if not found then return jsonb_build_object('ok', false, 'erro', 'sem_conta'); end if;
  if exists (select 1 from indicacoes where indicado_id = v_eu) then
    return jsonb_build_object('ok', true, 'vinculado', false, 'motivo', 'ja_vinculado');
  end if;
  select lower(email) into v_email from auth.users where id = v_eu;

  if p_indicacao is not null then
    select * into v_ind from indicacoes
     where id = p_indicacao and status = 'enviado' and indicado_id is null and indicador_id <> v_eu;
  end if;
  if v_ind.id is null then
    select * into v_ind from indicacoes
     where lower(email) = v_email and status = 'enviado' and indicado_id is null and indicador_id <> v_eu
     order by criado_em asc limit 1;
  end if;
  if v_ind.id is null then
    return jsonb_build_object('ok', true, 'vinculado', false, 'motivo', 'sem_indicacao');
  end if;
  -- Só conta criada depois da indicação (quem já tinha conta não vale).
  if v_criado is null or v_criado < v_ind.criado_em then
    return jsonb_build_object('ok', true, 'vinculado', false, 'motivo', 'conta_anterior');
  end if;

  update indicacoes
     set indicado_id = v_eu, status = 'cadastrado', cadastrado_em = now()
   where id = v_ind.id;
  return jsonb_build_object('ok', true, 'vinculado', true);
end;
$$;
revoke all on function vincular_indicacao(uuid) from public, anon;
grant execute on function vincular_indicacao(uuid) to authenticated;

-- 5. Minhas indicações (página do anfitrião) ------------------------------------
-- Uma linha por indicação, com o que ela já rendeu (presentes pagos dos eventos
-- do indicado × comissão da Love × porcentagem atual do programa).
create or replace function minhas_indicacoes()
returns table (
  id uuid,
  email text,
  status text,
  criado_em timestamptz,
  cadastrado_em timestamptz,
  presentes_pagos int,
  ganho numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with cfg as (select coalesce((select comissao_percentual from afiliados_config where id = 1), 0) as pct)
  select i.id, i.email, i.status, i.criado_em, i.cadastrado_em,
         coalesce(g.qtd, 0)::int as presentes_pagos,
         round(coalesce(g.comissao, 0) * (select pct from cfg) / 100, 2) as ganho
    from indicacoes i
    left join lateral (
      select count(*) as qtd, sum(coalesce(pc.comissao_love, 0)) as comissao
        from presentes_contribuicoes pc
        join eventos e on e.id = pc.evento_id
       where i.indicado_id is not null
         and e.cliente_id = i.indicado_id
         and pc.status = 'pago'
         and pc.pago_em >= i.cadastrado_em
    ) g on true
   where i.indicador_id = auth.uid()
   order by i.criado_em desc;
$$;
revoke all on function minhas_indicacoes() from public, anon;
grant execute on function minhas_indicacoes() to authenticated;

-- 6. Admin: todas as indicações com quem indicou e quem se cadastrou -----------
create or replace function admin_listar_indicacoes()
returns table (
  id uuid,
  indicador_id uuid,
  indicador_nome text,
  indicador_email text,
  email_indicado text,
  indicado_id uuid,
  indicado_nome text,
  status text,
  criado_em timestamptz,
  enviado_em timestamptz,
  cadastrado_em timestamptz,
  presentes_pagos int,
  comissao_love numeric,
  ganho_indicador numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_pct numeric := coalesce((select comissao_percentual from afiliados_config where id = 1), 0);
begin
  if not is_admin() then raise exception 'apenas_admin'; end if;
  return query
  select i.id, i.indicador_id,
         coalesce(nullif(trim(ci.full_name), ''), ci.email)::text, ci.email::text,
         i.email, i.indicado_id,
         coalesce(nullif(trim(cn.full_name), ''), cn.email)::text,
         i.status, i.criado_em, i.enviado_em, i.cadastrado_em,
         coalesce(g.qtd, 0)::int,
         round(coalesce(g.comissao, 0), 2),
         round(coalesce(g.comissao, 0) * v_pct / 100, 2)
    from indicacoes i
    join clientes ci on ci.id = i.indicador_id
    left join clientes cn on cn.id = i.indicado_id
    left join lateral (
      select count(*) as qtd, sum(coalesce(pc.comissao_love, 0)) as comissao
        from presentes_contribuicoes pc
        join eventos e on e.id = pc.evento_id
       where i.indicado_id is not null
         and e.cliente_id = i.indicado_id
         and pc.status = 'pago'
         and pc.pago_em >= i.cadastrado_em
    ) g on true
   order by i.criado_em desc;
end;
$$;
revoke all on function admin_listar_indicacoes() from public, anon;
grant execute on function admin_listar_indicacoes() to authenticated;

-- 7. Texto do e-mail (Admin › E-mails › Templates). Variáveis: {{nome}} (nome de
-- quem indicou) e {{link}} (cadastro com a indicação). Não sobrescreve edição.
insert into email_templates (nome, categoria, assunto, html)
select 'Indicação de amigo', 'Convites', '{{nome}} convidou você para a Love',
  '<p>Olá!</p><p><strong>{{nome}}</strong> está usando a Love para organizar o seu evento e convidou você para conhecer também.</p><p>Na Love você cria grátis o convite digital e o site do seu evento, acompanha as confirmações de presença e recebe os presentes em dinheiro, via Pix.</p><p><a href="{{link}}"><strong>Criar minha conta grátis</strong></a></p>'
where not exists (select 1 from email_templates where nome = 'Indicação de amigo');
