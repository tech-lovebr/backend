-- 138: admins leem email_descadastros, para o detalhe do anfitrião no Admin
-- mostrar quem pediu para não receber os e-mails de ofertas e lembretes.

drop policy if exists "descadastro_admin_select" on email_descadastros;
create policy "descadastro_admin_select" on email_descadastros
  for select to authenticated using ((select is_admin()));
