/* ==========================================================================
   LOVE ADMIN — Settings · Custos
   Custos de tecnologia da empresa: Vercel, Supabase e Amazon SES vêm na hora
   pela função /api/custos; o resto é lançado à mão (tabela custos). Tudo em
   outra moeda é convertido para real pela cotação do dia.
   ========================================================================== */


/* Categorias de custo agrupadas como num plano de contas, para virar
   contabilidade depois. Os nomes antigos (Marketing, Mídia, Servidor...)
   continuam valendo para os custos já lançados. */
const GRUPOS_DE_CATEGORIA = {
  'Tecnologia': ['Infraestrutura', 'Servidor', 'Banco de dados', 'E-mail', 'Ferramentas e APIs', 'Software e assinaturas', 'Domínios', 'Segurança', 'Equipamentos e hardware'],
  'Marketing e vendas': ['Marketing', 'Divulgação e anúncios', 'Mídia', 'Prospecção', 'Conteúdo e design', 'Eventos e patrocínios', 'Brindes e materiais', 'Comissões e afiliados'],
  'Pessoas': ['Salários e pró-labore', 'Freelancers e prestadores', 'Benefícios', 'Treinamento e cursos'],
  'Administrativo': ['Contabilidade', 'Jurídico', 'Aluguel e escritório', 'Material de escritório', 'Telefone e internet', 'Viagens e deslocamento', 'Alimentação'],
  'Financeiro e impostos': ['Pagamentos', 'Tarifas bancárias', 'Impostos e tributos', 'Juros e multas', 'Seguros'],
  'Outros': ['Outros']
};
const CATEGORIAS_CUSTO = Object.values(GRUPOS_DE_CATEGORIA).flat();
const EMPRESAS = ['Vercel', 'Supabase', 'Amazon', 'AWS', 'Apify', 'GoDaddy', 'Registro.br', 'Claude Code', 'Gemini', 'Google', 'Microsoft'];
const MOEDAS = { BRL: 'Real (BRL)', USD: 'Dólar (USD)', EUR: 'Euro (EUR)' };
const SIMBOLO = { BRL: 'R$', USD: 'US$', EUR: '€' };
const CORES = ['#183b54', '#2a78d6', '#1baf7a', '#eda100', '#eb6834', '#e87ba4', '#7c5cd6', '#71717A'];

let MESES = [];
let COTACAO = { BRL: 1, USD: null, EUR: null };
let INTEGRACOES = [];
let MANUAIS = [];
let ABA = 'atuais';

document.addEventListener('DOMContentLoaded', async () => {
  if (!(await window.adminReady)) return;

  // Exportar fica no topo, à esquerda de Adicionar custo (o addHeaderAction
  // mandaria "Exportar" para a barra da tabela).
  const exportarBtn = document.createElement('button');
  exportarBtn.type = 'button';
  exportarBtn.className = 'btn btn-ghost';
  exportarBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2" /><path d="M7 9l5 -5l5 5" /><path d="M12 4l0 12" /></svg><span>Exportar</span>';
  exportarBtn.addEventListener('click', exportarRelatorio);
  document.getElementById('header-actions')?.appendChild(exportarBtn);

  addHeaderAction('Adicionar custo', () => abrirFormulario(), {
    principal: true,
    icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l0 14" /><path d="M5 12l14 0" /></svg>'
  });

  document.querySelectorAll('#abas-custos [data-aba]').forEach(aba => aba.addEventListener('click', () => {
    ABA = aba.dataset.aba;
    document.querySelectorAll('#abas-custos [data-aba]').forEach(a => a.classList.toggle('is-active', a === aba));
    renderTabela();
  }));
  document.getElementById('busca').addEventListener('input', renderTabela);
  document.getElementById('grafico-serie').addEventListener('change', renderGraficoMeses);

  let largura = window.innerWidth;
  window.addEventListener('resize', () => {
    if (Math.abs(window.innerWidth - largura) < 20) return;
    largura = window.innerWidth;
    renderGraficoMeses();
  });

  // Mesmo filtro do Dashboard, abrindo em "Este mês".
  filtroDePeriodo(PERIODO, aplicarPeriodo);
  document.getElementById('btn-periodo')?.classList.toggle('is-ativo', Boolean(PERIODO.de || PERIODO.ate));

  await carregar();
});

/* ---------------------------------------------------------- Período

   O recorte vale para os números do topo, a rosca e as abas Custos atuais e
   Categorias. "Histórico" e o gráfico de 12 meses continuam retrospectivos:
   eles existem justamente para olhar além do período escolhido. */

const HOJE_ABERTURA = new Date();
let PERIODO = {
  de: new Date(HOJE_ABERTURA.getFullYear(), HOJE_ABERTURA.getMonth(), 1),
  ate: new Date(HOJE_ABERTURA.getFullYear(), HOJE_ABERTURA.getMonth(), HOJE_ABERTURA.getDate(), 23, 59, 59, 999)
};

/** Valor de cada custo no período, já rateado por dia (Financas, utils do Admin). */
let NO_PERIODO = {};
/** O mesmo rateio, só do consumo que passou do crédito do plano. */
let POTENCIAL_PERIODO = {};

function aplicarPeriodo() {
  document.getElementById('periodo-rotulo').textContent = rotuloDePeriodo(PERIODO);
  document.getElementById('btn-periodo').classList.toggle('is-ativo', Boolean(PERIODO.de || PERIODO.ate));
  renderTudo();
}

/** Começo e fim do período em datas de verdade. */
function intervalo() {
  const agora = new Date();
  const ate = PERIODO.ate || new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 23, 59, 59, 999);
  if (PERIODO.de) return { de: PERIODO.de, ate };
  const primeiro = MESES[0] ? new Date(`${MESES[0]}-01T00:00:00`) : new Date(agora.getFullYear(), agora.getMonth(), 1);
  return { de: primeiro, ate };
}

/** Período anterior: os mesmos dias no mês anterior (25/10–28/10 → 25/09–28/09). */
function intervaloAnterior() {
  const { de, ate } = intervalo();
  return mesmoPeriodoNoMesAnterior(de, ate);
}

const formatarDiaCurto = d => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/* "Este mês" dentro de uma frase vira "neste mês"; "Hoje" não leva preposição
   nenhuma. Sem isto a tela escreve "Custo em este mês". */
function noPeriodoTexto() {
  const r = rotuloDePeriodo(PERIODO);
  if (r === 'Hoje') return 'hoje';
  if (r === 'Este mês') return 'neste mês';
  if (r.startsWith('Últimos')) return `nos ${r.toLowerCase()}`;
  if (r === 'Todo o período') return 'em todo o período';
  return `em ${r}`;
}

const idDoCusto = l => (l.manual ? `manual:${l.id}` : `integracao:${l.fonte || l.nome}`);
const valorNoPeriodo = l => NO_PERIODO[idDoCusto(l)]?.valor || 0;
const originalNoPeriodo = l => NO_PERIODO[idDoCusto(l)]?.original || 0;

/* Só o que foi cobrado no período escolhido: um pagamento único de outubro
   não aparece quando o filtro é novembro. Ficam as integrações sem custo
   nenhum (plano grátis) e as com erro, para o problema continuar à vista. */
const cobradoEmOutroMes = l => l.status === 'ativo' && !originalNoPeriodo(l)
  && (l.manual || Object.values(l.meses || {}).some(v => Number(v) > 0));

/* ------------------------------------------------------------ Dados */

async function carregar(forcar = false) {
  renderLoading(document.getElementById('tbody'), 6);
  MESES = ultimosMeses();

  const [integracoes, manuais] = await Promise.all([
    buscarIntegracoes(forcar),
    safeSelect('custos', '*', q => q.order('data', { ascending: false }))
  ]);

  INTEGRACOES = integracoes.itens || [];
  if (integracoes.cotacoes) COTACAO = { ...COTACAO, ...integracoes.cotacoes };
  if (!COTACAO.USD || !COTACAO.EUR) await buscarCotacao();
  MANUAIS = manuais.error ? [] : manuais.data;
  if (manuais.error) toast('A tabela de custos manuais ainda não existe (migration 089).');

  renderTudo();
}

async function buscarIntegracoes(forcar) {
  try {
    return await buscarCustosDaApi({ forcar: !!forcar });
  } catch (e) {
    // Sem a função no ar, as três integrações aparecem como não conectadas.
    const zerado = Object.fromEntries(MESES.map(m => [m, 0]));
    return {
      itens: [
        { fonte: 'vercel', nome: 'Vercel', categoria: 'Servidor', tipo: 'recorrente', moeda: 'USD', status: 'erro', erro: String(e.message || e), meses: zerado },
        { fonte: 'supabase', nome: 'Supabase', categoria: 'Banco de dados', tipo: 'recorrente', moeda: 'USD', status: 'erro', erro: String(e.message || e), meses: zerado },
        { fonte: 'aws', nome: 'Amazon', categoria: 'E-mail', tipo: 'recorrente', moeda: 'USD', status: 'erro', erro: String(e.message || e), meses: zerado }
      ]
    };
  }
}

async function buscarCotacao() {
  try {
    const r = await fetch('https://economia.awesomeapi.com.br/json/last/USD-BRL,EUR-BRL');
    const j = await r.json();
    COTACAO.USD = COTACAO.USD || Number(j.USDBRL?.bid) || null;
    COTACAO.EUR = COTACAO.EUR || Number(j.EURBRL?.bid) || null;
  } catch { /* sem cotação: valores em outra moeda ficam sem conversão */ }
}

function ultimosMeses() {
  const hoje = new Date();
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() - 11 + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  });
}

const mesAtual = () => MESES[MESES.length - 1];
const mesPassado = () => MESES[MESES.length - 2];

