-- 139: "Ainda não sei" na data do evento do cadastro (onboarding).
-- Antes só a data era gravada; quem marcava "Ainda não sei" ficava igual a
-- quem pulou. Agora o Admin mostra: a data, "Ainda não sei" ou "Não informado".
--
-- Cadastro por e-mail: o cadastro manda intended_event_date_unknown nos
-- metadados do signUp e o gatilho abaixo copia para clientes (roda depois de
-- on_auth_user_created, que cria a linha: gatilhos rodam em ordem alfabética).
-- Cadastro pelo Google: a própria página grava a coluna em clientes.

alter table clientes add column if not exists intended_event_date_unknown boolean;

create or replace function public.cliente_data_do_evento_indefinida()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.raw_user_meta_data ->> 'intended_event_date_unknown') = 'true' then
    update clientes set intended_event_date_unknown = true where id = new.id;
  end if;
  return new;
end;
$$;

drop trigger if exists zz_cliente_data_do_evento_indefinida on auth.users;
create trigger zz_cliente_data_do_evento_indefinida
  after insert on auth.users
  for each row execute function public.cliente_data_do_evento_indefinida();
