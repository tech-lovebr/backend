-- 136: template editável do lembrete "Finalize o seu evento".
-- O cron api/lembrete-rascunho.js lê esta linha de email_templates pelo nome
-- (Admin › E-mails › Templates). Variáveis: {{nome}} e {{link}}.
-- Só cria se ainda não existir; não sobrescreve o que já foi editado.

insert into email_templates (nome, categoria, assunto, html)
select 'Lembrete: finalize o seu evento', 'Marketing', '{{nome}}, finalize o seu evento',
  '<p>Olá, {{nome}}!</p><p>O seu evento na Love ainda não foi publicado. Falta pouco: escolha o modelo do convite, coloque a data e o local e publique.</p><p>Depois é só enviar para os convidados e acompanhar as confirmações e os presentes.</p><p><a href="{{link}}"><strong>Finalizar meu evento</strong></a></p><p>Se você já publicou o seu evento, pode ignorar este e-mail.</p>'
where not exists (select 1 from email_templates where nome = 'Lembrete: finalize o seu evento');
