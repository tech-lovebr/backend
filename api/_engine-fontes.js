// Engine — fontes de captura. Cada fonte diz qual robô do Apify usa, como
// montar a entrada a partir da busca do Admin e como traduzir cada resultado
// para um lead no formato de supplier_leads. Fonte nova = mais uma entrada
// em FONTES (e o id dela no check de scraping_jobs.fonte).
// Arquivo com "_": a Vercel não publica como endpoint.

const n = require("./_engine-normalizar");

/** Cidade/UF → latitude e longitude (OpenStreetMap), para o raio de busca. */
async function geocodificar(cidade, estado) {
  const q = new URLSearchParams({ format: "json", limit: "1", city: cidade || "", state: estado || "", country: "Brasil" });
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?${q}`, { headers: { "User-Agent": "LoveAdminEngine/1.0" } });
    const j = await r.json();
    if (Array.isArray(j) && j[0]) return { lat: Number(j[0].lat), lng: Number(j[0].lon) };
  } catch (_) { /* sem raio: busca pela cidade */ }
  return null;
}

const primeiro = lista => (Array.isArray(lista) ? lista : [lista]).filter(Boolean)[0];

const FONTES = {
  google_maps: {
    nome: "Google Maps",
    ator: "compass/crawler-google-places",
    // Estimativa por lugar capturado com os contatos do site (preço do robô no Apify).
    custoPorResultadoUsd: 0.007,
    async entrada(job) {
      const local = [job.cidade, job.estado, "Brasil"].filter(Boolean).join(", ");
      const e = {
        searchStringsArray: [job.categoria],
        maxCrawledPlacesPerSearch: job.limite,
        language: "pt-BR",
        countryCode: "br",
        skipClosedPlaces: true,
        scrapeContacts: true, // e-mail, Instagram e redes a partir do site de cada empresa
      };
      const geo = job.raio_km ? await geocodificar(job.cidade, job.estado) : null;
      if (geo) e.customGeolocation = { type: "Point", coordinates: [geo.lng, geo.lat], radiusKm: job.raio_km };
      else e.locationQuery = local;
      return e;
    },
    lead(item, job) {
      const telefone = n.telefoneE164(item.phoneUnformatted || item.phone);
      const origem = item.url || (item.placeId ? `https://www.google.com/maps/place/?q=place_id:${item.placeId}` : null);
      if (!origem || !item.title) return null;
      return {
        origem_url: origem,
        nome: n.texto(item.title, 160),
        categoria: job.categoria || n.texto(item.categoryName, 80),
        telefone,
        whatsapp: n.pareceCelular(telefone),
        email: n.email(primeiro(item.emails)),
        site: n.site(item.website),
        instagram: n.instagram(primeiro(item.instagrams)),
        endereco: n.texto(item.address),
        cidade: n.texto(item.city, 80) || job.cidade || null,
        estado: n.uf(item.state) || job.estado || null,
        nota: item.totalScore != null ? Math.round(Number(item.totalScore) * 10) / 10 : null,
        avaliacoes: item.reviewsCount != null ? Number(item.reviewsCount) || 0 : null,
        cnpj: null,
        bruto: { categoria_google: item.categoryName || null, place_id: item.placeId || null },
      };
    },
  },

  // Qualquer site (portal de fornecedores, lista de associados, página de
  // um fornecedor): percorre as páginas do mesmo domínio e captura os
  // contatos de cada uma. Cada página com e-mail ou telefone vira um lead.
  site: {
    nome: "Site",
    ator: "vdrmota/contact-info-scraper",
    // Estimativa por página visitada (o robô cobra pelo processamento).
    custoPorResultadoUsd: 0.005,
    async entrada(job) {
      return {
        startUrls: [{ url: job.site_url }],
        maxRequestsPerStartUrl: job.limite,
        maxDepth: 2,
        sameDomain: true,
        considerChildFrames: false,
      };
    },
    lead(item, job) {
      const telefone = n.telefoneE164(primeiro(item.phones) || primeiro(item.phonesUncertain));
      const email = n.email(primeiro(item.emails));
      if (!item.url || (!telefone && !email)) return null;
      let nome = item.domain || "";
      try {
        const u = new URL(item.url);
        const pedaco = u.pathname.split("/").filter(Boolean).pop();
        nome = pedaco
          ? decodeURIComponent(pedaco).replace(/\.[a-z]+$/i, "").replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase())
          : u.hostname.replace(/^www\./, "");
      } catch (_) { /* fica o domínio */ }
      return {
        origem_url: item.url,
        nome: n.texto(nome, 160) || "Sem nome",
        categoria: job.categoria || null,
        telefone,
        whatsapp: n.pareceCelular(telefone),
        email,
        site: n.site(item.url),
        instagram: n.instagram(primeiro(item.instagrams)),
        endereco: null,
        cidade: job.cidade || null,
        estado: job.estado || null,
        nota: null,
        avaliacoes: null,
        cnpj: null,
        bruto: { pagina_inicial: item.originalStartUrl || job.site_url, outros_emails: (item.emails || []).slice(1, 5), outros_telefones: (item.phones || []).slice(1, 5) },
      };
    },
  },
};

module.exports = { FONTES, geocodificar };
