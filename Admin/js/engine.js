/* ==========================================================================
   LOVE ADMIN — CRM › Prospect Engine
   Captura de prospects (fornecedores) em massa (Google Maps ou qualquer
   site) pelo Apify, a fila de prospecção do comercial e os custos.
   - Nova captura: api/engine.js (acao criar) dispara o robô; o Apify avisa
     api/engine-webhook.js no fim e os leads caem em supplier_leads.
   - Leads nunca viram fornecedor sozinhos: o comercial convida (WhatsApp ou
     e-mail) e, quando a empresa cria a conta no Hub com o mesmo e-mail,
     telefone ou CNPJ, engine_conciliar_leads() marca Convertido.
   ========================================================================== */

const API_ENGINE = 'https://love.com.br/api/engine';

const FONTES_ENGINE = { google_maps: 'Google Maps', site: 'Site' };
/* Conta criada (convertido) é automática: engine_conciliar_leads() marca
   quando há no Hub um fornecedor com o mesmo nome, e-mail, telefone ou CNPJ. */
const STATUS_LEAD = {
  novo: ['Novo', ''],
  contatado: ['Em contato', 'badge-info'],
  respondeu: ['Respondeu', 'badge-warning'],
  convertido: ['Conta criada', 'badge-success']
};
/** Só entra quem dá para chamar: WhatsApp ou Instagram (o resto nem é capturado). */
const temContato = l => l.whatsapp || l.instagram;
const STATUS_BUSCA = {
  na_fila: ['Na fila', ''],
  rodando: ['Capturando', 'badge-info'],
  processando: ['Salvando', 'badge-info'],
  concluido: ['Concluída', 'badge-success'],
  erro: ['Erro', 'badge-warning'],
  cancelado: ['Cancelada', '']
};
const CATEGORIAS_ENGINE = ['Buffet', 'Fotografia', 'Filmagem', 'Decoração', 'DJ', 'Banda', 'Espaço para eventos', 'Assessoria de eventos', 'Cerimonialista', 'Bolo e doces', 'Floricultura', 'Vestido de noiva', 'Traje masculino', 'Maquiagem e cabelo', 'Convites', 'Bartender e bebidas', 'Iluminação e som', 'Locação de móveis', 'Lembrancinhas', 'Recreação infantil'];
const UFS_ENGINE = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const MODELO_WHATSAPP = 'Prospecção: mensagem do WhatsApp';
const WHATSAPP_PADRAO = 'Olá, equipe {{nome}}! Aqui é da Love, plataforma de organização de eventos. Queremos convidar vocês para criar o perfil gratuito e receber pedidos de orçamento de clientes da sua região: {{link}}';

const ICONE = {
  whatsapp: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21l1.65 -3.8a9 9 0 1 1 3.4 2.9l-5.05 .9" /><path d="M9 10a.5 .5 0 0 0 1 0v-1a.5 .5 0 0 0 -1 0v1a5 5 0 0 0 5 5h1a.5 .5 0 0 0 0 -1h-1a.5 .5 0 0 0 0 1" /></svg>',
  email: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10z" /><path d="M3 7l9 6l9 -6" /></svg>',
  copiar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 9.667a2.667 2.667 0 0 1 2.667 -2.667h8.666a2.667 2.667 0 0 1 2.667 2.667v8.666a2.667 2.667 0 0 1 -2.667 2.667h-8.666a2.667 2.667 0 0 1 -2.667 -2.667z" /><path d="M4.012 16.737a2 2 0 0 1 -1.012 -1.737v-10c0 -1.1 .9 -2 2 -2h10c.75 0 1.158 .385 1.5 1" /></svg>',
  abrir: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6" /><path d="M11 13l9 -9" /><path d="M15 4h5v5" /></svg>',
  mais: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l0 14" /><path d="M5 12l14 0" /></svg>',
  atualizar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4" /><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4" /></svg>'
};

let LEADS = [];
let BUSCAS = [];
let ABA_ENGINE = 'leads';
let TEXTO_WHATSAPP = WHATSAPP_PADRAO;
let ESPERA_BUSCAS = null;
const POR_PAGINA = 20;
const PAGINA = { leads: 1, buscas: 1 };

