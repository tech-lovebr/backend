# LP1 → Admin: cadastros da landing de fornecedores

O formulário do topo da LP1 (hub.love.com.br/lp1) envia nome, e-mail, celular, empresa e tipo de negócio para `B2B/api/lp-cadastro.js`. Essa função faz duas coisas:

- grava uma linha em `cadastros_landing`;
- manda o e-mail de boas-vindas do Hub, uma vez por e-mail. O envio fica registrado em `email_envios` com o template `Hub · Boas-vindas da landing`.

Quando a pessoa cria a conta, a linha é ligada ao fornecedor por dois caminhos:

- **Pelo e-mail:** um trigger no banco faz a ligação sozinho.
- **Pela própria LP1:** se a pessoa criar a conta com outro e-mail (ex.: Google), a LP1 chama a mesma função com `acao: "vincular"`.

Enquanto o passo 1 não rodar, a LP1 continua funcionando: a pessoa segue para criar o acesso, mas nada é gravado e o e-mail não sai.

## 1. SQL (rodar no SQL Editor do Supabase; pode virar `supabase/migrations/137_cadastros_landing.sql`)

```sql
-- 137: capturas das landings de cadastro do Hub (/lp1...).
-- Escrita só pela api do Hub (chave de serviço); leitura só do Admin.
create table if not exists cadastros_landing (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  origem text not null check (origem ~ '^[a-z0-9-]{1,40}$'),
  nome text not null,
  email text not null,
  celular text,
  empresa text,
  categoria text,
  consentimento boolean not null default false,
  utm jsonb,
  user_agent text,
  boas_vindas_enviado_em timestamptz,
  fornecedor_id uuid references fornecedores(id) on delete set null,
  vinculado_em timestamptz
);
create index if not exists cadastros_landing_created_at on cadastros_landing (created_at desc);
create index if not exists cadastros_landing_email on cadastros_landing (lower(email));
create index if not exists cadastros_landing_fornecedor on cadastros_landing (fornecedor_id);

alter table cadastros_landing enable row level security;
drop policy if exists "cadastros_landing_admin" on cadastros_landing;
create policy "cadastros_landing_admin" on cadastros_landing
  for all using (is_admin()) with check (is_admin());

-- Conta nova com o mesmo e-mail da captura: liga a captura à conta e
-- completa responsável e celular do fornecedor, se vierem vazios.
create or replace function ligar_cadastro_landing()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_nome text;
  v_celular text;
begin
  if new.email is null then return new; end if;
  select nome, celular into v_nome, v_celular
    from cadastros_landing
   where fornecedor_id is null and lower(email) = lower(new.email)
   order by created_at desc limit 1;
  if not found then return new; end if;

  update cadastros_landing
     set fornecedor_id = new.id, vinculado_em = now()
   where fornecedor_id is null and lower(email) = lower(new.email);

  update fornecedores
     set contact_name = coalesce(nullif(trim(contact_name), ''), v_nome),
         phone = coalesce(nullif(trim(phone), ''), v_celular)
   where id = new.id;
  return new;
end;
$$;

drop trigger if exists fornecedores_ligar_cadastro_landing on fornecedores;
create trigger fornecedores_ligar_cadastro_landing
  after insert on fornecedores
  for each row execute function ligar_cadastro_landing();

-- Lista do Admin: cada captura com a conta correspondente (pelo vínculo ou,
-- se ainda não ligada, pelo e-mail). security_invoker: vale o RLS de quem lê.
create or replace view admin_cadastros_landing
with (security_invoker = true) as
select c.*,
       f.id as conta_id,
       f.company_name as conta_empresa,
       f.created_at as conta_criada_em,
       f.plan as conta_plano
  from cadastros_landing c
  left join lateral (
    select x.id, x.company_name, x.created_at, x.plan
      from fornecedores x
     where x.id = c.fornecedor_id
        or (c.fornecedor_id is null and lower(x.email) = lower(c.email))
     order by (x.id = c.fornecedor_id) desc nulls last
     limit 1
  ) f on true;

grant select on admin_cadastros_landing to authenticated;

notify pgrst, 'reload schema';
```

## 2. Pedido para a sessão do Admin (colar como está)

> No Admin, em Fornecedores › Cadastros (`Admin/fornecedores.html` + `Admin/js/fornecedores.js`), mostre também as pessoas que se cadastraram pelo formulário da LP1 do Hub, mesmo as que ainda não criaram conta.
>
> - **Fonte dos dados:** a view `admin_cadastros_landing` (já existe no banco). Colunas: `id`, `created_at`, `origem` (ex.: `lp1`), `nome`, `email`, `celular`, `empresa`, `categoria`, `utm`, `boas_vindas_enviado_em`, `fornecedor_id`, `vinculado_em`, `conta_id`, `conta_empresa`, `conta_criada_em`, `conta_plano`. Carregue com o mesmo `safeSelect` das outras tabelas. Se a view não existir, a página segue igual.
> - **Captura sem conta (`conta_id` nulo):**
>   - Entra na lista como uma linha a mais: nome = `empresa`, e-mail = `email`, Source = `origem` (passa pelo mesmo filtro de Source) e data = `created_at` (passa pelo filtro de período).
>   - Na coluna Plano, uma etiqueta cinza "Sem conta". Contratos = 0.
>   - Essa linha não entra na seleção em massa nem na exclusão.
> - **Captura com conta (`conta_id` preenchido):**
>   - Não duplica: a linha do fornecedor continua a mesma.
>   - No painel de detalhe do fornecedor aparece um bloco "Cadastro pela LP1" com a data da captura, nome do responsável, celular, tipo de negócio, se o e-mail de boas-vindas foi enviado (`boas_vindas_enviado_em`) e as UTMs.
> - **Detalhe de uma captura sem conta:** o mesmo bloco, com a frase "Ainda não criou a conta no Hub".
> - **Busca:** encontra também por nome, e-mail, celular e empresa da captura.
> - **Exportar:** inclui as capturas sem conta, com Plano = "Sem conta".
> - Suba a `VERSAO_ADMIN` em `Admin/js/shell.js`.
