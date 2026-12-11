// Vercel Serverless Function — aviso do Apify quando uma busca da Engine termina.
// Endpoint: POST /api/engine-webhook?job=<id>&t=<assinatura>
//
// O endereço é montado e assinado por api/engine.js ao disparar a busca, então
// só o Apify conhece. O corpo do aviso não é usado: o estado da execução é
// lido de novo no Apify (api/_engine-processar.js), e só então os leads são
// gravados. Chamar duas vezes não duplica nada.

const crypto = require("crypto");
const { supabaseAdmin } = require("./_ses");
const { processarJob } = require("./_engine-processar");
const { assinar } = require("./engine");

function confere(id, t) {
  const a = Buffer.from(assinar(id));
  const b = Buffer.from(String(t || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "Método não permitido" });
  const id = String((req.query && req.query.job) || "");
  if (!/^[0-9a-f-]{36}$/i.test(id) || !confere(id, req.query && req.query.t)) return res.status(401).json({ error: "Não autorizado" });

  const db = supabaseAdmin();
  if (!db) return res.status(500).json({ error: "Servidor sem configuração" });
  try {
    const { data: job } = await db.from("scraping_jobs").select("*").eq("id", id).maybeSingle();
    if (!job) return res.status(404).json({ error: "Busca não encontrada" });
    const r = await processarJob(db, job);
    return res.status(200).json({ status: r.status, novos: r.novos || 0 });
  } catch (e) {
    console.error("engine-webhook:", e.message);
    return res.status(500).json({ error: "Falha ao processar" });
  }
};
