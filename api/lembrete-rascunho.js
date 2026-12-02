// Vercel Cron — lembrete "Finalize o seu evento".
// Endpoint: GET /api/lembrete-rascunho   Header: Authorization: Bearer <CRON_SECRET>
// Agendado uma vez por dia em vercel.json (crons).
//
// Quem criou conta de anfitrião e ainda não publicou nenhum evento (evento sem
// slug = rascunho, ou só escolheu o tipo no cadastro e não criou o evento)
// recebe até dois e-mails: 1 dia e 3 dias depois do cadastro. Para quando o
// evento é publicado ou quando a pessoa se descadastra. Cada envio fica em
// email_envios (template "Lembrete rascunho 1d" / "3d"), então nunca repete.
//
// O texto é editável no Admin › E-mails › Templates (linha de email_templates
// com o nome MODELO, criada pela migration 136). Variáveis: {{nome}} (primeiro
// nome) e {{link}} (plataforma para quem tem rascunho, /novo-evento para quem
// ainda não criou). Sem a linha, usa o texto PADRAO abaixo.

const { enviarEmail, supabaseAdmin } = require("./_ses");
const { lerLayout, layoutLove, limparHtml, escaparTexto } = require("./_email-layout");
const { estaDescadastrado, linkDescadastro, comRodapeDeDescadastro } = require("./_descadastro");

const MODELO = "Lembrete: finalize o seu evento";
// Mesmo texto da migration 136 (semente do template no banco).
const PADRAO = {
  assunto: "{{nome}}, finalize o seu evento",
  html: "<p>Olá, {{nome}}!</p><p>O seu evento na Love ainda não foi publicado. Falta pouco: escolha o modelo do convite, coloque a data e o local e publique.</p><p>Depois é só enviar para os convidados e acompanhar as confirmações e os presentes.</p><p><a href=\"{{link}}\"><strong>Finalizar meu evento</strong></a></p><p>Se você já publicou o seu evento, pode ignorar este e-mail.</p>",
};

const DIA = 24 * 60 * 60 * 1000;
// Cada etapa pega quem fez N dias de conta nas últimas 48h (folga se o cron falhar um dia).
const ETAPAS = [
  { dias: 1, template: "Lembrete rascunho 1d" },
  { dias: 3, template: "Lembrete rascunho 3d" },
];
const LIMITE_POR_RODADA = 200;

function primeiroNome(c) {
  return String(c.first_name || c.full_name || "").trim().split(/\s+/)[0] || "";
}

/** Troca {{nome}} e {{link}}; sem nome, some junto com a vírgula/espaço ao redor ("Olá!", "Finalize o seu evento"). */
function preencher(texto, nome, link, html) {
  let s = String(texto || "");
  if (!nome) {
    s = s.replace(/,\s*\{\{\s*nome\s*\}\}/gi, "").replace(/\{\{\s*nome\s*\}\}\s*,\s*/gi, "").replace(/\{\{\s*nome\s*\}\}/gi, "");
    s = s.replace(/^\s*([a-zà-ú])/i, (_, l) => l.toUpperCase()).replace(/(<p>\s*)([a-zà-ú])/gi, (_, p, l) => p + l.toUpperCase());
  }
  return s.replace(/\{\{\s*nome\s*\}\}/gi, html ? escaparTexto(nome) : nome).replace(/\{\{\s*link\s*\}\}/gi, link);
}

async function lerModelo(db) {
  try {
    const { data } = await db.from("email_templates").select("assunto, html").eq("nome", MODELO).limit(1).maybeSingle();
    if (data && data.assunto && data.html) return data;
  } catch (_) { /* segue com o padrão */ }
  return PADRAO;
}

function montarEmail(c, temRascunho, modelo = PADRAO, layout) {
  const nome = primeiroNome(c);
  const link = temRascunho ? "https://love.com.br/" : "https://love.com.br/novo-evento";
  return {
    assunto: preencher(modelo.assunto, nome, link, false),
    html: comRodapeDeDescadastro(layoutLove(limparHtml(preencher(modelo.html, nome, link, true)), layout), linkDescadastro(c.email)),
  };
}

async function rodar(db, agora = Date.now()) {
  const resumo = { enviados: 0, pulados: 0, falhas: 0 };
  const [modelo, layout] = await Promise.all([lerModelo(db), lerLayout()]);
  for (const etapa of ETAPAS) {
    const ate = new Date(agora - etapa.dias * DIA).toISOString();
    const desde = new Date(agora - (etapa.dias + 2) * DIA).toISOString();
    const { data: clientes, error } = await db.from("clientes")
      .select("id, email, first_name, full_name, status, intended_event_type, created_at")
      .gte("created_at", desde).lt("created_at", ate)
      .order("created_at", { ascending: true }).limit(LIMITE_POR_RODADA);
    if (error) throw new Error(`clientes: ${error.message}`);

    for (const c of clientes || []) {
      if (!c.email || (c.status && c.status !== "ativo")) { resumo.pulados++; continue; }

      const { data: eventos } = await db.from("eventos").select("id, slug").eq("cliente_id", c.id).is("deleted_at", null);
      if ((eventos || []).some(e => e.slug)) { resumo.pulados++; continue; }

      const { data: jaEnviado } = await db.from("email_envios").select("id")
        .eq("template", etapa.template).ilike("destinatario", c.email.replace(/[%_\\]/g, "\\$&"))
        .neq("status", "falhou").limit(1);
      if (jaEnviado && jaEnviado.length) { resumo.pulados++; continue; }

      if (await estaDescadastrado(db, c.email)) { resumo.pulados++; continue; }

      const { assunto, html } = montarEmail(c, (eventos || []).length > 0, modelo, layout);
      const r = await enviarEmail({ para: c.email, assunto, html, template: etapa.template, categoria: "Marketing" });
      if (r && r.ok) resumo.enviados++; else resumo.falhas++;
    }
  }
  return resumo;
}

module.exports = async (req, res) => {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || req.headers.authorization !== `Bearer ${segredo}`) {
    return res.status(401).json({ error: "Não autorizado" });
  }
  const db = supabaseAdmin();
  if (!db) return res.status(500).json({ error: "Supabase não configurado" });
  try {
    return res.status(200).json(await rodar(db));
  } catch (e) {
    console.error("lembrete-rascunho:", e.message);
    return res.status(500).json({ error: "Falha ao enviar lembretes" });
  }
};

module.exports.rodar = rodar;
module.exports.montarEmail = montarEmail;
module.exports.preencher = preencher;
