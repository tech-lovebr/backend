// Vercel Serverless Function — Fornecedores › Engine (captura de leads).
// Endpoint: POST /api/engine   Header: Authorization: Bearer <access_token de um admin>
//
// Ações (campo "acao" no corpo):
//   criar     { fonte, categoria, cidade, estado, raio_km, site_url, limite }
//             grava a busca em scraping_jobs e dispara o robô no Apify; o Apify
//             avisa /api/engine-webhook quando termina.
//   atualizar confere as buscas em andamento (reserva se o aviso se perder).
//   cancelar  { id } interrompe a execução no Apify.
//   email     { lead_id } envia o e-mail de prospecção (template editável
//             "Prospecção: convite para fornecedor") e marca Contatado.
//
// Variáveis: APIFY_TOKEN; ENGINE_WEBHOOK_SECRET (assina o endereço do webhook).

const crypto = require("crypto");
const { supabaseAdmin, enviarEmail } = require("./_ses");
const { FONTES } = require("./_engine-fontes");
const { iniciarExecucao, cancelarExecucao } = require("./_engine-apify");
const { processarJob } = require("./_engine-processar");
const { lerLayout, layoutLove, limparHtml, escaparTexto } = require("./_email-layout");
const { estaDescadastrado, linkDescadastro, comRodapeDeDescadastro } = require("./_descadastro");

const ORIGENS_PERMITIDAS = ["https://admin.love.com.br", "http://localhost:8090", "http://127.0.0.1:8090"];
const SITE = () => process.env.SITE_URL || "https://love.com.br";
const MODELO_EMAIL = "Prospecção: convite para fornecedor";
const PADRAO_EMAIL = {
  assunto: "Convite para a {{nome}} na Love",
  html: "<p>Olá, equipe {{nome}}!</p><p>Queremos convidar vocês para criar o perfil gratuito na Love e receber pedidos de orçamento de quem está planejando um evento na sua região.</p><p><a href=\"{{link}}\"><strong>Criar meu perfil na Love</strong></a></p>",
};

