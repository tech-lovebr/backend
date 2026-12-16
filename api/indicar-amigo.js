// Vercel Serverless Function — e-mail do "Indicar um amigo".
// Endpoint: POST /api/indicar-amigo   Header: Authorization: Bearer <access_token>
// Body (JSON): { id: string }  (id devolvido por criar_indicacao, migration 141)
//
// A indicação já foi criada pela plataforma (função criar_indicacao). Aqui só
// se confere que ela é de quem está logado e ainda não virou conta, e se envia
// o e-mail com o link love.com.br/cadastro?indicacao=<id>. O mesmo e-mail não
// é reenviado antes de 24h (evita uso como disparo de spam).
//
// O texto é editável no Admin › E-mails › Templates (linha "Indicação de
// amigo", criada pela migration 141). Variáveis: {{nome}} (quem indicou) e
// {{link}}. Sem a linha, usa o texto PADRAO abaixo.

const { enviarEmail } = require("./_ses");
const { usuarioDaRequisicao } = require("./_asaas");
const { lerLayout, layoutLove, limparHtml, escaparTexto } = require("./_email-layout");
const { estaDescadastrado, linkDescadastro, comRodapeDeDescadastro } = require("./_descadastro");

const MODELO = "Indicação de amigo";
// Mesmo texto da migration 141 (semente do template no banco).
const PADRAO = {
  assunto: "{{nome}} convidou você para a Love",
  html: "<p>Olá!</p><p><strong>{{nome}}</strong> está usando a Love para organizar o seu evento e convidou você para conhecer também.</p><p>Na Love você cria grátis o convite digital e o site do seu evento, acompanha as confirmações de presença e recebe os presentes em dinheiro, via Pix.</p><p><a href=\"{{link}}\"><strong>Criar minha conta grátis</strong></a></p>",
};
const UM_DIA = 24 * 60 * 60 * 1000;

function preencher(texto, nome, link, html) {
  return String(texto || "")
    .replace(/\{\{\s*nome\s*\}\}/gi, html ? escaparTexto(nome) : nome)
    .replace(/\{\{\s*link\s*\}\}/gi, link);
}

async function lerModelo(db) {
  try {
    const { data } = await db.from("email_templates").select("assunto, html").eq("nome", MODELO).limit(1).maybeSingle();
    if (data && data.assunto && data.html) return data;
  } catch (_) { /* segue com o padrão */ }
  return PADRAO;
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ ok: false, erro: "metodo_nao_permitido" });

  const { db, usuario } = await usuarioDaRequisicao(req);
  if (!db) return res.status(500).json({ ok: false, erro: "supabase_nao_configurado" });
  if (!usuario) return res.status(401).json({ ok: false, erro: "sem_sessao" });

  const id = String((req.body && req.body.id) || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ ok: false, erro: "id_invalido" });

  const { data: ind } = await db.from("indicacoes")
    .select("id, indicador_id, email, status, enviado_em")
    .eq("id", id).maybeSingle();
  if (!ind || ind.indicador_id !== usuario.id) return res.status(404).json({ ok: false, erro: "nao_encontrada" });
  if (ind.status !== "enviado") return res.status(200).json({ ok: true, enviado: false, motivo: "ja_cadastrado" });
  if (ind.enviado_em && Date.now() - new Date(ind.enviado_em).getTime() < UM_DIA) {
    return res.status(200).json({ ok: true, enviado: false, motivo: "enviado_recentemente" });
  }
  if (await estaDescadastrado(db, ind.email)) return res.status(200).json({ ok: true, enviado: false, motivo: "descadastrado" });

  const { data: quem } = await db.from("clientes").select("first_name, last_name, full_name").eq("id", usuario.id).maybeSingle();
  const nome = String((quem && (quem.full_name || [quem.first_name, quem.last_name].filter(Boolean).join(" "))) || "").trim() || "Um amigo";

  const host = String(req.headers["x-forwarded-host"] || req.headers.host || "love.com.br");
  const base = /localhost|127\.0\.0\.1/.test(host) ? `http://${host}` : (/planwithlove/.test(host) ? "https://planwithlove.com" : "https://love.com.br");
  const link = `${base}/cadastro?indicacao=${ind.id}`;

  if (!process.env.AWS_ACCESS_KEY_ID || !process.env.EMAIL_FROM) {
    return res.status(200).json({ ok: true, enviado: false, motivo: "email_nao_configurado", link });
  }

  try {
    const [modelo, layout] = await Promise.all([lerModelo(db), lerLayout()]);
    const html = comRodapeDeDescadastro(layoutLove(limparHtml(preencher(modelo.html, nome, link, true)), layout), linkDescadastro(ind.email));
    const r = await enviarEmail({
      para: ind.email,
      assunto: preencher(modelo.assunto, nome, link, false),
      html,
      template: MODELO,
      categoria: "Convites",
    });
    if (!r || !r.ok) throw new Error((r && r.erro) || "falha_envio");
    await db.from("indicacoes").update({ enviado_em: new Date().toISOString() }).eq("id", ind.id);
    return res.status(200).json({ ok: true, enviado: true });
  } catch (e) {
    console.error("indicar-amigo:", e.message);
    return res.status(200).json({ ok: true, enviado: false, motivo: "falha_envio" });
  }
};