function emReais(valor, moeda) {
  if (moeda === 'BRL' || !moeda) return Number(valor) || 0;
  const taxa = COTACAO[moeda];
  return taxa ? (Number(valor) || 0) * taxa : 0;
}

function formatarMoeda(valor, moeda) {
  const casas = Math.abs(valor) > 0 && Math.abs(valor) < 1 ? 3 : 2;
  return `${SIMBOLO[moeda] || moeda} ${Number(valor || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: casas })}`;
}

function nomeDoMes(mes, curto = false) {
  const [a, m] = mes.split('-').map(Number);
  const nome = new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: curto ? 'short' : 'long' }).replace('.', '');
  return curto ? `${nome} ${String(a).slice(2)}` : `${nome.charAt(0).toUpperCase()}${nome.slice(1)} de ${a}`;
}

/** Quanto um custo manual pesa no mês, na moeda dele. */
function valorManualNoMes(c, mes) {
  const inicio = String(c.data || c.created_at || '').slice(0, 7);
  if (c.tipo === 'unico') return inicio === mes ? Number(c.valor) || 0 : 0;
  return inicio <= mes ? Number(c.valor) || 0 : 0;
}

/**
 * Todos os custos numa forma só: { nome, categoria, tipo, moeda, status,
 * meses: { '2026-10': valor na moeda } }, para gráficos e tabelas.
 */
/* A API devolve nome, categoria e tipo de cada integração, mas se um desses
   vier vazio a linha fica muda na tabela ("Custo sem nome", pastilha de tipo
   em branco). Como a fonte já identifica o serviço, dá para preencher aqui
   em vez de mostrar um custo anônimo. */
const NOME_DA_FONTE = { vercel: 'Vercel', supabase: 'Supabase', aws: 'Amazon', asaas: 'Asaas', apify: 'Apify' };
const CATEGORIA_DA_FONTE = { vercel: 'Servidor', supabase: 'Banco de dados', aws: 'E-mail', asaas: 'Pagamentos', apify: 'Prospecção' };

/* Fonte mesmo quando a API não manda: cada integração tem campos que só ela
   usa (Vercel: ciclo e serviços por dia; Supabase: plano; AWS: lista de
   serviços da Amazon). Sem pista nenhuma, vale a ordem fixa da API (Vercel,
   Supabase, AWS). Assim nenhuma integração aparece sem nome no Custos. */
const ORDEM_DAS_FONTES = ['vercel', 'supabase', 'aws'];

function fonteDaIntegracao(i, posicao) {
  if (NOME_DA_FONTE[i.fonte]) return i.fonte;
  const texto = [i.nome, i.detalhe, i.erro].join(' ').toLowerCase();
  const pelaPalavra = ORDEM_DAS_FONTES.find(f => texto.includes(f)) || (/amazon/.test(texto) ? 'aws' : '');
  if (pelaPalavra) return pelaPalavra;
  if (i.ciclo || i.meses_servicos || i.dias_servicos || i.assinatura_mensal) return 'vercel';
  if (/plano (free|pro|team)/i.test(i.detalhe || '')) return 'supabase';
  if (Array.isArray(i.servicos)) return 'aws';
  return i.fonte || ORDEM_DAS_FONTES[posicao] || '';
}

/** As integrações com os campos que faltaram preenchidos pela fonte. */
function integracoesNormalizadas() {
  return INTEGRACOES.map((i, posicao) => {
    const fonte = fonteDaIntegracao(i, posicao);
    return {
      ...i,
      fonte,
      manual: false,
      nome: i.nome || NOME_DA_FONTE[fonte] || fonte || '',
      categoria: i.categoria || CATEGORIA_DA_FONTE[fonte] || '',
      // "ciclo"/"mes" (base de comparação) não é tipo de custo.
      tipo: TIPO[i.tipo] ? i.tipo : 'recorrente',
      status: i.status || 'ativo'
    };
  });
}

function linhasDeCusto() {
  const integracoes = integracoesNormalizadas();
  const manuais = MANUAIS.map(c => ({
    id: c.id, manual: true, nome: c.nome, categoria: c.categoria, tipo: c.tipo, moeda: c.moeda,
    status: 'ativo', valor: Number(c.valor) || 0, data: c.data, bruto: c,
    meses: Object.fromEntries(MESES.map(m => [m, valorManualNoMes(c, m)]))
  }));
  return [...integracoes, ...manuais];
}

/* Relatório de custos (CSV): um custo por linha, com o valor de cada mês em
   reais e o total dos 12 meses; na última linha, o total geral. */
function exportarRelatorio() {
  const linhas = linhasDeCusto();
  if (!linhas.length || !MESES.length) {
    toast('Ainda não há custos para exportar.');
    return;
  }
  const dinheiro = v => (Number(v) || 0).toFixed(2).replace('.', ',');
  const totalDaLinha = l => MESES.reduce((s, m) => s + emReais(l.meses?.[m] || 0, l.moeda), 0);
  const TOTAL = { total: true };

  exportarCSV(`custos-${mesAtual()}`, [
    { titulo: 'Nome', valor: l => l.total ? 'Total' : l.nome },
    { titulo: 'Empresa', valor: l => l.bruto?.empresa || (l.manual ? '' : l.nome) },
    { titulo: 'Descrição', valor: l => l.bruto?.descricao || '' },
    { titulo: 'Categoria', valor: l => l.categoria || '' },
    { titulo: 'Tipo', valor: l => TIPO[l.tipo] || l.tipo || '' },
    { titulo: 'Status', valor: l => l.total ? '' : (STATUS[l.status] || STATUS.ativo)[0] },
    { titulo: 'Moeda', valor: l => l.moeda || '' },
    { titulo: `${nomeDoMes(mesAtual())} (moeda original)`, valor: l => l.total ? '' : dinheiro(l.meses?.[mesAtual()] || 0) },
    ...MESES.map(m => ({
      titulo: `${nomeDoMes(m)} (R$)`,
      valor: l => dinheiro(l.total ? totalNoMes(linhas, m) : emReais(l.meses?.[m] || 0, l.moeda))
    })),
    { titulo: 'Total 12 meses (R$)', valor: l => dinheiro(l.total ? linhas.reduce((s, x) => s + totalDaLinha(x), 0) : totalDaLinha(l)) }
  ], [...linhas, TOTAL]);
}

function totalNoMes(linhas, mes) {
  return linhas.reduce((s, l) => s + emReais(l.meses?.[mes] || 0, l.moeda), 0);
}

/* ------------------------------------------------------------ Render */

function renderTudo() {
  const linhas = linhasDeCusto();
  // Rateio por dia — a mesma conta do Dashboard, para as duas telas não
  // mostrarem números diferentes do mesmo período.
  const { de, ate } = intervalo();
  // A mesma lista normalizada: o Financas descarta quem não está "ativo", e
  // integração sem status ficava de fora da conta — a linha aparecia zerada.
  const integracoes = integracoesNormalizadas();
  // O potencial sai do mesmo rateio, só que sobre `meses_extra` — por isso a
  // volta extra pelo semear antes de calcular o custo de verdade.
  Financas.semear({ integracoes: integracoes.map(i => ({ ...i, meses: i.meses_extra || {} })), custos: [], cotacoes: COTACAO });
  POTENCIAL_PERIODO = Financas.custosNoIntervaloPorItem(de, ate);
  Financas.semear({ integracoes, custos: MANUAIS, cotacoes: COTACAO });
  NO_PERIODO = Financas.custosNoIntervaloPorItem(de, ate);
  renderKpis(linhas);
  montarSeries(linhas);
  renderGraficoMeses();
  renderGraficoCategorias(linhas);
  renderTabela();
}

function renderKpis(linhas) {
  const atual = linhas.reduce((s, l) => s + valorNoPeriodo(l), 0);
  const antes = intervaloAnterior();
  const anterior = Financas.somar(Financas.custosNoIntervalo(antes.de, antes.ate));
  // Média só dos meses que tiveram custo (antes disso as contas não existiam).
  const comCusto = MESES.map(m => totalNoMes(linhas, m)).filter(v => v > 0);
  const media = comCusto.length ? comCusto.reduce((s, v) => s + v, 0) / comCusto.length : 0;
  const cotacao = [
    COTACAO.USD ? `US$ 1 = ${formatCurrency(COTACAO.USD)}` : null,
    COTACAO.EUR ? `€ 1 = ${formatCurrency(COTACAO.EUR)}` : null
  ].filter(Boolean).join(' · ') || 'Cotação indisponível';

  // Aqui é despesa, não receita: gastar mais é ruim. A variação usa o mesmo
  // helper do detalhe — alta em vermelho, queda em verde — para a página não
  // dizer uma coisa no topo e outra ao abrir o custo.
  const rotuloAnterior = `${formatarDiaCurto(antes.de)} a ${formatarDiaCurto(antes.ate)}`;
  const varMes = variacao(atual, anterior, anterior ? `${rotuloAnterior}: ${formatCurrency(anterior)}` : '', 'is-kpi');
  const tile = (label, value, sub, extra = '') => `
    <div class="kpi">
      <p class="kpi-label">${escapeHtml(label)}</p>
      <div class="kpi-linha"><p class="kpi-value">${escapeHtml(value)}</p>${extra}</div>
      <p class="kpi-sub">${escapeHtml(sub)}</p>
    </div>`;

  document.getElementById('kpi-grid').innerHTML = [
    tile('Custo no período', formatCurrency(atual), rotuloDePeriodo(PERIODO), varMes),
    tile('Período anterior', formatCurrency(anterior), rotuloAnterior),
    tile('Média mensal', formatCurrency(media), cotacao)
  ].join('');
}

