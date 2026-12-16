// Engine — confere a execução de uma busca no Apify e, quando termina,
// traduz os resultados em leads, separa os duplicados e grava em
// supplier_leads. Usado pelo webhook do Apify e pelo botão Atualizar do Admin
// (se o aviso do Apify se perder, o Admin completa a busca do mesmo jeito).
// Arquivo com "_": a Vercel não publica como endpoint.

const { FONTES } = require("./_engine-fontes");
const { lerExecucao, lerItens, STATUS_FINAL } = require("./_engine-apify");

const pedacos = (lista, tamanho = 150) => {
  const out = [];
  for (let i = 0; i < lista.length; i += tamanho) out.push(lista.slice(i, i + tamanho));
  return out;
};
const digitos = v => String(v || "").replace(/\D/g, "");

async function todasAsLinhas(db, tabela, colunas) {
  const linhas = [];
  for (let de = 0; de < 50000; de += 1000) {
    const { data, error } = await db.from(tabela).select(colunas).range(de, de + 999);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    linhas.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return linhas;
}

/** Chaves que já existem em leads (origem, telefone, e-mail, CNPJ) e em fornecedores. */
async function chavesExistentes(db, leads) {
  const leadsExistentes = new Set();
  const campos = [
    ["origem_url", leads.map(l => l.origem_url)],
    ["telefone", leads.map(l => l.telefone)],
    ["email", leads.map(l => l.email)],
    ["cnpj", leads.map(l => l.cnpj)],
  ];
  for (const [campo, valores] of campos) {
    const unicos = [...new Set(valores.filter(Boolean))];
    for (const p of pedacos(unicos)) {
      const { data, error } = await db.from("supplier_leads").select(campo).in(campo, p);
      if (error) throw new Error(`supplier_leads: ${error.message}`);
      (data || []).forEach(r => leadsExistentes.add(`${campo}:${String(r[campo]).toLowerCase()}`));
    }
  }

  const fornecedores = new Set();
  (await todasAsLinhas(db, "fornecedores", "email, phone, cnpj")).forEach(f => {
    if (f.email) fornecedores.add(`email:${String(f.email).toLowerCase()}`);
    if (digitos(f.cnpj).length === 14) fornecedores.add(`cnpj:${digitos(f.cnpj)}`);
    const tel = digitos(f.phone);
    if (tel.length >= 10) fornecedores.add(`tel:${tel.slice(-10)}`);
  });
  return { leadsExistentes, fornecedores };
}

function separar(leads, { leadsExistentes, fornecedores }) {
  const vistos = new Set(leadsExistentes);
  const novos = [];
  let duplicados = 0;
  let jaFornecedores = 0;
  for (const l of leads) {
    const chaves = [
      `origem_url:${l.origem_url.toLowerCase()}`,
      l.telefone && `telefone:${l.telefone.toLowerCase()}`,
      l.email && `email:${l.email}`,
      l.cnpj && `cnpj:${l.cnpj}`,
    ].filter(Boolean);
    const ehFornecedor = (l.email && fornecedores.has(`email:${l.email}`))
      || (l.cnpj && fornecedores.has(`cnpj:${l.cnpj}`))
      || (l.telefone && fornecedores.has(`tel:${digitos(l.telefone).slice(-10)}`));
    if (ehFornecedor) { jaFornecedores++; continue; }
    if (chaves.some(c => vistos.has(c))) { duplicados++; continue; }
    chaves.forEach(c => vistos.add(c));
    novos.push(l);
  }
  return { novos, duplicados, jaFornecedores };
}

/**
 * Confere e, se a execução terminou, grava os leads. Seguro para chamar mais
 * de uma vez: só um chamador "pega" a busca para processar.
 * Devolve o job atualizado.
 */
async function processarJob(db, job) {
  if (!job || !job.externo_id || ["concluido", "erro", "cancelado", "processando"].includes(job.status)) return job;

  const exec = await lerExecucao(job.externo_id);
  const final = STATUS_FINAL[exec.status];
  const custo = exec.usageTotalUsd != null ? Number(exec.usageTotalUsd) : null;

  if (!final) {
    if (job.status !== "rodando") {
      await db.from("scraping_jobs").update({ status: "rodando", iniciado_em: exec.startedAt || new Date().toISOString() }).eq("id", job.id);
    }
    return { ...job, status: "rodando" };
  }

  if (final !== "ok") {
    const mudou = { status: final, erro: final === "cancelado" ? null : `Execução no Apify terminou como ${exec.status}`, custo_usd: custo, concluido_em: new Date().toISOString() };
    await db.from("scraping_jobs").update(mudou).eq("id", job.id).in("status", ["na_fila", "rodando"]);
    return { ...job, ...mudou };
  }

  // Pega a busca para processar (só um chamador passa daqui).
  const { data: pego } = await db.from("scraping_jobs").update({ status: "processando" })
    .eq("id", job.id).in("status", ["na_fila", "rodando"]).select("id");
  if (!pego || !pego.length) return job;

  try {
    const fonte = FONTES[job.fonte];
    const itens = await lerItens(exec.defaultDatasetId, Math.max(job.limite * 3, 100));
    const leads = itens.map(i => fonte.lead(i, job)).filter(Boolean)
      .map(l => ({ ...l, job_id: job.id, fonte: job.fonte }));
    // Só vira prospect quem tem WhatsApp ou Instagram: sem um dos dois não há como chamar.
    const comContato = leads.filter(l => l.whatsapp || l.instagram);
    const { novos, duplicados, jaFornecedores } = separar(comContato, await chavesExistentes(db, comContato));

    for (const p of pedacos(novos, 200)) {
      const { error } = await db.from("supplier_leads").upsert(p, { onConflict: "origem_url", ignoreDuplicates: true });
      if (error) throw new Error(`supplier_leads: ${error.message}`);
    }

    const mudou = {
      status: "concluido", dataset_id: exec.defaultDatasetId, custo_usd: custo, erro: null,
      encontrados: leads.length, novos: novos.length, duplicados, ja_fornecedores: jaFornecedores,
      concluido_em: new Date().toISOString(),
    };
    await db.from("scraping_jobs").update(mudou).eq("id", job.id);
    return { ...job, ...mudou };
  } catch (e) {
    const mudou = { status: "erro", erro: String(e.message || e).slice(0, 500), custo_usd: custo, concluido_em: new Date().toISOString() };
    await db.from("scraping_jobs").update(mudou).eq("id", job.id);
    return { ...job, ...mudou };
  }
}

module.exports = { processarJob, separar };
