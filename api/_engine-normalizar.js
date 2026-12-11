// Engine — normaliza os contatos capturados (telefone, e-mail, Instagram,
// site, CNPJ) para o mesmo formato, para comparar duplicados e gerar links.
// Arquivo com "_": a Vercel não publica como endpoint.

/** Telefone brasileiro em E.164 (+5511999998888). Devolve null se não parecer telefone. */
function telefoneE164(bruto) {
  let d = String(bruto || "").replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = d.replace(/^0+/, "");             // 011 99999-8888
  if (!d.startsWith("55") && (d.length === 10 || d.length === 11)) d = "55" + d;
  if (!d.startsWith("55") || (d.length !== 12 && d.length !== 13)) return null;
  const ddd = Number(d.slice(2, 4));
  if (ddd < 11 || ddd > 99) return null;
  return "+" + d;
}

/** Celular brasileiro (9 dígitos começando com 9): quase sempre tem WhatsApp. */
function pareceCelular(e164) {
  return Boolean(e164) && e164.length === 14 && e164[5] === "9";
}

const EMAIL_FALSO = /\.(png|jpe?g|gif|webp|svg)$|@(example|exemplo|sentry|wix|domain)\.|^(nome|seu|your|email)@/i;
function email(bruto) {
  const e = String(bruto || "").trim().toLowerCase().replace(/^mailto:/, "");
  if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/.test(e) || EMAIL_FALSO.test(e)) return null;
  return e;
}

/** Instagram como @usuario. */
function instagram(bruto) {
  const s = String(bruto || "").trim();
  if (!s) return null;
  const m = s.match(/instagram\.com\/([A-Za-z0-9._]{2,30})/i) || s.match(/^@?([A-Za-z0-9._]{2,30})$/);
  if (!m) return null;
  const u = m[1].toLowerCase();
  if (["p", "reel", "reels", "explore", "stories", "accounts", "tv"].includes(u)) return null;
  return "@" + u;
}

function site(bruto) {
  const s = String(bruto || "").trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (/(^|\.)(instagram|facebook|wa\.me|whatsapp|google)\./i.test(u.hostname)) return null;
    return u.origin + (u.pathname === "/" ? "" : u.pathname.replace(/\/$/, ""));
  } catch (_) { return null; }
}

function cnpj(bruto) {
  const d = String(bruto || "").replace(/\D/g, "");
  return d.length === 14 ? d : null;
}

const UFS = { "acre": "AC", "alagoas": "AL", "amapá": "AP", "amazonas": "AM", "bahia": "BA", "ceará": "CE", "distrito federal": "DF", "espírito santo": "ES", "goiás": "GO", "maranhão": "MA", "mato grosso": "MT", "mato grosso do sul": "MS", "minas gerais": "MG", "pará": "PA", "paraíba": "PB", "paraná": "PR", "pernambuco": "PE", "piauí": "PI", "rio de janeiro": "RJ", "rio grande do norte": "RN", "rio grande do sul": "RS", "rondônia": "RO", "roraima": "RR", "santa catarina": "SC", "são paulo": "SP", "sergipe": "SE", "tocantins": "TO" };
function uf(bruto) {
  const s = String(bruto || "").trim();
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  return UFS[s.toLowerCase()] || (s || null);
}

const texto = (v, max = 300) => {
  const s = String(v == null ? "" : v).replace(/\s+/g, " ").trim();
  return s ? s.slice(0, max) : null;
};

module.exports = { telefoneE164, pareceCelular, email, instagram, site, cnpj, uf, texto };
