-- 140: Prospect Engine — "Conta criada" também pelo nome da empresa.
-- Além de e-mail, CNPJ e telefone (migration 137), o prospect vira
-- convertido quando existe no Hub um fornecedor com o mesmo nome
-- (nome fantasia ou razão social), sem diferença de maiúsculas, acentos
-- e espaços.

create or replace function engine_nome_comparavel(t text)
returns text
language sql
immutable
as $$
  select nullif(regexp_replace(
    translate(lower(coalesce(t, '')),
      'áàâãäéèêëíìîïóòôõöúùûüçñ',
      'aaaaaeeeeiiiiooooouuuucn'),
    '[^a-z0-9]+', '', 'g'), '')
$$;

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
          and l.telefone like '%' || right(regexp_replace(f.phone, '\D', '', 'g'), 10))
      or (engine_nome_comparavel(l.nome) is not null
          and engine_nome_comparavel(l.nome) in (engine_nome_comparavel(f.company_name), engine_nome_comparavel(f.razao_social))))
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
