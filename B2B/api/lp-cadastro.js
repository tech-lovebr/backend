// Vercel Serverless Function — captura das landings de cadastro do Hub (/lp1...).
// Endpoint: POST /api/lp-cadastro
//
// 1) Cadastro (sem login). Body: { origem, nome, email, celular, empresa,
//    categoria, consentimento, utm?, site? }
//    Grava uma linha em cadastros_landing (lista do Admin › Fornecedores ›
//    Cadastros) e manda o e-mail de boas-vindas do Hub, uma vez por e-mail.
//    Responde { ok, id, email_enviado }.
//
// 2) Vínculo (logado). Header Authorization: Bearer <access_token>.
//    Body: { acao: "vincular", id }
//    Liga a linha da captura à conta que acabou de ser criada (fornecedor_id)
//    e preenche responsável e celular do fornecedor, se estiverem vazios.
//    O banco também liga sozinho pelo e-mail (trigger da migration), este
//    passo cobre quem cria a conta com outro e-mail (ex.: Google).
//
// A tabela só é escrita aqui, com a chave de serviço: não há policy anônima.
// Variáveis: SUPABASE_SECRET_KEY (ou SUPABASE_SERVICE_ROLE_KEY), AWS_REGION,
//   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, EMAIL_FROM

const { createClient } = require("@supabase/supabase-js");
const { SESClient, SendEmailCommand } = require("@aws-sdk/client-ses");
const { emailHub, escapar } = require("./_email-hub");

// Mesmo banco do site do Hub (js/supabase-init.js), como em api/esqueci-senha.js.
const SUPABASE_URL_HUB = "https://krpgtixwmxwhtjchcufl.supabase.co";
const CHAVE = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const db = CHAVE ? createClient(SUPABASE_URL_HUB, CHAVE, { auth: { persistSession: false } }) : null;

const ses = new SESClient({
  region: process.env.AWS_REGION || "us-east-1",
  credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
});
const REMETENTE = process.env.EMAIL_FROM || "Love <contato@love.com.br>";
const TEMPLATE = "Hub · Boas-vindas da landing";

const CATEGORIAS = new Set(["Buffet e Gastronomia", "Bar e Bebidas", "Espaços para Locação", "Staff e Mão de Obra", "Mídia e Audiovisual", "Música e Entretenimento", "Decoração", "Assessoria e Cerimonialista", "Aluguel de Trajes", "Beleza e Estilo", "Aluguel de Carros"]);
const texto = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);

function corpoDoPedido(req) {
  if (req.body && typeof req.body === "object") return req.body;
  try { return JSON.parse(req.body || "{}"); } catch (e) { return {}; }
}

async function registrarEnvio(linha) {
  try {
    const l = { remetente: REMETENTE, template: TEMPLATE, categoria: "Boas-vindas", provedor: "Amazon SES", ...linha };
    // O evento "Send" do SES (api/ses-eventos) pode chegar antes: completa a linha dele.
    if (l.message_id) await db.from("email_envios").upsert(l, { onConflict: "message_id" });
    else await db.from("email_envios").insert(l);
  } catch (e) { console.error("lp-cadastro: falha ao registrar em email_envios", e); }
}

async function enviarBoasVindas({ nome, email, empresa }) {
  // Uma vez por e-mail: quem preenche de novo não recebe outro.
  const { data: jaEnviado } = await db.from("email_envios")
    .select("id").eq("template", TEMPLATE).ilike("destinatario", email).neq("status", "falhou").limit(1);
  if (jaEnviado && jaEnviado.length) return false;

  const primeiro = nome.split(" ")[0];
  const assunto = `Bem-vindo(a) ao Love Hub, ${primeiro}`;
  const html = emailHub({
    preview: "Seu cadastro chegou. Crie seu acesso e cadastre o seu primeiro produto.",
    titulo: `Que bom ter você aqui, ${primeiro}`,
    corpo: `
      <p style="margin:0 0 14px;">Recebemos o cadastro da <strong>${escapar(empresa)}</strong> no Love Hub.</p>
      <p style="margin:0 0 14px;">No Hub você encontra clientes que estão organizando casamentos, aniversários e festas, e organiza o seu trabalho num CRM: a sua lista de clientes, as tarefas, os eventos e as entregas.</p>
      <p style="margin:0 0 6px;"><strong>Próximos passos</strong></p>
      <p style="margin:0;">1. Crie o seu acesso (com o Google ou com e-mail e senha).<br>2. Cadastre o seu primeiro produto ou serviço.<br>3. Encontre clientes e envie propostas.</p>`,
    botao: { texto: "Criar meu acesso", link: "https://hub.love.com.br/lp1#criar-conta" },
    nota: `Você recebeu este e-mail porque ${escapar(email)} foi cadastrado no Love Hub. Se não foi você, responda a esta mensagem.`,
  });

  const inicio = Date.now();
  try {
    const r = await ses.send(new SendEmailCommand({
      Source: REMETENTE,
      Destination: { ToAddresses: [email] },
      Message: { Subject: { Data: assunto, Charset: "UTF-8" }, Body: { Html: { Data: html, Charset: "UTF-8" } } },
    }));
    await registrarEnvio({ destinatario: email, assunto, status: "enviado", message_id: r.MessageId || null, latencia_ms: Date.now() - inicio });
    return true;
  } catch (e) {
    console.error("lp-cadastro: falha no SES", e);
    await registrarEnvio({ destinatario: email, assunto, status: "falhou", erro: String(e && e.message || e).slice(0, 500) });
    return false;
  }
}