function cors(req, res) {
  const origem = req.headers.origin || "";
  if (ORIGENS_PERMITIDAS.includes(origem)) {
    res.setHeader("Access-Control-Allow-Origin", origem);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
}

const segredo = () => process.env.ENGINE_WEBHOOK_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "";
const assinar = id => crypto.createHmac("sha256", segredo()).update(`engine:${id}`).digest("base64url").slice(0, 32);

/** Convite de cadastro no Hub com nome e e-mail já preenchidos. */
function linkDeCadastro(lead) {
  const q = new URLSearchParams({ origem: "engine" });
  if (lead.nome) q.set("empresa", lead.nome);
  if (lead.email) q.set("email", lead.email);
  return `https://hub.love.com.br/signup?${q}`;
}

function texto(v, max) {
  const s = String(v == null ? "" : v).trim();
  return s ? s.slice(0, max) : null;
}

async function criar(db, admin, corpo) {
  const fonte = FONTES[corpo.fonte];
  if (!fonte) return { status: 400, json: { error: "Fonte desconhecida" } };
  const job = {
    fonte: corpo.fonte,
    categoria: texto(corpo.categoria, 80),
    cidade: texto(corpo.cidade, 80),
    estado: texto(corpo.estado, 2) && texto(corpo.estado, 2).toUpperCase(),
    raio_km: corpo.raio_km ? Math.min(200, Math.max(1, Math.round(Number(corpo.raio_km)) || 0)) || null : null,
    site_url: texto(corpo.site_url, 500),
    limite: Math.min(1000, Math.max(1, Math.round(Number(corpo.limite)) || 100)),
    criado_por: admin.id,
  };
  if (job.fonte === "google_maps" && (!job.categoria || !job.cidade)) return { status: 400, json: { error: "Informe a categoria e a cidade" } };
  if (job.fonte === "site") {
    try {
      const u = new URL(/^https?:\/\//i.test(job.site_url || "") ? job.site_url : `https://${job.site_url}`);
      if (!/\./.test(u.hostname)) throw new Error();
      job.site_url = u.href;
    } catch (_) { return { status: 400, json: { error: "Endereço do site inválido" } }; }
  }

  const { data: criado, error } = await db.from("scraping_jobs").insert(job).select("*").single();
  if (error) return { status: 500, json: { error: `Não foi possível criar a busca: ${error.message}` } };

  try {
    const webhook = `${SITE()}/api/engine-webhook?job=${criado.id}&t=${assinar(criado.id)}`;
    const exec = await iniciarExecucao(fonte.ator, await fonte.entrada(criado), webhook);
    const mudou = { externo_id: exec.id, status: "rodando", iniciado_em: new Date().toISOString() };
    await db.from("scraping_jobs").update(mudou).eq("id", criado.id);
    return { status: 200, json: { job: { ...criado, ...mudou } } };
  } catch (e) {
    const mudou = { status: "erro", erro: String(e.message || e).slice(0, 500), concluido_em: new Date().toISOString() };
    await db.from("scraping_jobs").update(mudou).eq("id", criado.id);
    return { status: 200, json: { job: { ...criado, ...mudou } } };
  }
}

async function atualizar(db) {
  const { data: abertos } = await db.from("scraping_jobs").select("*").in("status", ["na_fila", "rodando"]).not("externo_id", "is", null).limit(20);
  const jobs = [];
  for (const j of abertos || []) {
    try { jobs.push(await processarJob(db, j)); } catch (e) { jobs.push({ ...j, aviso: String(e.message || e) }); }
  }
  return { status: 200, json: { jobs } };
}

async function cancelar(db, corpo) {
  const { data: job } = await db.from("scraping_jobs").select("*").eq("id", corpo.id).maybeSingle();
  if (!job) return { status: 404, json: { error: "Busca não encontrada" } };
  if (!["na_fila", "rodando"].includes(job.status)) return { status: 400, json: { error: "Essa busca já terminou" } };
  if (job.externo_id) { try { await cancelarExecucao(job.externo_id); } catch (_) { /* já terminou no Apify */ } }
  await db.from("scraping_jobs").update({ status: "cancelado", concluido_em: new Date().toISOString() }).eq("id", job.id);
  return { status: 200, json: { ok: true } };
}

function preencher(s, nome, link, html) {
  return String(s || "")
    .replace(/\{\{\s*nome\s*\}\}/gi, html ? escaparTexto(nome) : nome)
    .replace(/\{\{\s*link\s*\}\}/gi, link);
}

async function email(db, corpo) {
  const { data: lead } = await db.from("supplier_leads").select("*").eq("id", corpo.lead_id).maybeSingle();
  if (!lead) return { status: 404, json: { error: "Lead não encontrado" } };
  if (!lead.email) return { status: 400, json: { error: "Esse lead não tem e-mail" } };
  if (lead.status === "descartado") return { status: 400, json: { error: "Lead descartado" } };
  if (await estaDescadastrado(db, lead.email)) return { status: 400, json: { error: "Esse e-mail pediu para não receber mais" } };

  let modelo = PADRAO_EMAIL;
  const { data: t } = await db.from("email_templates").select("assunto, html").eq("nome", MODELO_EMAIL).limit(1).maybeSingle();
  if (t && t.assunto && t.html) modelo = t;

  const link = linkDeCadastro(lead);
  const html = comRodapeDeDescadastro(layoutLove(limparHtml(preencher(modelo.html, lead.nome, link, true)), await lerLayout()), linkDescadastro(lead.email));
  const r = await enviarEmail({ para: lead.email, assunto: preencher(modelo.assunto, lead.nome, link, false), html, template: MODELO_EMAIL, categoria: "Marketing" });
  if (!r || !r.ok) return { status: 502, json: { error: (r && r.erro) || "Falha no envio" } };

  const mudou = { updated_at: new Date().toISOString(), contatado_em: new Date().toISOString() };
  if (lead.status === "novo") mudou.status = "contatado";
  await db.from("supplier_leads").update(mudou).eq("id", lead.id);
  return { status: 200, json: { ok: true, lead: { ...lead, ...mudou } } };
}

module.exports = async (req, res) => {
  cors(req, res);
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido" });

  const db = supabaseAdmin();
  if (!db) return res.status(500).json({ error: "Servidor sem configuração" });
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!token) return res.status(401).json({ error: "Sem sessão" });

  try {
    const { data: quem, error } = await db.auth.getUser(token);
    if (error || !quem?.user) return res.status(401).json({ error: "Sessão inválida" });
    const { data: admin } = await db.from("admins").select("id, active").eq("id", quem.user.id).maybeSingle();
    if (!admin || admin.active === false) return res.status(403).json({ error: "Acesso só para admins" });

    const corpo = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const acoes = { criar: () => criar(db, admin, corpo), atualizar: () => atualizar(db), cancelar: () => cancelar(db, corpo), email: () => email(db, corpo) };
    const acao = acoes[corpo.acao];
    if (!acao) return res.status(400).json({ error: "Ação desconhecida" });
    const r = await acao();
    return res.status(r.status).json(r.json);
  } catch (e) {
    console.error("engine:", e.message);
    return res.status(500).json({ error: String(e.message || "Falha na Engine").slice(0, 300) });
  }
};

module.exports.assinar = assinar;
module.exports.linkDeCadastro = linkDeCadastro;