/** Paginação embaixo da tabela (mesmo visual de Últimos cadastros). */
function paginar(lista, qual, desenhar) {
  const host = document.getElementById(`paginacao-${qual}`);
  const total = lista.length;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  PAGINA[qual] = Math.min(Math.max(PAGINA[qual], 1), paginas);
  const inicio = (PAGINA[qual] - 1) * POR_PAGINA;
  const pagina = lista.slice(inicio, inicio + POR_PAGINA);
  host.hidden = !total;
  const seta = (destino, desativada, rotulo, d) => `<button type="button" class="btn btn-ghost btn-sm paginacao-seta" data-pagina="${destino}" ${desativada ? 'disabled' : ''} aria-label="${rotulo}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="${d}" /></svg></button>`;
  host.innerHTML = total ? `
    <span class="paginacao-contagem">${formatNumber(inicio + 1)}–${formatNumber(inicio + pagina.length)} de ${formatNumber(total)}</span>
    <div class="paginacao-botoes">
      ${seta(PAGINA[qual] - 1, PAGINA[qual] === 1, 'Página anterior', 'M15 6l-6 6l6 6')}
      <span class="paginacao-atual">${PAGINA[qual]} de ${paginas}</span>
      ${seta(PAGINA[qual] + 1, PAGINA[qual] === paginas, 'Próxima página', 'M9 6l6 6l-6 6')}
    </div>` : '';
  host.querySelectorAll('[data-pagina]').forEach(b => b.addEventListener('click', () => { PAGINA[qual] = Number(b.dataset.pagina); desenhar(); }));
  return pagina;
}
/** Limites e custos da captação (api/engine.js, acao config). */
let CONFIG_ENGINE = { limite_mensal_usd: 10, max_por_captura: 200, custo_por_resultado_usd: { google_maps: 0.007, site: 0.005 }, gasto_mes_usd: null };
const dolar = (v, casas = 2) => `US$ ${Number(v || 0).toFixed(casas).replace('.', ',')}`;
/** Gasto do mês: o do servidor (conta as capturas rodando) ou a soma das capturas já carregadas. */
function gastoDoMes() {
  if (CONFIG_ENGINE.gasto_mes_usd != null) return CONFIG_ENGINE.gasto_mes_usd;
  const inicio = new Date(); inicio.setDate(1); inicio.setHours(0, 0, 0, 0);
  return BUSCAS.filter(b => new Date(b.created_at) >= inicio).reduce((t, b) => t + (Number(b.custo_usd) || 0), 0);
}

document.addEventListener('DOMContentLoaded', async () => {
  if (!(await window.adminReady)) return;

  addHeaderAction('Atualizar', () => atualizarBuscas(true), { icone: ICONE.atualizar });
  addHeaderAction('Nova captura', () => abrirNovaCaptura(), { principal: true, icone: ICONE.mais });
  addHeaderAction('Exportar', exportarLeads);
  moverControlesParaHeader();
  ligarFiltros();

  document.querySelectorAll('#abas-engine [data-aba]').forEach(aba => aba.addEventListener('click', () => {
    ABA_ENGINE = aba.dataset.aba;
    document.querySelectorAll('#abas-engine [data-aba]').forEach(a => a.classList.toggle('is-active', a === aba));
    document.getElementById('aba-leads').hidden = ABA_ENGINE !== 'leads';
    document.getElementById('aba-custos').hidden = ABA_ENGINE !== 'custos';
  }));

  // Quem já criou a conta no Hub vira Convertido antes de montar a lista.
  try { await supabaseClient.rpc('engine_conciliar_leads'); } catch (e) { /* sem a migration 137 ainda */ }
  await Promise.all([carregarLeads(), carregarBuscas(), carregarTextoWhatsApp(), carregarConfig()]);
  corrigirCidades(); // em segundo plano: não segura a lista
  if (BUSCAS.some(emAndamento)) agendarAtualizacao();
});

/* ------------------------------------------------------------ Dados */

