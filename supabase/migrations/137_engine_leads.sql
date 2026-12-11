-- 137: Fornecedores › Engine — captura de leads de fornecedores.
--
-- scraping_jobs   = cada busca disparada no Admin (Google Maps ou um site),
--                   com o andamento no Apify e as contagens.
-- supplier_leads  = os contatos capturados, em fila de prospecção. Nunca viram
--                   fornecedor sozinhos: o comercial convida e, quando a empresa
--                   cria a conta no Hub, engine_conciliar_leads() marca Convertido.
-- Dois templates editáveis em E-mails › Templates: e-mail de prospecção e a
-- mensagem do WhatsApp. Acesso só para administradores.

create table if not exists scraping_jobs (
  id               uuid primary key default gen_random_uuid(),
  fonte            text not null check (fonte in ('google_maps', 'site')),
  categoria        text,
  cidade           text,
  estado           text,
  raio_km          int check (raio_km is null or raio_km between 1 and 200),
  site_url         text,
  limite           int not null default 100 check (limite between 1 and 1000),
  status           text not null default 'na_fila'
                   check (status in ('na_fila', 'rodando', 'processando', 'concluido', 'erro', 'cancelado')),
  externo_id       text,          -- id da execução no Apify
  dataset_id       text,
  encontrados      int not null default 0,
  novos            int not null default 0,
  duplicados       int not null default 0,
  ja_fornecedores  int not null default 0,
  custo_usd        numeric(10,4),
  erro             text,
  criado_por       uuid references auth.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  iniciado_em      timestamptz,
  concluido_em     timestamptz
);

create index if not exists scraping_jobs_created_idx on scraping_jobs (created_at desc);

create table if not exists supplier_leads (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid references scraping_jobs(id) on delete set null,
  fonte           text not null,
  origem_url      text not null,
  nome            text not null,
  categoria       text,
  telefone        text,           -- E.164: +5511999998888
  whatsapp        boolean not null default false,
  email           text,
  site            text,
  instagram       text,
  endereco        text,
  cidade          text,
  estado          text,
  nota            numeric(2,1),
  avaliacoes      int,
  cnpj            text,
  status          text not null default 'novo'
                  check (status in ('novo', 'contatado', 'respondeu', 'convertido', 'descartado')),
  fornecedor_id   uuid references fornecedores(id) on delete set null,
  contatado_em    timestamptz,
  observacao      text,
  bruto           jsonb not null default '{}',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create unique index if not exists supplier_leads_origem_uk on supplier_leads (origem_url);
create index if not exists supplier_leads_telefone_idx on supplier_leads (telefone) where telefone is not null;
create index if not exists supplier_leads_email_idx on supplier_leads (lower(email)) where email is not null;
create index if not exists supplier_leads_cnpj_idx on supplier_leads (cnpj) where cnpj is not null;
create index if not exists supplier_leads_status_idx on supplier_leads (status, created_at desc);

alter table scraping_jobs enable row level security;
alter table supplier_leads enable row level security;
drop policy if exists "scraping_jobs_admin" on scraping_jobs;
create policy "scraping_jobs_admin" on scraping_jobs
  for all to authenticated using ((select is_admin())) with check ((select is_admin()));
drop policy if exists "supplier_leads_admin" on supplier_leads;
create policy "supplier_leads_admin" on supplier_leads
  for all to authenticated using ((select is_admin())) with check ((select is_admin()));

-- Quem já virou fornecedor (mesmo e-mail, telefone ou CNPJ): marca Convertido
-- e liga ao fornecedor. O Admin chama ao abrir a Engine.
create or replace function engine_conciliar_leads()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  if not is_admin() then raise exception 'Acesso só para admins'; end if;
  with achados as (
    select distinct on (l.id) l.id as lead_id, f.id as fornecedor_id
    from supplier_leads l
    join fornecedores f on (
         (l.email is not null and lower(f.email) = lower(l.email))
      or (l.cnpj is not null and regexp_replace(coalesce(f.cnpj, ''), '\D', '', 'g') = l.cnpj)
      or (l.telefone is not null and length(regexp_replace(coalesce(f.phone, ''), '\D', '', 'g')) >= 10
          and l.telefone like '%' || right(regexp_replace(f.phone, '\D', '', 'g'), 10)))
    where l.fornecedor_id is null and l.status <> 'descartado'
  )
  update supplier_leads l
     set fornecedor_id = a.fornecedor_id, status = 'convertido', updated_at = now()
    from achados a
   where l.id = a.lead_id;
  get diagnostics n = row_count;
  return n;
end;
$$;

grant execute on function engine_conciliar_leads() to authenticated;

-- Templates editáveis (E-mails › Templates). Variáveis: {{nome}} e {{link}}.
insert into email_templates (nome, categoria, assunto, html)
select 'Prospecção: convite para fornecedor', 'Marketing', 'Convite para a {{nome}} na Love',
  '<p>Olá, equipe {{nome}}!</p><p>Somos a Love, plataforma onde casais e famílias organizam casamentos, aniversários e festas e encontram os fornecedores do evento.</p><p>Queremos convidar vocês para criar o perfil gratuito, mostrar o portfólio e receber pedidos de orçamento de quem está planejando um evento na sua região.</p><p><a href="{{link}}"><strong>Criar meu perfil na Love</strong></a></p><p>Leva poucos minutos. Qualquer dúvida, é só responder este e-mail.</p>'
where not exists (select 1 from email_templates where nome = 'Prospecção: convite para fornecedor');

insert into email_templates (nome, categoria, assunto, html)
select 'Prospecção: mensagem do WhatsApp', 'Marketing', 'Mensagem do WhatsApp',
  '<p>Olá, equipe {{nome}}! Tudo bem? Aqui é da Love, plataforma de organização de eventos. Vimos o trabalho de vocês e queremos convidar para criar o perfil gratuito e receber pedidos de orçamento de clientes da sua região: {{link}}</p>'
where not exists (select 1 from email_templates where nome = 'Prospecção: mensagem do WhatsApp');

notify pgrst, 'reload schema';