async function vincular(req, res, corpo) {
  const token = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const id = texto(corpo.id, 40);
  if (!token || !/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Pedido inválido" });
  const { data: dadosUsuario, error } = await db.auth.getUser(token);
  const usuario = dadosUsuario && dadosUsuario.user;
  if (error || !usuario) return res.status(401).json({ error: "Sessão inválida" });

  const { data: linha } = await db.from("cadastros_landing").select("id, nome, celular, fornecedor_id, created_at").eq("id", id).maybeSingle();
  if (!linha) return res.status(404).json({ error: "Cadastro não encontrado" });
  if (linha.fornecedor_id && linha.fornecedor_id !== usuario.id) return res.status(409).json({ error: "Cadastro já ligado a outra conta" });
  if (Date.now() - new Date(linha.created_at).getTime() > 30 * 864e5) return res.status(410).json({ error: "Cadastro antigo" });

  if (!linha.fornecedor_id) {
    await db.from("cadastros_landing").update({ fornecedor_id: usuario.id, vinculado_em: new Date().toISOString() }).eq("id", id).is("fornecedor_id", null);
  }
  // Responsável e celular: só onde a conta ainda está vazia.
  const { data: f } = await db.from("fornecedores").select("contact_name, phone").eq("id", usuario.id).maybeSingle();
  if (f) {
    const campos = {};
    if (!String(f.contact_name || "").trim() && linha.nome) campos.contact_name = linha.nome;
    if (!String(f.phone || "").replace(/\D/g, "") && linha.celular) campos.phone = linha.celular;
    if (Object.keys(campos).length) await db.from("fornecedores").update(campos).eq("id", usuario.id);
  }
  return res.status(200).json({ ok: true });
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });
  if (!db) return res.status(500).json({ error: "Supabase não configurado" });
  const corpo = corpoDoPedido(req);
  if (corpo.acao === "vincular") return vincular(req, res, corpo);

  // Robôs preenchem o campo escondido "site": responde ok sem gravar nada.
  if (texto(corpo.site, 200)) return res.status(200).json({ ok: true });

  const origem = texto(corpo.origem, 40).toLowerCase();
  const nome = texto(corpo.nome, 120);
  const email = texto(corpo.email, 200).toLowerCase();
  const celular = texto(corpo.celular, 20);
  const empresa = texto(corpo.empresa, 160);
  const categoria = texto(corpo.categoria, 80);
  if (!/^[a-z0-9-]{1,40}$/.test(origem)) return res.status(400).json({ error: "Origem inválida" });
  if (nome.length < 2 || empresa.length < 2) return res.status(400).json({ error: "Preencha nome e empresa" });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "E-mail inválido" });
  if (celular.replace(/\D/g, "").length < 10) return res.status(400).json({ error: "Celular inválido" });
  if (!CATEGORIAS.has(categoria)) return res.status(400).json({ error: "Tipo de negócio inválido" });
  if (corpo.consentimento !== true) return res.status(400).json({ error: "Aceite os Termos" });

  const utm = {};
  if (corpo.utm && typeof corpo.utm === "object") {
    ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach(k => { if (corpo.utm[k]) utm[k] = texto(corpo.utm[k], 120); });
  }

  // Mesmo e-mail na mesma landing nos últimos 10 minutos: atualiza a linha em vez de duplicar.
  const dezMin = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const { data: recente } = await db.from("cadastros_landing").select("id")
    .eq("origem", origem).ilike("email", email).gte("created_at", dezMin).order("created_at", { ascending: false }).limit(1);
  const linha = { origem, nome, email, celular, empresa, categoria, consentimento: true, utm: Object.keys(utm).length ? utm : null, user_agent: texto(req.headers["user-agent"], 300) || null };

  let id = recente && recente[0] && recente[0].id;
  if (id) {
    const { error } = await db.from("cadastros_landing").update(linha).eq("id", id);
    if (error) return res.status(500).json({ error: "Não foi possível salvar" });
  } else {
    const { data, error } = await db.from("cadastros_landing").insert(linha).select("id").single();
    if (error) { console.error("lp-cadastro: insert", error); return res.status(500).json({ error: "Não foi possível salvar" }); }
    id = data.id;
  }

  const emailEnviado = await enviarBoasVindas({ nome, email, empresa }).catch(e => { console.error(e); return false; });
  if (emailEnviado) await db.from("cadastros_landing").update({ boas_vindas_enviado_em: new Date().toISOString() }).eq("id", id);
  return res.status(200).json({ ok: true, id, email_enviado: emailEnviado });
};