async function chamarEngine(corpo) {
  const { data: { session } } = await supabaseClient.auth.getSession();
  const r = await fetch(API_ENGINE, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
    body: JSON.stringify(corpo)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

async function carregarLeads() {
  renderLoading(document.getElementById('tbody-leads'), 6);
  const todos = [];
  for (let de = 0; de < 20000; de += 1000) {
    const r = await safeSelect('supplier_leads', '*', q => {
      const ordenado = q.order('created_at', { ascending: false });
      return ordenado.range ? ordenado.range(de, de + 999) : ordenado; // modo demo não pagina
    });
    if (r.error) {
      LEADS = [];
      renderKpis();
      renderEmpty(document.getElementById('tbody-leads'), 6, 'Banco ainda não está preparado',
        'Rode supabase/migrations/137_engine_leads.sql no SQL Editor do Supabase.');
      return;
    }
    todos.push(...r.data);
    if (r.data.length < 1000) break;
  }
  LEADS = todos.filter(l => temContato(l) && l.status !== 'descartado');

  preencherFiltros();
  renderKpis();
  renderLeads();
}

/* Capturas antigas gravaram a cidade como digitada ("sao paulo"). Confere
   com a lista do IBGE de cada estado e grava a grafia oficial ("São Paulo")
   nos prospects e nas capturas. Só mexe no que tem cidade igual sem acento. */
async function corrigirCidades() {
  const semAcento = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const pares = new Map();
  [...LEADS, ...BUSCAS].forEach(x => { if (x.cidade && x.estado) pares.set(`${x.estado}|${x.cidade}`, x); });
  const ufs = [...new Set([...pares.values()].map(x => x.estado))];
  let mudou = false;
  for (const uf of ufs) {
    let nomes;
    try {
      nomes = (await (await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${uf}/municipios`)).json()).map(m => m.nome);
    } catch (e) { continue; }
    const oficial = new Map(nomes.map(n => [semAcento(n), n]));
    for (const [chave, x] of pares) {
      if (x.estado !== uf) continue;
      const certo = oficial.get(semAcento(x.cidade));
      if (!certo || certo === x.cidade) continue;
      const errado = x.cidade;
      const [a, b] = await Promise.all([
        supabaseClient.from('supplier_leads').update({ cidade: certo }).eq('estado', uf).eq('cidade', errado),
        supabaseClient.from('scraping_jobs').update({ cidade: certo }).eq('estado', uf).eq('cidade', errado)
      ]);
      if (a.error || b.error) continue;
      [...LEADS, ...BUSCAS].forEach(y => { if (y.estado === uf && y.cidade === errado) y.cidade = certo; });
      mudou = true;
    }
  }
  if (mudou) { preencherFiltros(); renderLeads(); renderBuscas(); }
}

async function carregarBuscas() {
  const r = await safeSelect('scraping_jobs', '*', q => q.order('created_at', { ascending: false }).limit(200));
  BUSCAS = r.error ? [] : r.data;
  renderBuscas();
}

async function carregarConfig() {
  try { CONFIG_ENGINE = { ...CONFIG_ENGINE, ...(await chamarEngine({ acao: 'config' })) }; } catch (e) { /* fica a estimativa padrão */ }
  renderBuscas();
}

async function carregarTextoWhatsApp() {
  const r = await safeSelect('email_templates', 'html', q => q.eq('nome', MODELO_WHATSAPP).limit(1));
  const html = r.data && r.data[0] && r.data[0].html;
  if (!html) return;
  const div = document.createElement('div');
  div.innerHTML = html.replace(/<\/p>\s*<p>/gi, '\n\n').replace(/<br\s*\/?>/gi, '\n');
  // Link escrito no editor como <a href="{{link}}">: vale o endereço.
  div.querySelectorAll('a').forEach(a => { if (/\{\{\s*link\s*\}\}/.test(a.getAttribute('href') || '')) a.textContent = '{{link}}'; });
  TEXTO_WHATSAPP = div.textContent.trim() || WHATSAPP_PADRAO;
}

const emAndamento = b => ['na_fila', 'rodando', 'processando'].includes(b.status);

function agendarAtualizacao() {
  clearTimeout(ESPERA_BUSCAS);
  ESPERA_BUSCAS = setTimeout(() => atualizarBuscas(false), 20000);
}

/** Confere no Apify as buscas em andamento (o aviso do Apify às vezes se perde). */
async function atualizarBuscas(manual) {
  clearTimeout(ESPERA_BUSCAS);
  const antes = BUSCAS.filter(emAndamento).length;
  try {
    if (antes) await chamarEngine({ acao: 'atualizar' });
  } catch (e) {
    if (manual) toast(e.message);
  }
  await carregarBuscas();
  const depois = BUSCAS.filter(emAndamento).length;
  // Captura que terminou já tem custo: Operacional › Custos busca de novo.
  if (depois < antes) { try { localStorage.removeItem(CHAVE_CUSTOS_API); } catch (e) { /* ignora */ } }
  if (manual || depois < antes) {
    try { await supabaseClient.rpc('engine_conciliar_leads'); } catch (e) { /* ignora */ }
    await carregarLeads();
  }
  if (manual) toast('Engine atualizada');
  if (depois) agendarAtualizacao();
}

/* ------------------------------------------------------------ Filtros */

function ligarFiltros() {
  const botao = document.getElementById('btn-filtros');
  const menu = document.getElementById('filtro-menu');
  const fechar = () => { menu.hidden = true; botao.setAttribute('aria-expanded', 'false'); };
  botao.addEventListener('click', e => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    botao.setAttribute('aria-expanded', String(!menu.hidden));
  });
  menu.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', fechar);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fechar(); });

  const ids = ['filtro-status', 'filtro-categoria', 'filtro-cidade', 'filtro-fonte', 'filtro-contato'];
  const doInicio = () => { PAGINA.leads = 1; renderLeads(); };
  ids.forEach(id => document.getElementById(id).addEventListener('change', doInicio));
  document.getElementById('busca').addEventListener('input', doInicio);
  document.getElementById('limpar-filtros').addEventListener('click', () => {
    ids.forEach(id => { document.getElementById(id).value = ''; });
    renderLeads();
    fechar();
  });

  document.getElementById('filtro-status').insertAdjacentHTML('beforeend',
    Object.entries(STATUS_LEAD).map(([v, [r]]) => `<option value="${v}">${r}</option>`).join(''));
  document.getElementById('filtro-fonte').insertAdjacentHTML('beforeend',
    Object.entries(FONTES_ENGINE).map(([v, r]) => `<option value="${v}">${r}</option>`).join(''));
}

function preencherFiltros() {
  const opcoes = (id, valores, rotuloTodos) => {
    const el = document.getElementById(id);
    const atual = el.value;
    const unicos = [...new Set(valores.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    el.innerHTML = `<option value="">${rotuloTodos}</option>` + unicos.map(v => `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`).join('');
    el.value = unicos.includes(atual) ? atual : '';
  };
  opcoes('filtro-categoria', LEADS.map(l => l.categoria), 'Todas as categorias');
  opcoes('filtro-cidade', LEADS.map(l => cidadeUf(l)), 'Todas as cidades');
}

/* Cidade com iniciais maiúsculas (capturas antigas gravaram "sao paulo"). */
const comIniciais = v => String(v || '').toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/\b(De|Da|Do|Das|Dos|E)\b/g, p => p.toLowerCase());
const cidadeUf = l => [comIniciais(l.cidade), l.estado].filter(Boolean).join(' / ');

function filtrarLeads() {
  const v = id => document.getElementById(id).value;
  const termo = document.getElementById('busca').value.trim().toLowerCase();
  const status = v('filtro-status'), categoria = v('filtro-categoria'), cidade = v('filtro-cidade'), fonte = v('filtro-fonte'), contato = v('filtro-contato');
  return LEADS.filter(l =>
    (!status || l.status === status)
    && (!categoria || l.categoria === categoria)
    && (!cidade || cidadeUf(l) === cidade)
    && (!fonte || l.fonte === fonte)
    && (!contato || (contato === 'whatsapp' && l.whatsapp) || (contato === 'email' && l.email) || (contato === 'ambos' && l.whatsapp && l.email))
    && (!termo || [l.nome, l.email, l.telefone, l.instagram, l.site, l.cidade, l.categoria].some(x => String(x || '').toLowerCase().includes(termo))));
}

/* ------------------------------------------------------------ Leads */

function renderKpis() {
  const conta = f => formatNumber(LEADS.filter(f).length);
  const tile = (rotulo, valor, sub) => `<div class="kpi"><p class="kpi-label">${rotulo}</p><p class="kpi-value">${valor}</p><p class="kpi-sub">${sub}</p></div>`;
  document.getElementById('kpi-grid').innerHTML = [
    tile('Prospects', formatNumber(LEADS.length), 'Capturados no total'),
    tile('Para contatar', conta(l => l.status === 'novo'), 'Ainda sem contato'),
    tile('Com WhatsApp', conta(l => l.whatsapp), 'Dá para chamar direto'),
    tile('Com e-mail', conta(l => l.email), 'Recebem o convite por e-mail')
  ].join('');
}

const telefoneBonito = t => {
  const d = String(t || '').replace(/\D/g, '');
  if (d.length === 13) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`;
  if (d.length === 12) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`;
  return t || '';
};

function renderLeads() {
  const tbody = document.getElementById('tbody-leads');
  const lista = filtrarLeads();
  atualizarBadgeDeFiltros();
  if (!lista.length) {
    document.getElementById('paginacao-leads').hidden = true;
    return renderEmpty(tbody, 6, 'Nenhum prospect', LEADS.length ? 'Nada encontrado com esses filtros.' : 'Use Nova captura para buscar fornecedores no Google Maps ou em um site.');
  }
  tbody.innerHTML = paginar(lista, 'leads', renderLeads).map(l => {
    const contato = [
      l.telefone && l.whatsapp
        ? `<a href="https://wa.me/${escapeHtml(String(l.telefone).replace(/\D/g, ''))}" target="_blank" rel="noopener" class="engine-whatsapp" data-whatsapp-link title="Abrir conversa no WhatsApp">${ICONE.whatsapp}${escapeHtml(telefoneBonito(l.telefone))}</a>`
        : l.telefone ? `<span>${escapeHtml(telefoneBonito(l.telefone))}</span>` : '',
      l.instagram ? `<a class="cell-sub engine-instagram" href="https://instagram.com/${escapeHtml(String(l.instagram).replace(/^@/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//, ''))}" target="_blank" rel="noopener">${escapeHtml(l.instagram)}</a>` : ''
    ].filter(Boolean).join('') || '<span class="cell-muted">—</span>';
    return `
      <tr class="no-hover ${l.status === 'convertido' ? 'engine-conta-criada' : ''}" data-lead="${l.id}">
        <td class="cell-strong engine-col-nome" title="${escapeHtml([l.nome, l.categoria && `(${l.categoria})`, l.email].filter(Boolean).join(' '))}"><span class="engine-nome">${escapeHtml(l.nome)}${l.categoria ? ` <span class="engine-categoria">(${escapeHtml(l.categoria)})</span>` : ''}</span>${l.email ? `<a class="cell-sub engine-email" href="mailto:${escapeHtml(l.email)}">${escapeHtml(l.email)}</a>` : ''}</td>
        <td>${contato}</td>
        <td class="engine-col-linha">${cidadeUf(l) ? escapeHtml(cidadeUf(l)) : '<span class="cell-muted">—</span>'}</td>
        <td class="engine-col-linha">${escapeHtml(FONTES_ENGINE[l.fonte] || l.fonte)}</td>
        <td>
          ${l.status === 'convertido'
            ? badge(STATUS_LEAD.convertido[0], STATUS_LEAD.convertido[1])
            : `<select class="field-select engine-status is-${l.status}" data-status aria-label="Status do prospect">
            ${Object.entries(STATUS_LEAD).filter(([v]) => v !== 'convertido').map(([v, [r]]) => `<option value="${v}" ${l.status === v ? 'selected' : ''}>${r}</option>`).join('')}
          </select>`}
        </td>
        <td class="col-acoes"><div class="engine-acoes">
          ${l.telefone ? `<button type="button" class="btn-icone-linha" data-whatsapp title="Abrir WhatsApp com a mensagem de convite" aria-label="WhatsApp">${ICONE.whatsapp}</button>` : ''}
          <a class="btn-icone-linha" href="${escapeHtml(l.site || l.origem_url)}" target="_blank" rel="noopener" title="${l.site ? 'Abrir site' : 'Abrir origem'}" aria-label="Abrir">${ICONE.abrir}</a>
        </div></td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-lead]').forEach(tr => {
    const lead = LEADS.find(x => x.id === tr.dataset.lead);
    tr.querySelector('[data-status]')?.addEventListener('change', e => mudarStatus(lead, e.target.value));
    // O número abre a conversa direto; o primeiro contato marca Em contato.
    tr.querySelector('[data-whatsapp-link]')?.addEventListener('click', async () => {
      if (lead.status === 'novo') { await salvarLead(lead, { status: 'contatado', contatado_em: new Date().toISOString() }); renderLeads(); }
    });
    tr.querySelector('[data-whatsapp]')?.addEventListener('click', () => abrirWhatsApp(lead));
    tr.querySelector('[data-email]')?.addEventListener('click', e => enviarConvite(lead, e.currentTarget));
    tr.querySelector('[data-copiar]')?.addEventListener('click', () => {
      navigator.clipboard.writeText(lead.email).then(() => toast('E-mail copiado'), () => toast(lead.email));
    });
  });
}

function atualizarBadgeDeFiltros() {
  const ativos = ['filtro-status', 'filtro-categoria', 'filtro-cidade', 'filtro-fonte', 'filtro-contato']
    .filter(id => document.getElementById(id).value).length;
  const b = document.getElementById('filtro-badge');
  b.textContent = ativos;
  b.hidden = !ativos;
}

async function salvarLead(lead, mudou) {
  const { error } = await supabaseClient.from('supplier_leads').update({ ...mudou, updated_at: new Date().toISOString() }).eq('id', lead.id);
  if (error) { toast(`Não foi possível salvar: ${error.message}`); return false; }
  Object.assign(lead, mudou);
  renderKpis();
  return true;
}

async function mudarStatus(lead, status) {
  const mudou = { status };
  if (status === 'contatado' && !lead.contatado_em) mudou.contatado_em = new Date().toISOString();
  if (await salvarLead(lead, mudou)) toast(`Prospect marcado como ${STATUS_LEAD[status][0]}`);
  else renderLeads();
}

/** Convite de cadastro no Hub com nome e e-mail já preenchidos (igual ao api/engine.js). */
function linkDeCadastro(lead) {
  const q = new URLSearchParams({ origem: 'engine' });
  if (lead.nome) q.set('empresa', lead.nome);
  if (lead.email) q.set('email', lead.email);
  return `https://hub.love.com.br/signup?${q}`;
}

async function abrirWhatsApp(lead) {
  const texto = TEXTO_WHATSAPP.replace(/\{\{\s*nome\s*\}\}/gi, lead.nome).replace(/\{\{\s*link\s*\}\}/gi, linkDeCadastro(lead));
  window.open(`https://wa.me/${String(lead.telefone).replace(/\D/g, '')}?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
  if (lead.status === 'novo') {
    await salvarLead(lead, { status: 'contatado', contatado_em: new Date().toISOString() });
    renderLeads();
  }
}

async function enviarConvite(lead, botao) {
  if (!(await confirmar(`Enviar o e-mail de convite para ${lead.email}?`, { titulo: 'Enviar convite', rotulo: 'Enviar' }))) return;
  botao.disabled = true;
  try {
    const r = await chamarEngine({ acao: 'email', lead_id: lead.id });
    Object.assign(lead, r.lead || {});
    toast('Convite enviado');
    renderKpis();
    renderLeads();
  } catch (e) {
    toast(e.message);
    botao.disabled = false;
  }
}

function exportarLeads() {
  const lista = filtrarLeads();
  if (!lista.length) return toast('Nenhum prospect para exportar com os filtros atuais.');
  exportarCSV('prospects-fornecedores', [
    { titulo: 'Nome', valor: l => l.nome },
    { titulo: 'Categoria', valor: l => l.categoria || '' },
    { titulo: 'Telefone', valor: l => l.telefone || '' },
    { titulo: 'WhatsApp', valor: l => (l.whatsapp ? 'Sim' : 'Não') },
    { titulo: 'E-mail', valor: l => l.email || '' },
    { titulo: 'Instagram', valor: l => l.instagram || '' },
    { titulo: 'Site', valor: l => l.site || '' },
    { titulo: 'Endereço', valor: l => l.endereco || '' },
    { titulo: 'Cidade', valor: l => l.cidade || '' },
    { titulo: 'UF', valor: l => l.estado || '' },
    { titulo: 'Fonte', valor: l => FONTES_ENGINE[l.fonte] || l.fonte },
    { titulo: 'Status', valor: l => STATUS_LEAD[l.status]?.[0] || l.status },
    { titulo: 'Origem', valor: l => l.origem_url },
    { titulo: 'Capturado em', valor: l => formatDateTime(l.created_at) }
  ], lista);
}

/* ------------------------------------------------------------ Buscas */

function descricaoDaBusca(b) {
  if (b.fonte === 'site') return { titulo: b.site_url ? b.site_url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : 'Site', sub: [b.categoria, [b.cidade, b.estado].filter(Boolean).join(' / ')].filter(Boolean).join(' · ') };
  return { titulo: b.categoria || 'Busca', sub: [[b.cidade, b.estado].filter(Boolean).join(' / '), b.raio_km ? `raio de ${b.raio_km} km` : ''].filter(Boolean).join(' · ') };
}

/** Custos: o gasto do mês contra o limite e quanto custou cada captura. */
function renderBuscas() {
  renderAndamento();
  const kpis = document.getElementById('kpi-custos');
  const inicioDoMes = new Date(); inicioDoMes.setDate(1); inicioDoMes.setHours(0, 0, 0, 0);
  const doMes = BUSCAS.filter(b => new Date(b.created_at) >= inicioDoMes);
  const soma = lista => lista.reduce((t, b) => t + (Number(b.custo_usd) || 0), 0);
  const gastoMes = gastoDoMes();
  const limite = CONFIG_ENGINE.limite_mensal_usd;
  const tile = (rotulo, valor, sub) => `<div class="kpi"><p class="kpi-label">${rotulo}</p><p class="kpi-value">${valor}</p><p class="kpi-sub">${sub}</p></div>`;
  kpis.innerHTML = [
    tile('Gasto no mês', dolar(gastoMes), `${formatNumber(doMes.length)} captura${doMes.length === 1 ? '' : 's'} este mês`),
    tile('Limite do mês', dolar(limite), `Restam ${dolar(Math.max(0, limite - gastoMes))}`),
    tile('Gasto total', dolar(soma(BUSCAS)), 'Desde a primeira captura'),
    tile('Custo por prospect', (() => { const novos = BUSCAS.reduce((t, b) => t + (b.novos || 0), 0); return novos ? dolar(soma(BUSCAS) / novos, 3) : '—'; })(), 'Média das capturas')
  ].join('');

  const tbody = document.getElementById('tbody-buscas');
  if (!BUSCAS.length) {
    document.getElementById('paginacao-buscas').hidden = true;
    return renderEmpty(tbody, 5, 'Nenhuma captura ainda', 'Use Nova captura para começar.');
  }
  tbody.innerHTML = paginar(BUSCAS, 'buscas', renderBuscas).map(b => {
    const [rotulo, classe] = STATUS_BUSCA[b.status] || [b.status, ''];
    const { titulo, sub } = descricaoDaBusca(b);
    return `
      <tr class="no-hover">
        <td class="cell-strong">${escapeHtml(titulo)}${sub ? `<span class="cell-sub">${escapeHtml(sub)}</span>` : ''}</td>
        <td class="cell-muted">${escapeHtml(formatDate(b.created_at))}</td>
        <td><span title="${escapeHtml(b.erro || '')}">${badge(rotulo, classe)}</span></td>
        <td class="col-numero">${b.status === 'concluido' ? formatNumber(b.novos || 0) : '<span class="cell-muted">—</span>'}</td>
        <td class="col-numero">${b.custo_usd != null ? dolar(b.custo_usd) : '<span class="cell-muted">—</span>'}</td>
      </tr>`;
  }).join('');
}

/** Acima dos prospects: captura rodando (com Cancelar) ou a última que deu erro. */
function renderAndamento() {
  const host = document.getElementById('capturas-andamento');
  const rodando = BUSCAS.filter(emAndamento);
  const ultima = BUSCAS[0];
  const linhas = rodando.map(b => `
    <div class="engine-aviso">
      <span class="engine-progresso" aria-hidden="true"></span>
      <span>Capturando <strong>${escapeHtml(descricaoDaBusca(b).titulo)}</strong>${descricaoDaBusca(b).sub ? ` em ${escapeHtml(descricaoDaBusca(b).sub)}` : ''}. Os prospects aparecem aqui quando terminar.</span>
      ${['na_fila', 'rodando'].includes(b.status) ? `<button type="button" class="btn-texto" data-cancelar="${b.id}">Cancelar</button>` : ''}
    </div>`);
  if (!rodando.length && ultima && ultima.status === 'erro') {
    linhas.push(`<div class="engine-aviso is-erro"><span>A última captura (${escapeHtml(descricaoDaBusca(ultima).titulo)}) não rodou: ${escapeHtml((ultima.erro || '').slice(0, 140))}</span></div>`);
  }
  host.innerHTML = linhas.join('');
  host.querySelectorAll('[data-cancelar]').forEach(bt => bt.addEventListener('click', async () => {
    if (!(await confirmar('Interromper esta captura? O que já foi capturado no Apify não é salvo.', { titulo: 'Cancelar captura', rotulo: 'Interromper' }))) return;
    try {
      await chamarEngine({ acao: 'cancelar', id: bt.dataset.cancelar });
      toast('Captura cancelada');
      await carregarBuscas();
    } catch (e) { toast(e.message); }
  }));
}

/* ------------------------------------------------------------ Nova captura
   Abre dentro da própria página (sem pop-up): abas e listas somem, o título
   ganha a seta de voltar. */

function abrirNovaCaptura() {
  document.getElementById('abas-engine').hidden = true;
  document.getElementById('aba-leads').hidden = true;
  document.getElementById('aba-custos').hidden = true;
  document.getElementById('header-actions').hidden = true;

  const cabecalho = document.querySelector('.header-bar-titulo');
  const tituloOriginal = cabecalho.innerHTML;
  cabecalho.innerHTML = `
    <a class="header-bar-voltar" href="#" title="Voltar" aria-label="Voltar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6l6 6" /></svg>
    </a>
    <h1>Nova captura</h1>`;

  const visao = document.getElementById('visao-engine');
  visao.hidden = false;
  visao.innerHTML = `
    <section class="card engine-form">
      <form class="card-body" id="form-captura" novalidate>
        <div class="field">
          <span class="field-label">Fonte</span>
          <div class="periodo-segmentado engine-fonte" role="tablist">
            <button type="button" class="is-active" data-fonte="google_maps">Google Maps</button>
            <button type="button" data-fonte="site">Site</button>
          </div>
        </div>

        <label class="field" data-so="site" hidden>
          <span class="field-label">Endereço do site</span>
          <input class="field-input" name="site_url" type="url" inputmode="url" placeholder="Ex.: https://www.portal.com.br/fornecedores/buffet">
          <span class="field-hint">A Engine percorre as páginas desse site e captura e-mails, telefones e Instagram de cada uma.</span>
        </label>

        <label class="field">
          <span class="field-label">Categoria</span>
          <input class="field-input" name="categoria" list="engine-categorias" maxlength="80">
          <datalist id="engine-categorias">${CATEGORIAS_ENGINE.map(c => `<option value="${c}">`).join('')}</datalist>
          <span class="field-hint" data-so="site" hidden>Opcional: fica gravada nos prospects deste site.</span>
        </label>

        <div class="field-row">
          <label class="field">
            <span class="field-label">Estado</span>
            <select class="field-select" name="estado"><option value="">UF</option>${UFS_ENGINE.map(u => `<option>${u}</option>`).join('')}</select>
          </label>
          <label class="field">
            <span class="field-label">Cidade</span>
            <input class="field-input" name="cidade" list="engine-cidades" maxlength="80" autocomplete="off">
            <datalist id="engine-cidades"></datalist>
            <span class="field-hint" data-dica-cidade>Escolha o estado para buscar a cidade.</span>
          </label>
        </div>

        <div class="field-row">
          <label class="field" data-so="google_maps">
            <span class="field-label">Raio (km)</span>
            <input class="field-input" name="raio_km" type="number" min="1" max="200">
            <span class="field-hint">Vazio busca só na cidade.</span>
          </label>
          <label class="field">
            <span class="field-label" data-rotulo-limite>Limite de resultados</span>
            <input class="field-input" name="limite" type="number" min="1" max="${CONFIG_ENGINE.max_por_captura}" value="50">
            <span class="field-hint">Máximo de ${formatNumber(CONFIG_ENGINE.max_por_captura)} por captura.</span>
          </label>
        </div>

        <div class="engine-custo" data-aviso-custo></div>

        <div class="layout-email-acoes">
          <button type="button" class="btn-texto" id="btn-cancelar-captura">Cancelar</button>
          <button type="submit" class="btn btn-primary" id="btn-iniciar">Iniciar captura</button>
        </div>
      </form>
    </section>`;

  const form = document.getElementById('form-captura');
  let fonte = 'google_maps';
  const mostrarCampos = () => {
    form.querySelectorAll('[data-fonte]').forEach(b => b.classList.toggle('is-active', b.dataset.fonte === fonte));
    form.querySelectorAll('[data-so]').forEach(el => { el.hidden = el.dataset.so !== fonte; });
    form.querySelector('[data-rotulo-limite]').textContent = fonte === 'site' ? 'Limite de páginas' : 'Limite de resultados';
  };
  // Quanto esta captura pode custar, e quanto do limite do mês já foi usado.
  const mostrarCusto = () => {
    const limite = Math.min(CONFIG_ENGINE.max_por_captura, Math.max(0, Number(form.limite.value) || 0));
    const estimado = limite * (CONFIG_ENGINE.custo_por_resultado_usd[fonte] || 0);
    const gasto = gastoDoMes();
    const teto = CONFIG_ENGINE.limite_mensal_usd;
    const passa = gasto + estimado > teto;
    form.querySelector('[data-aviso-custo]').innerHTML = `
      <span>Custo estimado desta captura: <strong>até ${dolar(estimado)}</strong></span>
      <span class="${passa ? 'is-erro' : 'cell-muted'}">Gasto no mês: ${dolar(gasto)} de ${dolar(teto)}${passa ? ' · passa do limite, diminua os resultados' : ''}</span>`;
    document.getElementById('btn-iniciar').disabled = passa || !limite;
  };
  form.limite.addEventListener('input', mostrarCusto);

  /* Cidade pela lista do IBGE do estado escolhido: digitar "sao paulo"
     vira "São Paulo", e cidade que não existe no estado não passa. */
  let CIDADES = [];
  const semAcento = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const dica = form.querySelector('[data-dica-cidade]');
  const acharCidade = v => CIDADES.find(c => semAcento(c) === semAcento(v));
  form.estado.addEventListener('change', async () => {
    CIDADES = [];
    document.getElementById('engine-cidades').innerHTML = '';
    if (!form.estado.value) { dica.textContent = 'Escolha o estado para buscar a cidade.'; return; }
    dica.textContent = 'Carregando cidades...';
    try {
      const r = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${form.estado.value}/municipios?orderBy=nome`);
      CIDADES = (await r.json()).map(m => m.nome);
      document.getElementById('engine-cidades').innerHTML = CIDADES.map(c => `<option value="${escapeHtml(c)}">`).join('');
      dica.textContent = `${formatNumber(CIDADES.length)} cidades em ${form.estado.value}.`;
      const achada = acharCidade(form.cidade.value);
      if (achada) form.cidade.value = achada;
    } catch (e) {
      dica.textContent = 'Não foi possível carregar as cidades; confira a grafia.';
    }
  });
  form.cidade.addEventListener('change', () => {
    const achada = acharCidade(form.cidade.value);
    if (achada) form.cidade.value = achada;
  });
  form.querySelectorAll('[data-fonte]').forEach(b => b.addEventListener('click', () => { fonte = b.dataset.fonte; mostrarCampos(); mostrarCusto(); }));
  mostrarCampos();
  mostrarCusto();

  const fechar = () => {
    visao.hidden = true;
    visao.innerHTML = '';
    cabecalho.innerHTML = tituloOriginal;
    document.getElementById('header-actions').hidden = false;
    document.getElementById('abas-engine').hidden = false;
    document.getElementById(`aba-${ABA_ENGINE}`).hidden = false;
  };
  cabecalho.querySelector('.header-bar-voltar').addEventListener('click', e => { e.preventDefault(); fechar(); });
  document.getElementById('btn-cancelar-captura').addEventListener('click', fechar);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const dados = {
      acao: 'criar',
      fonte,
      categoria: form.categoria.value.trim(),
      cidade: form.cidade.value.trim(),
      estado: form.estado.value,
      raio_km: fonte === 'google_maps' ? Number(form.raio_km.value) || null : null,
      site_url: fonte === 'site' ? form.site_url.value.trim() : null,
      limite: Number(form.limite.value) || 50
    };
    if (fonte === 'google_maps' && !dados.categoria) return toast('Informe a categoria');
    if (fonte === 'google_maps' && !dados.cidade) return toast('Informe a cidade');
    if (fonte === 'google_maps' && !dados.estado) return toast('Escolha o estado');
    if (dados.cidade && CIDADES.length) {
      const achada = acharCidade(dados.cidade);
      if (!achada) return toast(`Não achamos "${dados.cidade}" em ${dados.estado}. Escolha uma cidade da lista.`);
      dados.cidade = form.cidade.value = achada;
    }
    if (fonte === 'site' && !dados.site_url) return toast('Informe o endereço do site');

    const botao = document.getElementById('btn-iniciar');
    botao.disabled = true;
    botao.textContent = 'Iniciando...';
    try {
      const r = await chamarEngine(dados);
      toast(r.job?.status === 'erro' ? `Não foi possível iniciar: ${r.job.erro}` : 'Captura iniciada. Os prospects aparecem quando ela terminar.');
      fechar();
      document.querySelector('#abas-engine [data-aba="leads"]').click();
      await Promise.all([carregarBuscas(), carregarConfig()]);
      if (BUSCAS.some(emAndamento)) agendarAtualizacao();
    } catch (err) {
      toast(err.message);
      botao.disabled = false;
      botao.textContent = 'Iniciar captura';
    }
  });
}
