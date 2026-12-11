// Engine — conversa com o Apify (robôs de captura gerenciados).
// Arquivo com "_": a Vercel não publica como endpoint.
// Variável: APIFY_TOKEN (Settings › Integrations no console do Apify).

const BASE = "https://api.apify.com/v2";

function token() {
  const t = process.env.APIFY_TOKEN;
  if (!t) throw new Error("APIFY_TOKEN não configurado na Vercel");
  return t;
}

async function chamar(caminho, { metodo = "GET", corpo } = {}) {
  const sep = caminho.includes("?") ? "&" : "?";
  const r = await fetch(`${BASE}${caminho}${sep}token=${encodeURIComponent(token())}`, {
    method: metodo,
    headers: corpo ? { "Content-Type": "application/json" } : undefined,
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const textoResposta = await r.text();
  let j = null;
  try { j = textoResposta ? JSON.parse(textoResposta) : null; } catch (_) { /* resposta sem JSON */ }
  if (!r.ok) {
    const msg = (j && j.error && (j.error.message || j.error.type)) || `HTTP ${r.status}`;
    throw new Error(`Apify: ${msg}`);
  }
  return j;
}

/** Dispara o robô. O Apify chama webhookUrl quando a execução termina (sucesso, erro, cancelada ou tempo esgotado). */
async function iniciarExecucao(ator, entrada, webhookUrl) {
  const webhooks = Buffer.from(JSON.stringify([{
    eventTypes: ["ACTOR.RUN.SUCCEEDED", "ACTOR.RUN.FAILED", "ACTOR.RUN.ABORTED", "ACTOR.RUN.TIMED_OUT"],
    requestUrl: webhookUrl,
  }])).toString("base64");
  const j = await chamar(`/acts/${ator.replace("/", "~")}/runs?webhooks=${encodeURIComponent(webhooks)}`, { metodo: "POST", corpo: entrada });
  return j.data; // { id, status, defaultDatasetId, ... }
}

async function lerExecucao(id) {
  const j = await chamar(`/actor-runs/${encodeURIComponent(id)}`);
  return j.data;
}

async function cancelarExecucao(id) {
  const j = await chamar(`/actor-runs/${encodeURIComponent(id)}/abort`, { metodo: "POST" });
  return j.data;
}

async function lerItens(datasetId, limite = 1000) {
  const itens = [];
  for (let offset = 0; offset < limite; offset += 250) {
    const pagina = await chamar(`/datasets/${encodeURIComponent(datasetId)}/items?clean=true&format=json&offset=${offset}&limit=${Math.min(250, limite - offset)}`);
    if (!Array.isArray(pagina) || !pagina.length) break;
    itens.push(...pagina);
    if (pagina.length < 250) break;
  }
  return itens;
}

const STATUS_FINAL = { SUCCEEDED: "ok", FAILED: "erro", ABORTED: "cancelado", "TIMED-OUT": "erro", TIMED_OUT: "erro" };

module.exports = { iniciarExecucao, lerExecucao, cancelarExecucao, lerItens, STATUS_FINAL };