/* Série do gráfico de linha: total ou uma categoria. */
function montarSeries(linhas) {
  const select = document.getElementById('grafico-serie');
  const atual = select.value;
  const categorias = [...new Set(linhas.map(l => l.categoria))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  select.innerHTML = `<option value="">Total (BRL)</option>${categorias.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}`;
  if (categorias.includes(atual)) select.value = atual;
}

function renderGraficoMeses() {
  const host = document.getElementById('grafico-meses');
  const serie = document.getElementById('grafico-serie').value;
  const linhas = linhasDeCusto().filter(l => !serie || l.categoria === serie);
  const valores = MESES.map(m => totalNoMes(linhas, m));

  const largura = Math.max(host.clientWidth || 560, 280);
  const altura = 240;
  const margem = { esq: 64, dir: 16, topo: 12, base: 28 };
  const w = largura - margem.esq - margem.dir;
  const h = altura - margem.topo - margem.base;
  const maximo = escalaBonita(Math.max(...valores, 0));
  const x = i => margem.esq + (MESES.length === 1 ? w / 2 : (i * w) / (MESES.length - 1));
  const y = v => margem.topo + h - (v / maximo) * h;

  const marcas = [0, .25, .5, .75, 1].map(f => f * maximo);
  const grade = marcas.map(v => `
    <line x1="${margem.esq}" x2="${largura - margem.dir}" y1="${y(v)}" y2="${y(v)}" class="custos-grade" />
    <text x="${margem.esq - 10}" y="${y(v) + 4}" text-anchor="end" class="custos-eixo">${escapeHtml(formatarEixo(v))}</text>`).join('');

  const pontos = valores.map((v, i) => [x(i), y(v)]);
  const caminho = curvaSuave(pontos);
  const area = `${caminho} L ${x(MESES.length - 1)} ${y(0)} L ${x(0)} ${y(0)} Z`;

  host.innerHTML = `
    <svg width="${largura}" height="${altura}" role="img" aria-label="Custo por mês">
      ${grade}
      <path d="${area}" class="custos-area" />
      <path d="${caminho}" class="custos-linha" />
      ${pontos.map(([px, py], i) => `
        <circle cx="${px}" cy="${py}" r="3.5" class="custos-ponto"><title>${escapeHtml(nomeDoMes(MESES[i]))}: ${formatCurrency(valores[i])}</title></circle>
        <text x="${px}" y="${altura - 6}" text-anchor="middle" class="custos-eixo">${escapeHtml(nomeDoMes(MESES[i], true))}</text>`).join('')}
    </svg>`;
}

/** Teto do eixo arredondado para cima (1, 2, 2,5, 5 × 10ⁿ). */
function escalaBonita(valor) {
  if (!valor) return 1;
  const potencia = 10 ** Math.floor(Math.log10(valor));
  const passo = [1, 2, 2.5, 5, 10].find(p => p * potencia >= valor);
  return passo * potencia;
}

function formatarEixo(v) {
  const casas = v && v < 1 ? 2 : 0;
  return `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })}`;
}

/** Curva que passa pelos pontos sem passar do valor deles (Catmull-Rom suave). */
function curvaSuave(pontos) {
  if (pontos.length < 2) return pontos.length ? `M ${pontos[0][0]} ${pontos[0][1]}` : '';
  let d = `M ${pontos[0][0]} ${pontos[0][1]}`;
  for (let i = 0; i < pontos.length - 1; i++) {
    const [x0, y0] = pontos[i - 1] || pontos[i];
    const [x1, y1] = pontos[i];
    const [x2, y2] = pontos[i + 1];
    const [x3, y3] = pontos[i + 2] || pontos[i + 1];
    const base = Math.max(y1, y2);
    const c1y = Math.min(y1 + (y2 - y0) / 6, base);
    const c2y = Math.min(y2 - (y3 - y1) / 6, base);
    d += ` C ${x1 + (x2 - x0) / 6} ${c1y} ${x2 - (x3 - x1) / 6} ${c2y} ${x2} ${y2}`;
  }
  return d;
}

/* ------------------------------------------- Potencial de redução

   Não é palpite: é o consumo que passou do que o plano já inclui. Esse
   pedaço da conta só existe por configuração (máquina de build grande,
   builds sem fila, projeto que monta sem ter mudado) — mexendo nisso, ele
   vai a zero sem a plataforma perder nada. Assinatura e consumo dentro do
   crédito não entram: estão pagos de qualquer jeito.

   Fonte que ainda não informa esse recorte devolve 0, e a tela mostra "—"
   em vez de um número inventado. */

function potencialDoItem(l, mes) {
  if (l.manual) return 0;
  const extra = l.meses_extra?.[mes];
  return extra ? emReais(extra, l.moeda) : 0;
}

function potencialNoMes(linhas, mes) {
  return linhas.reduce((s, l) => s + potencialDoItem(l, mes), 0);
}

/** Potencial no período escolhido (a aba Histórico usa o do mês fechado). */
const potencialNoPeriodo = l => POTENCIAL_PERIODO[idDoCusto(l)]?.valor || 0;

function potencialDaCategoria(linhas, categoria) {
  return linhas.filter(l => l.categoria === categoria).reduce((s, l) => s + potencialNoPeriodo(l), 0);
}

const dinheiroOuTraco = v => (v > 0.005 ? formatCurrency(v) : '<span class="cell-muted">—</span>');

/* ----------------------------------------- Destrinchado da categoria

   Clicar numa categoria abre em que cada serviço gastou dentro dela, com o
   nome que a própria fonte dá (Build CPU Minutes, CDN Requests…) e o quanto
   foi consumido — é onde se enxerga que a conta do servidor é build, não
   site no ar. */

const diaISO = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Soma uma lista de serviços dentro de um acumulador por nome. */
function acumularServicos(destino, lista, fatia = 1) {
  (lista || []).forEach(sv => {
    const atual = destino[sv.servico]
      || (destino[sv.servico] = { servico: sv.servico, consumo: 0, cobrado: 0, uso: 0, unidade: sv.unidade });
    atual.consumo += (sv.consumo || 0) * fatia;
    atual.cobrado += (sv.cobrado || 0) * fatia;
    atual.uso += (sv.uso || 0) * fatia;
    if (!atual.unidade && sv.unidade) atual.unidade = sv.unidade;
  });
}

/**
 * Onde o dinheiro foi parar dentro de um custo, no período escolhido.
 * Usa o detalhe por dia quando a API o cobre (resposta exata, inclusive
 * para "hoje"); fora da janela diária, rateia o detalhe do mês pelos dias
 * que o período pegou — e avisa que ali é estimativa.
 * @returns {{ servicos: any[], exato: boolean }}
 */
function servicosNoPeriodo(l, de, ate) {
  const porDia = l.dias_servicos;
  const desde = l.dias_servicos_desde;
  const destino = {};
  let exato = true;

  // AWS entrega um registro por mês e serviço: sempre mensal.
  const mensalAws = Array.isArray(l.servicos) && l.servicos.length && l.servicos[0].mes !== undefined;

  const porMes = {};
  let d = new Date(de.getFullYear(), de.getMonth(), de.getDate());
  while (d <= ate) {
    const iso = diaISO(d);
    if (!mensalAws && porDia && desde && iso >= desde) {
      acumularServicos(destino, porDia[iso] || []);
    } else {
      const mes = iso.slice(0, 7);
      porMes[mes] = (porMes[mes] || 0) + 1;
      exato = false;
    }
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  }

  // Meses que não tinham detalhe diário entram rateados pelos dias pegos.
  Object.entries(porMes).forEach(([mes, dias]) => {
    const noMes = new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate();
    const fatia = Math.min(1, dias / noMes);
    if (mensalAws) {
      acumularServicos(destino, l.servicos.filter(sv => sv.mes === mes)
        .map(sv => ({ servico: sv.servico, consumo: sv.valor, cobrado: sv.valor, uso: 0, unidade: '' })), fatia);
    } else {
      acumularServicos(destino, l.meses_servicos?.[mes] || [], fatia);
    }
  });

  const servicos = Object.values(destino)
    .filter(sv => sv.consumo > 0.0005 || sv.cobrado > 0.0005 || sv.uso > 0)
    .sort((a, b) => b.consumo - a.consumo);

  // Sem nada rateado, ou tudo rateado mas o mês inteiro dentro do período:
  // não há aproximação a declarar.
  return { servicos, exato: exato || mensalAws };
}

/* Onde o dinheiro foi parar dentro de um custo, no período escolhido: CPU de
   build, requisições na CDN, tráfego… É o mesmo cartão na aba Categorias e no
   detalhe do custo, para os dois contarem a mesma história. */
function cartaoDoPeriodo(l, { titulo = nomeDoCusto(l) } = {}) {
  const { de, ate } = intervalo();
  const total = valorNoPeriodo(l);
  const pot = potencialNoPeriodo(l);
  const { servicos, exato } = servicosNoPeriodo(l, de, ate);
  const periodo = noPeriodoTexto();

  /* O descritivo é do valor clicado: as linhas somam exatamente o "Custo no
     período". O que o serviço cobrou além do crédito entra pelo valor
     cobrado; a assinatura do plano é o restante (rateada pelos dias). O que
     coube no crédito aparece com o uso, valendo R$ 0. */
  const emBrl = v => emReais(v, l.moeda);
  const cobradoTotal = servicos.reduce((s, sv) => s + emBrl(sv.cobrado || 0), 0);
  const assinatura = l.assinatura_mensal ? Math.max(0, total - cobradoTotal) : 0;

  const linhaValor = (nome, sub, uso, valorBrl, nota = '') => `
    <tr class="no-hover">
      <td><span class="cell-strong">${escapeHtml(nome)}</span>${sub ? `<span class="cell-sub">${escapeHtml(sub)}</span>` : ''}</td>
      <td>${uso}</td>
      <td class="valor-dinheiro">${valorBrl > 0.005 ? formatCurrency(valorBrl) : formatCurrency(0)}${nota ? `<span class="cell-sub">${nota}</span>` : ''}</td>
    </tr>`;

  const linhasTabela = [
    ...(assinatura > 0.005 ? [linhaValor('Assinatura do plano', 'Proporcional aos dias do período', '—', assinatura,
      `${formatarMoeda(l.assinatura_mensal, l.moeda)} por mês`)] : []),
    ...servicos.map(sv => linhaValor(sv.servico, NOME_SERVICO_VERCEL[sv.servico] || '', escapeHtml(usoDoServico(sv)),
      emBrl(sv.cobrado || 0),
      sv.cobrado > 0.0005 ? formatarMoeda(sv.cobrado, l.moeda) : (sv.consumo > 0.0005 ? `coberto pelo plano (${formatarMoeda(sv.consumo, l.moeda)})` : '')))
  ];
  if (linhasTabela.length) {
    linhasTabela.push(`
    <tr class="no-hover custo-total-linha">
      <td><span class="cell-strong">Total ${escapeHtml(periodo)}</span></td><td></td>
      <td class="valor-dinheiro"><strong>${formatCurrency(total)}</strong></td>
    </tr>`);
  }

  const resumo = `
    <div class="lista-dados">
      ${linhaDado(`Custo ${periodo}`, `<strong>${formatCurrency(total)}</strong>`)}
      ${pot > 0.005 ? linhaDado('Potencial de redução', dinheiroOuTraco(pot)) : ''}
    </div>`;

  const sub = exato ? `Do que é feito o valor ${periodo}` : `Do que é feito o valor ${periodo} · estimado a partir do total do mês`;

  return cardDetalhe(titulo, sub, `${resumo}
    ${linhasTabela.length
      ? tabelaDetalhe(['Item', 'Uso', 'Valor'], linhasTabela)
      : `<p class="custo-resumo">${total > 0.005 ? escapeHtml(l.detalhe || 'Esta fonte não detalha o gasto por serviço.') : 'Nada gasto neste período.'}</p>`}`);
}

function abrirCategoria(categoria, linhas) {
  const itens = linhas.filter(l => l.categoria === categoria && !cobradoEmOutroMes(l));
  abrirPainelDeDetalhe(categoria || 'Sem categoria');

  const cartoes = itens.map(l => cartaoDoPeriodo(l));

  const visao = document.getElementById('visao-custos');
  DIAGNOSTICO = null;
  document.getElementById('acoes-detalhe')?.remove();
  visao.innerHTML = cartoes.length
    ? cartoes.join('')
    : '<div class="card"><div class="card-body"><div class="empty-state"><strong>Nada nesta categoria</strong><p>Nenhum custo lançado aqui no mês.</p></div></div></div>';
  visao.hidden = false;
  window.scrollTo(0, 0);
}

function porCategoria(linhas) {
  const mapa = new Map();
  linhas.filter(l => !cobradoEmOutroMes(l)).forEach(l => {
    const v = valorNoPeriodo(l);
    if (!mapa.has(l.categoria)) mapa.set(l.categoria, { categoria: l.categoria, total: 0, itens: 0 });
    const c = mapa.get(l.categoria);
    c.total += v;
    c.itens += 1;
  });
  return [...mapa.values()].sort((a, b) => b.total - a.total);
}

function renderGraficoCategorias(linhas) {
  const host = document.getElementById('grafico-categorias');
  const rotulo = document.getElementById('rosca-periodo');
  if (rotulo) rotulo.textContent = rotuloDePeriodo(PERIODO);
  const fatias = porCategoria(linhas).filter(c => c.total > 0);
  const total = fatias.reduce((s, f) => s + f.total, 0);

  if (!total) {
    host.innerHTML = '<div class="empty-state"><strong>Nenhum custo no período</strong><p>Os valores aparecem assim que houver cobrança.</p></div>';
    return;
  }

  const tamanho = 160;
  const raio = 64;
  const espessura = 24;
  const centro = tamanho / 2;
  const circ = 2 * Math.PI * raio;
  let acumulado = 0;
  const arcos = fatias.map((f, i) => {
    const comp = (f.total / total) * circ;
    const traco = fatias.length > 1 ? Math.max(comp - 2, 0.5) : comp;
    const arco = `<circle cx="${centro}" cy="${centro}" r="${raio}" fill="none" stroke="${CORES[i % CORES.length]}"
      stroke-width="${espessura}" stroke-dasharray="${traco} ${circ - traco}" stroke-dashoffset="${-acumulado}"
      transform="rotate(-90 ${centro} ${centro})"><title>${escapeHtml(f.categoria || 'Sem categoria')}: ${formatCurrency(f.total)}</title></circle>`;
    acumulado += comp;
    return arco;
  }).join('');

  host.innerHTML = `
    <div class="donut-wrap custos-donut">
      <svg width="${tamanho}" height="${tamanho}" role="img" aria-label="Custo por categoria">${arcos}</svg>
      <ul class="donut-lista">
        ${fatias.map((f, i) => `
          <li>
            <span class="chave" style="background:${CORES[i % CORES.length]}"></span>
            <span class="nome">${escapeHtml(f.categoria || 'Sem categoria')}</span>
            <span class="valor">${formatCurrency(f.total)} · ${Math.round((f.total / total) * 100)}%</span>
          </li>`).join('')}
      </ul>
    </div>`;
}

/* ------------------------------------------------------------ Tabelas */

const STATUS = {
  ativo: ['Ativo', 'badge-success'],
  nao_conectado: ['Não conectado', ''],
  erro: ['Erro', 'badge-warning']
};
const TIPO = { recorrente: 'Recorrente', unico: 'Pagamento único' };

/* Última cobrança até o fim do período: repete o dia do mês de "inicio"
   (dia 31 em mês curto vira o último dia). "piso" impede data antes do início. */
function ultimaCobranca(inicio, ate, piso = '') {
  const [, , dia] = inicio.split('-').map(Number);
  if (!dia) return '';
  const iso = (a, m) => {
    const d = Math.min(dia, new Date(a, m + 1, 0).getDate());
    return [a, String(m + 1).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
  };
  const teto = [ate.getFullYear(), String(ate.getMonth() + 1).padStart(2, '0'), String(ate.getDate()).padStart(2, '0')].join('-');
  let data = iso(ate.getFullYear(), ate.getMonth());
  if (data > teto) {
    const anterior = new Date(ate.getFullYear(), ate.getMonth() - 1, 1);
    data = iso(anterior.getFullYear(), anterior.getMonth());
  }
  return piso && data < piso ? piso : data;
}

/* Data em que o custo foi cobrado. Manual: a data lançada (recorrente repete
   o dia todo mês). Vercel: o dia em que o ciclo vira. Supabase e Amazon não
   informam a data da fatura, então ficam sem data em vez de uma inventada. */
function dataDaCobranca(l) {
  const { ate } = intervalo();
  if (l.manual) {
    const inicio = String(l.data || '').slice(0, 10);
    if (!inicio) return '';
    return l.tipo === 'unico' ? inicio : ultimaCobranca(inicio, ate, inicio);
  }
  const ciclo = String(l.ciclo?.inicio || '').slice(0, 10);
  return ciclo ? ultimaCobranca(ciclo, ate) : '';
}

const dataBr = iso => iso.split('-').reverse().join('/');

function renderTabela() {
  const thead = document.getElementById('thead');
  const tbody = document.getElementById('tbody');
  const termo = document.getElementById('busca').value.trim().toLowerCase();
  const linhas = linhasDeCusto();
  const casa = texto => !termo || String(texto || '').toLowerCase().includes(termo);

  if (ABA === 'categorias') {
    thead.innerHTML = '<tr><th>Categoria</th><th class="col-numero">Itens</th><th>Custo no período</th><th>Potencial de redução</th></tr>';
    const cats = porCategoria(linhas).filter(c => casa(c.categoria));
    if (!cats.length) return renderEmpty(tbody, 4, 'Nenhuma categoria', 'Nada encontrado para essa busca.');
    tbody.innerHTML = cats.map((c, i) => `
      <tr data-categoria="${i}">
        <td class="cell-strong">${escapeHtml(c.categoria || 'Sem categoria')}</td>
        <td class="col-numero">${formatNumber(c.itens)}</td>
        <td class="valor-dinheiro">${formatCurrency(c.total)}</td>
        <td class="valor-dinheiro">${dinheiroOuTraco(potencialDaCategoria(linhas, c.categoria))}</td>
      </tr>`).join('');
    // Clicar destrincha: dentro da categoria, em que cada serviço gastou.
    tbody.querySelectorAll('[data-categoria]').forEach(tr => tr.addEventListener('click', () => {
      abrirCategoria(cats[Number(tr.dataset.categoria)].categoria, linhas);
    }));
    return;
  }

  if (ABA === 'historico') {
    thead.innerHTML = '<tr><th>Mês</th><th>Custo total</th><th>Variação</th><th title="Quanto desse mês dava para não ter pago: o consumo além do que o plano já inclui">Potencial de redução</th></tr>';
    const meses = MESES.slice().reverse().filter(m => casa(nomeDoMes(m)));
    if (!meses.length) return renderEmpty(tbody, 4, 'Nenhum mês', 'Nada encontrado para essa busca.');
    tbody.innerHTML = meses.map(m => {
      const i = MESES.indexOf(m);
      const total = totalNoMes(linhas, m);
      const antes = i > 0 ? totalNoMes(linhas, MESES[i - 1]) : undefined;
      const base = antes ? `${nomeDoMes(MESES[i - 1])}: ${formatCurrency(antes)}` : '';
      const pot = potencialNoMes(linhas, m);
      return `
      <tr class="no-hover">
        <td class="cell-strong">${escapeHtml(nomeDoMes(m))}</td>
        <td class="cell-strong valor-dinheiro">${formatCurrency(total)}</td>
        <td>${variacao(total, antes, base) || '<span class="cell-muted">—</span>'}</td>
        <td class="valor-dinheiro">${dinheiroOuTraco(pot)}${pot && total ? `<span class="cell-sub">${Math.round((pot / total) * 100)}% do mês</span>` : ''}</td>
      </tr>`;
    }).join('');
    return;
  }

  thead.innerHTML = '<tr><th>Data da cobrança</th><th>Nome</th><th>Tipo</th><th>Valor</th><th>Moeda</th><th>Categoria</th></tr>';
  const lista = linhas
    .filter(l => !cobradoEmOutroMes(l))
    .filter(l => casa(l.nome) || casa(l.categoria) || casa(TIPO[l.tipo]));
  if (!lista.length) {
    return renderEmpty(tbody, 6, 'Nenhum custo', termo ? 'Nada encontrado para essa busca.' : `Nenhum custo cobrado ${noPeriodoTexto()}.`);
  }

  tbody.innerHTML = lista.map((l, i) => {
    const [rotulo, classe] = STATUS[l.status] || STATUS.ativo;
    const cobradoEm = dataDaCobranca(l);
    // O que esse custo representou no período escolhido, rateado por dia.
    const original = originalNoPeriodo(l);
    const reais = valorNoPeriodo(l);
    const semCotacao = l.moeda !== 'BRL' && !COTACAO[l.moeda];
    return `
      <tr ${l.manual ? `data-manual="${i}"` : `data-integracao="${i}"`}>
        <td>${l.status !== 'ativo' ? `<span title="${escapeHtml(l.erro || '')}">${badge(rotulo, classe)}</span>` : cobradoEm ? escapeHtml(dataBr(cobradoEm)) : '<span class="cell-muted">—</span>'}</td>
        <td class="cell-strong">${escapeHtml(nomeDoCusto(l))}${origemDoNome(l) ? `<span class="cell-sub">${escapeHtml(origemDoNome(l))}</span>` : ''}</td>
        <td>${l.tipo ? badge(TIPO[l.tipo] || l.tipo) : '<span class="cell-muted">—</span>'}</td>
        <td class="valor-dinheiro">
          ${semCotacao ? formatarMoeda(original, l.moeda) : formatCurrency(reais)}
          ${l.moeda !== 'BRL' ? `<span class="cell-sub">${formatarMoeda(original, l.moeda)}</span>` : ''}
        </td>
        <td>${escapeHtml(l.moeda)}</td>
        <td>${l.categoria ? escapeHtml(l.categoria) : '<span class="cell-muted">—</span>'}</td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-manual]').forEach(tr => tr.addEventListener('click', () => {
    abrirDetalhe(lista[Number(tr.dataset.manual)]);
  }));
  tbody.querySelectorAll('[data-integracao]').forEach(tr => tr.addEventListener('click', () => {
    abrirDetalhe(lista[Number(tr.dataset.integracao)]);
  }));
}

/* ------------------------------------------------------- Custo manual */

/** 1234.5 → "1.234,50" (para o campo de valor). */
const valorNoCampo = v => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "1.234,50" → 1234.5 */
const lerValor = texto => Number(String(texto || '').replace(/\./g, '').replace(',', '.')) || 0;

/* Só lança custo novo: um custo já lançado não se edita, se remove e se
   lança de novo (ver detalheGenerico). */
function abrirFormulario() {
  const hoje = new Date().toISOString().slice(0, 10);

  Drawer.open({
    title: 'Adicionar custo',
    semLinha: true,
    body: `
      <form id="form-custo">
        <label class="field">
          <span class="field-label">Empresa</span>
          <select class="field-select" name="empresa_lista">
            <option value="" selected disabled>Selecione</option>
            ${EMPRESAS.map(e => `<option>${escapeHtml(e)}</option>`).join('')}
            <option value="__outro">Outro</option>
          </select>
        </label>
        <label class="field" id="campo-empresa-outra" hidden>
          <span class="field-label">Nome da empresa</span>
          <input class="field-input" name="empresa_outra" type="text" value="">
        </label>
        <label class="field">
          <span class="field-label">Descrição do custo</span>
          <input class="field-input" name="descricao" type="text" maxlength="200" required value="">
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Moeda</span>
            <select class="field-select" name="moeda">
              ${Object.entries(MOEDAS).map(([k, v]) => `<option value="${k}" ${k === 'BRL' ? 'selected' : ''}>${v}</option>`).join('')}
            </select>
          </label>
          <label class="field">
            <span class="field-label">Valor</span>
            <span class="campo-dinheiro">
              <span class="campo-dinheiro-simbolo" id="simbolo-valor">${SIMBOLO.BRL}</span>
              <input class="field-input" name="valor" type="text" inputmode="numeric" autocomplete="off" required placeholder="0,00" value="">
            </span>
          </label>
        </div>
        <label class="field">
          <span class="field-label">Categoria</span>
          <select class="field-select" name="categoria">
            <option value="" selected disabled>Selecione</option>
            ${Object.entries(GRUPOS_DE_CATEGORIA).map(([grupo, itens]) => `<optgroup label="${escapeHtml(grupo)}">${itens.map(c => `<option>${escapeHtml(c)}</option>`).join('')}</optgroup>`).join('')}
          </select>
        </label>
        <div class="field-row">
          <label class="field">
            <span class="field-label">Tipo de custo</span>
            <select class="field-select" name="tipo">
              <option value="recorrente" selected>Recorrente (mensal)</option>
              <option value="unico">Pagamento único</option>
            </select>
          </label>
          <label class="field">
            <span class="field-label" id="rotulo-data">Início da cobrança</span>
            <input class="field-input" name="data" type="date" value="${escapeHtml(hoje)}">
          </label>
        </div>
        <p class="field-hint" id="custo-conversao"></p>
      </form>`,
    footer: `

      <button type="button" class="btn-texto" id="btn-cancelar">Cancelar</button>
      <button type="button" class="btn btn-primary" id="btn-salvar">Adicionar</button>`
  });

  const form = document.getElementById('form-custo');
  const conversao = document.getElementById('custo-conversao');
  const atualizarConversao = () => {
    const valor = lerValor(form.valor.value);
    const moeda = form.moeda.value;
    document.getElementById('simbolo-valor').textContent = SIMBOLO[moeda] || moeda;
    conversao.textContent = moeda === 'BRL' || !valor ? ''
      : (COTACAO[moeda] ? `≈ ${formatCurrency(emReais(valor, moeda))} pela cotação de hoje` : 'Cotação indisponível agora');
  };
  form.empresa_lista.addEventListener('change', () => {
    const outro = form.empresa_lista.value === '__outro';
    document.getElementById('campo-empresa-outra').hidden = !outro;
    if (outro) form.empresa_outra.focus();
  });
  // Digita só números; as casas decimais e os pontos de milhar entram sozinhos (1.000,00).
  form.valor.addEventListener('input', () => {
    const digitos = form.valor.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
    form.valor.value = digitos ? valorNoCampo(Number(digitos) / 100) : '';
    atualizarConversao();
  });
  form.moeda.addEventListener('change', atualizarConversao);
  form.tipo.addEventListener('change', () => {
    document.getElementById('rotulo-data').textContent = form.tipo.value === 'unico' ? 'Data do pagamento' : 'Início da cobrança';
  });
  atualizarConversao();

  document.getElementById('btn-cancelar').addEventListener('click', () => Drawer.close());
  document.getElementById('btn-salvar').addEventListener('click', async () => {
    const d = Object.fromEntries(new FormData(form).entries());
    const empresa = d.empresa_lista === '__outro' ? (d.empresa_outra || '').trim() : (d.empresa_lista || '');
    if (!empresa) return toast(d.empresa_lista === '__outro' ? 'Escreva o nome da empresa' : 'Selecione a empresa');
    const descricao = (d.descricao || '').trim();
    if (!descricao) return toast('Descreva o custo');
    if (!String(d.valor || '').trim()) return toast('Informe o valor');
    if (!d.categoria) return toast('Escolha a categoria');

    const payload = {
      empresa,
      // A descrição é o que aparece na lista (nome) e fica guardada inteira.
      nome: descricao.slice(0, 120),
      descricao,
      valor: lerValor(d.valor),
      moeda: d.moeda,
      categoria: d.categoria,
      tipo: d.tipo,
      data: d.data || hoje
    };

    Drawer.setFooterBusy(true);
    const { data, error } = await supabaseClient.from('custos').insert(payload).select().single();
    Drawer.setFooterBusy(false);
    if (error) {
      if (/empresa|descricao/i.test(error.message)) return toast('Falta preparar o banco: rode a migration 095 no Supabase.');
      return toast(`Não foi possível salvar: ${error.message}`);
    }

    MANUAIS = [data, ...MANUAIS];
    Drawer.close();
    toast('Custo adicionado');
    renderTudo();
  });
}

/* ------------------------------------------------------------ Detalhe
   Clicar num serviço (Vercel, Supabase, Amazon) abre, dentro da própria
   página, de onde vem o custo, a fatura do ciclo, a previsão e o
   diagnóstico. */

const SECOES_PRINCIPAIS = ['#kpi-grid', '.custos-graficos', '#abas-custos', '.table-card'];

/** Esconde a tela de custos e põe o título com a seta de voltar. */
function abrirPainelDeDetalhe(titulo) {
  SECOES_PRINCIPAIS.forEach(sel => { document.querySelector(sel).hidden = true; });
  const acoes = document.getElementById('header-actions');
  if (acoes) acoes.hidden = true;

  const cabecalho = document.querySelector('.header-bar-titulo');
  if (cabecalho) {
    cabecalho.innerHTML = `
      <a class="header-bar-voltar" href="#" title="Voltar" aria-label="Voltar">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6l6 6" /></svg>
      </a>
      <h1>${escapeHtml(titulo)}</h1>`;
    cabecalho.querySelector('.header-bar-voltar').addEventListener('click', e => { e.preventDefault(); fecharDetalhe(); });
  }
}

function abrirDetalhe(l) {
  abrirPainelDeDetalhe(nomeDoCusto(l));

  const visao = document.getElementById('visao-custos');
  // Sem montador especifico (custo manual, ou fonte que o painel ainda nao
  // conhece) cai no detalhe generico: melhor mostrar o que se sabe do que
  // abrir uma tela em branco.
  const montar = { vercel: detalheVercel, supabase: detalheSupabase, aws: detalheAws }[l.fonte] || detalheGenerico;
  DIAGNOSTICO = null;
  // Pedido: o detalhe mostra só do que é feito o valor clicado, no período
  // escolhido lá em cima. Ciclo, previsão e mês a mês ficam de fora — para
  // ver mais, troca-se o período. O montador da fonte ainda roda, só para
  // preparar o Diagnóstico do botão no topo.
  const detalheDaFonte = montar(l);
  visao.innerHTML = l.status !== 'ativo' && !l.manual
    ? `<div class="card"><div class="card-body"><div class="empty-state"><strong>${l.status === 'erro' ? 'Não foi possível ler os custos' : 'Não conectado'}</strong><p>${escapeHtml(l.erro || 'Configure as chaves na Vercel (projeto love-platform).')}</p></div></div></div>`
    : cartaoDoPeriodo(l, { titulo: 'Onde foi gasto' }) + (l.manual ? detalheDaFonte : '');
  visao.hidden = false;

  document.getElementById('acoes-detalhe')?.remove();
  const botoes = [
    DIAGNOSTICO ? `
      <button type="button" class="btn btn-ghost" id="btn-diagnostico">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l3 8l4 -16l3 8h4" /></svg>
        <span>Diagnóstico</span>
      </button>` : '',
    l.manual ? `
      <button type="button" class="btn btn-ghost btn-remover-custo" id="btn-remover-detalhe">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12"/><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3"/></svg>
        <span>Remover</span>
      </button>` : ''
  ].filter(Boolean);

  if (botoes.length) {
    const acoesDetalhe = document.createElement('div');
    acoesDetalhe.className = 'admin-header-actions';
    acoesDetalhe.id = 'acoes-detalhe';
    acoesDetalhe.innerHTML = botoes.join('');
    document.querySelector('.admin-header-bar')?.appendChild(acoesDetalhe);
    acoesDetalhe.querySelector('#btn-diagnostico')?.addEventListener('click', () => abrirDiagnostico(nomeDoCusto(l)));
    acoesDetalhe.querySelector('#btn-remover-detalhe')?.addEventListener('click', () => removerCusto(l));
  }
  window.scrollTo(0, 0);
}

/** Nome de reserva: linha sem nome gravado não pode ficar muda na tabela. */
function nomeDoCusto(l) {
  const candidatos = [l.nome, l.bruto?.empresa, l.bruto?.descricao, l.categoria, l.fonte];
  const achado = candidatos.map(v => String(v || '').trim()).find(Boolean);
  if (!achado) return l.manual ? 'Lançamento sem nome' : 'Integração sem nome';
  // "vercel" (a fonte) vira "Vercel".
  return achado === l.fonte ? achado.charAt(0).toUpperCase() + achado.slice(1) : achado;
}

/* Quando o nome não veio preenchido, a linha diz de onde o custo saiu em vez
   de só mostrar "sem nome" e deixar a pergunta no ar: integração da API ou
   lançamento manual com o campo em branco são coisas bem diferentes. */
function origemDoNome(l) {
  if (String(l.nome || '').trim()) return '';
  if (!l.manual) return `Integração ${l.fonte || 'desconhecida'} · a API não mandou o nome`;
  return 'Lançado à mão, sem nome preenchido';
}

/* ---------------------------------------------------- Detalhe genérico

   Vale para o custo manual e para qualquer fonte que o painel ainda não
   saiba desenhar. Só leitura, como os que vêm de API: o que foi lançado
   não se corrige aqui, se remove e se lança de novo. */

function detalheGenerico(l) {
  const b = l.bruto || {};
  // O mesmo valor da lista: o do período escolhido. Antes aqui era o do mês
  // e o da lista era o do período — dois números para o mesmo custo.
  const valor = originalNoPeriodo(l);
  const emBRL = valorNoPeriodo(l);
  const [rotuloStatus, classeStatus] = STATUS[l.status] || STATUS.ativo;

  const cartao = cardDetalhe(l.manual ? 'Custo lançado à mão' : 'Custo', escapeHtml(b.descricao || l.detalhe || ''), `
    <div class="lista-dados">
      ${linhaDado('Nome', escapeHtml(nomeDoCusto(l)))}
      ${b.empresa ? linhaDado('Empresa', escapeHtml(b.empresa)) : ''}
      ${linhaDado('Categoria', escapeHtml(l.categoria || '—'))}
      ${linhaDado('Tipo', escapeHtml(TIPO[l.tipo] || l.tipo || '—'))}
      ${linhaDado('Origem', l.manual ? 'Lançado à mão no Admin' : `Integração <code class="dados-id">${escapeHtml(l.fonte || '?')}</code>`)}
      ${l.id ? linhaDado('ID', `<code class="dados-id">${escapeHtml(l.id)}</code>`) : ''}
      ${linhaDado(`Valor ${noPeriodoTexto()}`, l.moeda && l.moeda !== 'BRL'
        ? `${formatarMoeda(valor, l.moeda)} <span class="cell-muted">≈ ${formatCurrency(emBRL)}</span>`
        : formatCurrency(emBRL))}
      ${l.manual && b.valor != null ? linhaDado(l.tipo === 'unico' ? 'Valor lançado' : 'Valor por mês', formatarMoeda(b.valor, l.moeda)) : ''}
      ${linhaDado('Moeda', escapeHtml(l.moeda || 'BRL'))}
      ${b.data ? linhaDado(l.tipo === 'unico' ? 'Data do pagamento' : 'Começou em', escapeHtml(dataCurta(b.data))) : ''}
      ${linhaDado('Status', badge(rotuloStatus, classeStatus))}
    </div>`);

  const nota = l.manual
    ? 'Lançamento manual. Para corrigir um valor, remova e lance de novo — assim o histórico não muda sozinho por baixo dos relatórios já exportados.'
    : 'Este custo vem de uma integração: o valor é lido da fonte e não se edita nem se remove por aqui.';

  // cardDetalhe, e não cardDiagnostico: isto é uma observação, e acender o
  // botão "Diagnóstico" no cabeçalho por causa dela seria promessa falsa.
  return `<section class="custo-detalhe">${cartao}
    <div class="custo-detalhe-lado">${cardDetalhe('Como funciona', '', `<p class="custo-resumo">${escapeHtml(nota)}</p>`)}</div>
  </section>${historicoDoItem(l)}`;
}

async function removerCusto(l) {
  if (!l.manual || !l.id) return;
  if (!(await confirmar(`Remover "${nomeDoCusto(l)}" dos custos?`, { titulo: 'Remover custo', rotulo: 'Remover', perigo: true }))) return;
  const { error } = await supabaseClient.from('custos').delete().eq('id', l.id);
  if (error) return toast(`Não foi possível remover: ${error.message}`);
  MANUAIS = MANUAIS.filter(c => c.id !== l.id);
  fecharDetalhe();
  toast('Custo removido');
  renderTudo();
}

function fecharDetalhe() {
  document.getElementById('acoes-detalhe')?.remove();
  const visao = document.getElementById('visao-custos');
  visao.hidden = true;
  visao.innerHTML = '';
  SECOES_PRINCIPAIS.forEach(sel => { document.querySelector(sel).hidden = false; });
  const acoes = document.getElementById('header-actions');
  if (acoes) acoes.hidden = false;
  const cabecalho = document.querySelector('.header-bar-titulo');
  if (cabecalho) cabecalho.innerHTML = '<h1>Custos</h1>';
  renderGraficoMeses();
}

/* Pedaços do detalhe */

const usd = v => formatarMoeda(v, 'USD');
const comReais = v => `${usd(v)}${COTACAO.USD ? ` <span class="cell-muted">≈ ${formatCurrency(v * COTACAO.USD)}</span>` : ''}`;
const linhaDado = (rotulo, valor) => `<div class="dados-linha"><span class="rotulo">${rotulo}</span><span class="valor">${valor}</span></div>`;
const dataCurta = iso => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' }).replace('.', '');
const diasEntre = (de, ate) => Math.round((new Date(`${ate}T12:00:00`) - new Date(`${de}T12:00:00`)) / 86400000);

// Variacao contra o periodo anterior. Em custo e em uso, subir e ruim:
// alta em vermelho, queda em verde. `antes` indefinido = sem base de comparacao.
function variacao(agora, antes, rotulo = '', extra = '') {
  if (antes === undefined || antes === null) return '';
  const a = Number(agora) || 0;
  const b = Number(antes) || 0;
  const titulo = rotulo ? ` title="${escapeHtml(rotulo)}"` : '';
  const base = `custo-var${extra ? ` ${extra}` : ''}`;
  if (!b) return a ? `<span class="${base} is-novo"${titulo}>novo</span>` : '';
  const pct = ((a - b) / b) * 100;
  if (Math.abs(pct) < 1) return `<span class="${base}"${titulo}>estável</span>`;
  // Queda de 99,9% nao e "100%": so zera quando zerou de fato.
  const n = a > 0 && pct < 0 ? Math.min(Math.abs(pct), 99) : Math.abs(pct);
  const numero = n >= 10 ? Math.round(n).toLocaleString('pt-BR') : n.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  return `<span class="${base} ${pct > 0 ? 'is-alta' : 'is-queda'}"${titulo}>${pct > 0 ? '+' : '−'}${numero}%</span>`;
}

function cardDetalhe(titulo, sub, corpo) {
  return `<div class="card"><div class="card-head"><div><h2>${titulo}</h2>${sub ? `<p>${sub}</p>` : ''}</div></div><div class="card-body">${corpo}</div></div>`;
}

/* Diagnóstico: não fica mais na página. Guarda o texto e vira um botão no
   topo do detalhe, que abre em pop-up. */
let DIAGNOSTICO = null;
const SAUDE = { saudavel: ['Saudável', 'badge-success'], atencao: ['Atenção', 'badge-warning'], alto: ['Alto', 'badge-danger'] };

function cardDiagnostico(saude, resumo, dicas) {
  DIAGNOSTICO = { saude, resumo, dicas };
  return '';
}

function abrirDiagnostico(nome) {
  if (!DIAGNOSTICO) return;
  const { saude, resumo, dicas } = DIAGNOSTICO;
  const [rotulo, classe] = SAUDE[saude];
  Drawer.open({
    title: `Diagnóstico · ${nome}`,
    subtitleHtml: badge(rotulo, classe),
    semLinha: true,
    popup: true, // pedido: o diagnóstico abre em pop-up
    body: `
      <div class="custo-diagnostico">
        <p class="custo-resumo">${resumo}</p>
        ${dicas.length ? `<p class="custo-dicas-titulo">Como reduzir</p><ol class="custo-dicas">${dicas.map(d => `<li>${d}</li>`).join('')}</ol>` : ''}
      </div>`,
    footer: '<button type="button" class="btn-texto" id="btn-fechar-diagnostico">Fechar</button>'
  });
  document.getElementById('btn-fechar-diagnostico').addEventListener('click', () => Drawer.close());
}

function tabelaDetalhe(cabecalho, linhas, vazio = 'Nada cobrado ainda') {
  return `<div class="table-wrap"><table class="data"><thead><tr>${cabecalho.map(c => `<th>${escapeHtml(c)}</th>`).join('')}</tr></thead>
    <tbody>${linhas.length ? linhas.join('') : `<tr class="no-hover"><td colspan="${cabecalho.length}" class="cell-muted">${vazio}</td></tr>`}</tbody></table></div>`;
}

function historicoDoItem(l) {
  // Custo lançado em real não tem "Dólar": a coluna leva o nome da moeda do
  // próprio custo, e some quando ela já é o real.
  const moeda = l.moeda || 'BRL';
  const emReal = moeda === 'BRL';
  const naMoeda = v => formatarMoeda(v, moeda);

  const linhas = MESES.slice().reverse().filter(m => (l.meses?.[m] || 0) > 0).map(m => {
    const i = MESES.indexOf(m);
    const antes = i > 0 ? l.meses?.[MESES[i - 1]] : undefined;
    const base = antes ? `${nomeDoMes(MESES[i - 1])}: ${naMoeda(antes)}` : '';
    return `
    <tr class="no-hover"><td class="cell-strong">${escapeHtml(nomeDoMes(m))}</td><td class="valor-dinheiro">${naMoeda(l.meses[m])} ${variacao(l.meses[m], antes, base)}</td>${emReal ? '' : `<td class="valor-dinheiro">${formatCurrency(emReais(l.meses[m], moeda))}</td>`}</tr>`;
  });
  const sub = l.fonte === 'vercel'
    ? 'Retroativo de 12 meses, por mês do calendário: assinatura proporcional aos dias + cobrança extra. Meses sem cobrança ficam de fora.'
    : 'Retroativo dos últimos 12 meses (meses sem cobrança ficam de fora)';
  const NOME_MOEDA = { USD: 'Dólar', EUR: 'Euro', BRL: 'Real' };
  const cabecalho = emReal
    ? ['Mês', 'Valor']
    : ['Mês', NOME_MOEDA[moeda] || moeda, 'Real (cotação de hoje)'];
  return cardDetalhe('Mês a mês', sub,
    tabelaDetalhe(cabecalho, linhas, 'Nenhuma cobrança nos últimos 12 meses'));
}

const NOME_SERVICO_VERCEL = {
  'Build CPU Minutes': 'Tempo de máquina montando o site a cada publicação',
  'Deployment Storage': 'Armazenamento das versões publicadas',
  'Function Storage': 'Armazenamento das funções /api',
  'Fluid Active CPU': 'Processamento das funções /api',
  'Observability Events': 'Eventos de monitoramento (logs)',
  'Fast Data Transfer': 'Tráfego entregue aos visitantes',
  'Function Invocations': 'Chamadas às funções /api',
  'Fluid Provisioned Memory': 'Memória das funções /api',
  'Fast Origin Transfer': 'Tráfego entre a CDN e as funções',
  'CDN Requests': 'Requisições na CDN'
};

const UNIDADE = { minute: 'h de CPU', gigabyte: 'GB', 'gigabyte-hour': 'GB-hora', hour: 'horas', events: 'eventos', invocations: 'chamadas', requests: 'requisições' };
// Armazenamento vem um registro por dia: a soma é GB-dia.
const unidadeDe = sv => (/storage/i.test(sv.servico) && /^gigabyte$/i.test(sv.unidade) ? 'GB-dia' : UNIDADE[String(sv.unidade || '').toLowerCase()] || sv.unidade);
const formatarUso = (q, u) => q ? `${(q >= 10 ? Math.round(q) : Math.round(q * 100) / 100).toLocaleString('pt-BR')} ${u || ''}`.trim() : '—';
// A Vercel reporta build em minutos de CPU; o painel mostra em horas.
const emMinutos = sv => /^minute$/i.test(String(sv.unidade || ''));
const horas = m => (m >= 600 ? Math.round(m / 60) : Math.round(m / 6) / 10).toLocaleString('pt-BR');
const usoDoServico = sv => (emMinutos(sv) && sv.uso ? `${horas(sv.uso)} ${unidadeDe(sv)}` : formatarUso(sv.uso, unidadeDe(sv)));

function detalheVercel(l) {
  const c = l.ciclo;
  if (!c) return historicoDoItem(l);
  const hoje = new Date().toISOString().slice(0, 10);
  const ultimoDia = new Date(new Date(`${c.fim}T12:00:00`).getTime() - 86400000).toISOString().slice(0, 10);
  const faltam = Math.max(0, diasEntre(hoje, ultimoDia));

  // Previsão: média dos últimos 7 dias com dados, até o fim do ciclo.
  const dias = Object.keys(c.dias || {}).sort();
  const ultimos = dias.slice(-7);
  const mediaDia = ultimos.length ? ultimos.reduce((s, d) => s + c.dias[d], 0) / ultimos.length : 0;
  const diasSemDado = Math.max(0, diasEntre(c.dados_ate, c.fim) - 1);
  const consumoPrevisto = c.consumo + mediaDia * diasSemDado;
  const extraPrevisto = Math.max(0, consumoPrevisto - c.credito);
  const faturaPrevista = c.assinatura + extraPrevisto;

  // Quando nao ha periodo anterior na base da Vercel, a tela diz isso em vez
  // de ficar sem variacao nenhuma e parecer defeito.
  const baseAnterior = c.anterior
    ? `Mesmos ${c.anterior.dias} dias do ${c.anterior.rotulo}: ${usd(c.anterior.consumo)}`
    : '';
  const comparacao = c.anterior
    ? `Variação sobre os mesmos ${c.anterior.dias} dias do ${c.anterior.rotulo}`
    : `Sem período anterior para comparar${c.primeiro_dia ? `: a cobrança da Vercel começa em ${dataCurta(c.primeiro_dia)}` : ''}`;

  const fatura = cardDetalhe('Fatura do ciclo', `${dataCurta(c.inicio)} a ${dataCurta(ultimoDia)} · faltam ${faltam} dias`, `
    <div class="lista-dados">
      ${linhaDado('Assinatura (plano Pro)', `${comReais(c.assinatura)} por mês`)}
      ${linhaDado('Crédito de consumo incluso no plano', usd(c.credito))}
      ${linhaDado('Consumo no ciclo (antes do crédito)', `${comReais(c.consumo)} ${variacao(c.consumo, c.anterior?.consumo, baseAnterior)}`)}
      ${linhaDado('Crédito usado', `${usd(Math.min(c.consumo, c.credito))} de ${usd(c.credito)}`)}
      ${linhaDado('Cobrança extra (além do crédito)', comReais(c.extra))}
      ${linhaDado('<strong>Fatura até agora</strong>', `<strong>${comReais(c.total)}</strong>`)}
    </div>`);

  const previsao = cardDetalhe('Previsão até o fim do ciclo', `Pela média dos últimos ${ultimos.length} dias`, `
    <div class="lista-dados">
      ${linhaDado('Consumo médio por dia', usd(mediaDia))}
      ${linhaDado('Consumo previsto no ciclo', usd(consumoPrevisto))}
      ${linhaDado('Cobrança extra prevista', usd(extraPrevisto))}
      ${linhaDado('<strong>Fatura prevista</strong>', `<strong>${comReais(faturaPrevista)}</strong>`)}
    </div>`);

  // Diagnóstico
  const maior = c.servicos[0];
  const fatia = maior && c.consumo ? maior.consumo / c.consumo : 0;
  const saude = faturaPrevista <= c.assinatura * 1.1 ? 'saudavel' : (faturaPrevista <= c.assinatura * 2 ? 'atencao' : 'alto');
  let resumo;
  let dicas = [];
  if (maior?.servico === 'Build CPU Minutes' && fatia > 0.5) {
    const minutos = c.projetos.reduce((s, p) => s + p.minutos_build, 0);
    resumo = `${Math.round(fatia * 100)}% do consumo é <strong>build</strong>: o tempo de máquina que a Vercel gasta montando o site a cada publicação de código (${horas(minutos)} horas de CPU neste ciclo). O site no ar (visitas, funções, tráfego) custa centavos. `
      + 'Não é um custo de uso dos clientes, e sim da configuração dos builds: cada envio de código ao GitHub monta os 3 projetos (love-platform, b2b-platform e admin-platform) numa máquina "Elastic", que chega a 30 processadores, e sem fila.';
    dicas = [
      'Em cada projeto da Vercel, <strong>Settings → Build and Deployment → Build Machine</strong>: trocar de Elastic para <strong>Basic</strong> (2 processadores). O site é estático + funções, não precisa de máquina grande.',
      'Na mesma tela, <strong>On-Demand Concurrent Builds</strong>: trocar "Run all builds immediately" por <strong>Disable</strong>. Os builds entram em fila em vez de ganharem máquina extra.',
      'Em b2b-platform e admin-platform, ligar <strong>Skip deployments when there are no changes to the root directory</strong>: o projeto só monta quando a pasta dele mudou.',
      'Juntar mudanças pequenas num envio só, em vez de publicar cada ajuste separado.'
    ];
  } else if (maior) {
    resumo = `O maior custo é ${escapeHtml(NOME_SERVICO_VERCEL[maior.servico] || maior.servico)} (${Math.round(fatia * 100)}% do consumo).`;
  } else {
    resumo = 'Só a assinatura do plano neste ciclo.';
  }
  if (saude === 'saudavel') resumo += ' O consumo cabe no crédito do plano: a fatura fica no valor da assinatura.';
  else resumo += ` No ritmo atual, a fatura deve fechar em ${usd(faturaPrevista)}, ${saude === 'alto' ? 'mais que o dobro' : 'acima'} da assinatura de ${usd(c.assinatura)}.`;

  const servicos = c.servicos.map(sv => `
    <tr class="no-hover">
      <td><span class="cell-strong">${escapeHtml(sv.servico)}</span><span class="cell-sub">${escapeHtml(NOME_SERVICO_VERCEL[sv.servico] || '')}</span></td>
      <td>${escapeHtml(usoDoServico(sv))} ${variacao(sv.uso, sv.uso_antes, sv.uso_antes === undefined ? '' : `Antes: ${usoDoServico({ ...sv, uso: sv.uso_antes })}`)}</td>
      <td class="valor-dinheiro">${usd(sv.consumo)} ${variacao(sv.consumo, sv.consumo_antes, sv.consumo_antes === undefined ? '' : `Antes: ${usd(sv.consumo_antes)}`)}</td>
      <td class="valor-dinheiro">${usd(sv.cobrado)}</td>
    </tr>`);
  const projetos = c.projetos.map(p => `
    <tr class="no-hover">
      <td class="cell-strong">${escapeHtml(p.projeto)}</td>
      <td>${p.minutos_build ? `${horas(p.minutos_build)} h de CPU` : '—'} ${variacao(p.minutos_build, p.minutos_build_antes, p.minutos_build_antes === undefined ? '' : `Antes: ${horas(p.minutos_build_antes)} h de CPU`)}</td>
      <td class="valor-dinheiro">${usd(p.consumo)} ${variacao(p.consumo, p.consumo_antes, p.consumo_antes === undefined ? '' : `Antes: ${usd(p.consumo_antes)}`)}</td>
    </tr>`);

  return `
    <section class="custo-detalhe">
      ${fatura}
      <div class="custo-detalhe-lado">${cardDiagnostico(saude, resumo, dicas)}${previsao}</div>
    </section>
    ${cardDetalhe('Origem do custo', comparacao,
      tabelaDetalhe(['Serviço', 'Uso', 'Consumo', 'Cobrado'], servicos))}
    ${cardDetalhe('Por projeto', `Quanto cada site consumiu neste ciclo · ${comparacao}`, tabelaDetalhe(['Projeto', 'Build', 'Consumo'], projetos))}
    ${historicoDoItem(l)}`;
}

function detalheSupabase(l) {
  const valor = l.meses?.[mesAtual()] || 0;
  const antes = l.meses?.[mesPassado()];
  const gratis = valor === 0;
  const plano = cardDetalhe('Assinatura', escapeHtml(l.detalhe || ''), `
    <div class="lista-dados">
      ${linhaDado('Plano', gratis ? 'Free (gratuito)' : escapeHtml(l.detalhe || 'Pago'))}
      ${linhaDado('Valor por mês', `${comReais(valor)} ${variacao(valor, antes, antes ? `${nomeDoMes(mesPassado())}: ${usd(antes)}` : '')}`)}
      ${linhaDado('Banco de dados', gratis ? 'até 500 MB' : 'até 8 GB inclusos')}
      ${linhaDado('Arquivos (Storage)', gratis ? 'até 1 GB' : 'até 100 GB inclusos')}
      ${linhaDado('Usuários ativos por mês', gratis ? 'até 50 mil' : 'até 100 mil inclusos')}
      ${linhaDado('Backup automático', gratis ? 'Não tem' : 'Diário, 7 dias')}
    </div>`);
  const diag = gratis
    ? cardDiagnostico('saudavel', 'Custo zero. O plano gratuito atende enquanto o banco ficar abaixo de 500 MB e os arquivos abaixo de 1 GB. O ponto fraco é não ter <strong>backup automático</strong>: se algo for apagado por engano, não há como voltar.',
      ['Acompanhar o tamanho em <strong>Supabase → Settings → Usage</strong>; perto de 80% do limite, é hora do Pro (US$ 25/mês).', 'Antes de ter clientes pagantes, considerar o Pro só pelo backup diário.'])
    : cardDiagnostico('saudavel', 'Valor fixo do plano, sem cobrança por uso além dos limites inclusos.', []);
  return `<section class="custo-detalhe">${plano}<div class="custo-detalhe-lado">${diag}</div></section>${historicoDoItem(l)}`;
}

function detalheAws(l) {
  const atual = l.meses?.[mesAtual()] || 0;
  const hoje = new Date();
  const diasNoMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 0).getDate();
  const previsto = hoje.getDate() > 1 ? (atual / (hoje.getDate() - 1)) * diasNoMes : atual;
  // O mes corrente esta pela metade; a comparacao usa o mes fechado anterior
  // na mesma fracao de dias, senao a queda apareceria sempre.
  const fechadoAntes = l.meses?.[mesPassado()];
  const fracao = hoje.getDate() > 1 ? (hoje.getDate() - 1) / diasNoMes : 1;
  const mesmoTrechoAntes = fechadoAntes === undefined ? undefined : fechadoAntes * fracao;
  const baseAws = fechadoAntes
    ? `Mesma fração de dias de ${nomeDoMes(mesPassado())}: ${usd(mesmoTrechoAntes)}`
    : '';
  // Variacao de cada servico contra o mesmo servico no mes anterior.
  const porMesServico = {};
  (l.servicos || []).forEach(sv => { porMesServico[`${sv.mes}|${sv.servico}`] = sv.valor; });
  const mesAnteriorDe = mes => {
    const i = MESES.indexOf(mes);
    return i > 0 ? MESES[i - 1] : null;
  };
  const servicos = (l.servicos || []).slice().sort((a, b) => b.mes.localeCompare(a.mes) || b.valor - a.valor).map(sv => {
    const mesAntes = mesAnteriorDe(sv.mes);
    const valorAntes = mesAntes ? (porMesServico[`${mesAntes}|${sv.servico}`] || 0) : undefined;
    const base = mesAntes ? `${nomeDoMes(mesAntes)}: ${usd(valorAntes)}` : '';
    return `
    <tr class="no-hover"><td>${escapeHtml(nomeDoMes(sv.mes))}</td><td class="cell-strong">${escapeHtml(sv.servico)}</td><td class="valor-dinheiro">${usd(sv.valor)} ${variacao(sv.valor, valorAntes, base)}</td></tr>`;
  });
  const resumo = cardDetalhe('Fatura do mês', escapeHtml(nomeDoMes(mesAtual())), `
    <div class="lista-dados">
      ${linhaDado('Assinatura', 'Não tem (paga só o que usa)')}
      ${linhaDado('Consumo no mês', `${comReais(atual)} ${variacao(atual, mesmoTrechoAntes, baseAws)}`)}
      ${linhaDado('Previsão para o mês', comReais(previsto))}
      ${linhaDado('Preço do e-mail (SES)', 'US$ 0,10 a cada mil e-mails')}
    </div>`);
  const diag = cardDiagnostico(previsto < 5 ? 'saudavel' : (previsto < 20 ? 'atencao' : 'alto'),
    previsto < 5
      ? 'Custo baixo e proporcional ao uso: a Amazon cobra por e-mail enviado, sem mensalidade. Mesmo 10 mil e-mails num mês custam cerca de US$ 1.'
      : 'O consumo subiu mais que o normal para e-mails. Veja em "Origem do custo" qual serviço puxou o valor.',
    previsto < 5 ? [] : ['Conferir em E-mails quantos disparos saíram no mês.', 'Verificar se algum serviço da AWS ficou ligado sem uso.']);
  return `<section class="custo-detalhe">${resumo}<div class="custo-detalhe-lado">${diag}</div></section>
    ${cardDetalhe('Origem do custo', 'Variação de cada serviço sobre o mês anterior', tabelaDetalhe(['Mês', 'Serviço', 'Valor'], servicos, 'Nenhuma cobrança da AWS ainda'))}`;
}
