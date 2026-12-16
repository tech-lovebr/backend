/* ==========================================================================
   LOVE ADMIN — Settings · E-mails
   Métricas do Amazon SES a partir do livro-razão (email_envios), que as
   funções da Vercel preenchem no envio e a /api/ses-eventos atualiza com os
   eventos da AWS (entregue, bounce, denúncia, abertura, clique). A conexão,
   a conta do SES, o custo e o envio passam pela /api/emails.
   ========================================================================== */

const API_EMAILS = 'https://love.com.br/api/emails';

const STATUS_EMAIL = {
  entregue: ['Entregue', 'badge-success'],
  enviado: ['Enviado', 'badge-info'],
  atrasado: ['Atrasado', 'badge-warning'],
  bounce: ['Bounce', 'badge-danger'],
  denuncia: ['Denúncia', 'badge-danger'],
  rejeitado: ['Rejeitado', 'badge-danger'],
  falhou: ['Falhou', 'badge-danger']
};
const FALHAS = ['bounce', 'denuncia', 'rejeitado', 'falhou'];
const CATEGORIAS_EMAIL = ['Comunicados', 'Novidades', 'Marketing', 'Sistema', 'Atendimento', 'Autenticação', 'Segurança e senha'];
const CORES_EMAIL = { disparados: '#E4E4E7', entregues: '#1baf7a', bounces: '#eb6834' };

// Templates que o sistema envia sozinho (o servidor acha a linha pelo nome:
// não dá para renomear nem remover). Variáveis trocadas no envio.
const AUTOMATICOS = {
  'Lembrete: finalize o seu evento': {
    quando: 'Enviado sozinho 1 dia e 3 dias depois do cadastro para quem ainda não publicou o evento. Use {{nome}} para o primeiro nome e {{link}} no link do botão (leva para o evento ou para criar um). O link de descadastro entra sozinho no fim.',
    exemplo: { nome: 'Maria', link: 'https://love.com.br/' }
  },
  'Prospecção: convite para fornecedor': {
    quando: 'Enviado em CRM › Prospect Engine, no botão de e-mail de cada prospect. {{nome}} é o nome da empresa e {{link}} leva ao cadastro no Hub já preenchido. O link de descadastro entra sozinho no fim.',
    exemplo: { nome: 'Buffet Alvorada', link: 'https://hub.love.com.br/signup' }
  },
  'Prospecção: mensagem do WhatsApp': {
    quando: 'Texto que a Engine coloca no WhatsApp ao clicar no botão de WhatsApp do lead (sai como texto simples, sem formatação). {{nome}} é o nome da empresa e {{link}} o cadastro no Hub.',
    exemplo: { nome: 'Buffet Alvorada', link: 'https://hub.love.com.br/signup' }
  }
};
const trocarVariaveis = (texto, ex) => String(texto || '')
  .replace(/\{\{\s*nome\s*\}\}/gi, ex.nome).replace(/\{\{\s*link\s*\}\}/gi, ex.link);

let DIAS = 7;
let ENVIOS = [];
let TEMPLATES = [];
let SITUACAO = null;

document.addEventListener('DOMContentLoaded', async () => {
  if (!(await window.adminReady)) return;

  montarPeriodo();
  addHeaderAction('Escrever e-mail', () => abrirEscrever(), {
    principal: true,
    icone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M7 7h-1a2 2 0 0 0 -2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2 -2v-1" /><path d="M20.385 6.585a2.1 2.1 0 0 0 -2.97 -2.97l-8.415 8.385v3h3l8.385 -8.415z" /><path d="M16 5l3 3" /></svg>'
  });

  const novoTemplate = document.createElement('button');
  novoTemplate.type = 'button';
  novoTemplate.className = 'btn btn-ghost';
  novoTemplate.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5l0 14" /><path d="M5 12l14 0" /></svg><span>Novo template</span>';
  novoTemplate.addEventListener('click', () => abrirTemplate());
  document.querySelector('#aba-templates .table-toolbar-dir').appendChild(novoTemplate);

  document.querySelectorAll('#abas-emails [data-aba]').forEach(aba => aba.addEventListener('click', () => {
    document.querySelectorAll('#abas-emails [data-aba]').forEach(a => a.classList.toggle('is-active', a === aba));
    ABA_ATUAL = aba.dataset.aba;
    document.getElementById('aba-metricas').hidden = aba.dataset.aba !== 'metricas';
    document.getElementById('aba-templates').hidden = aba.dataset.aba !== 'templates';
    document.getElementById('aba-layout').hidden = aba.dataset.aba !== 'layout';
    if (aba.dataset.aba === 'layout') atualizarPreviaLayout();
    document.querySelector('.periodo-segmentado')?.toggleAttribute('hidden', aba.dataset.aba !== 'metricas');
  }));
  document.getElementById('busca').addEventListener('input', renderEnvios);
  document.getElementById('filtro-status').addEventListener('change', renderEnvios);
  document.getElementById('busca-templates').addEventListener('input', renderTemplates);

  await Promise.all([carregarEnvios(), carregarSituacao(), carregarTemplates(), carregarLayout()]);
});

/* ------------------------------------------------------------ Período */

function montarPeriodo() {
  const host = document.getElementById('header-actions');
  const grupo = document.createElement('div');
  grupo.className = 'periodo-segmentado';
  grupo.innerHTML = [7, 30, 90].map(d => `<button type="button" data-dias="${d}" class="${d === DIAS ? 'is-active' : ''}">${d} dias</button>`).join('');
  grupo.addEventListener('click', async (e) => {
    const botao = e.target.closest('[data-dias]');
    if (!botao || Number(botao.dataset.dias) === DIAS) return;
    DIAS = Number(botao.dataset.dias);
    grupo.querySelectorAll('[data-dias]').forEach(b => b.classList.toggle('is-active', b === botao));
    await Promise.all([carregarEnvios(), carregarSituacao()]);
  });
  host.prepend(grupo);
}

/* ------------------------------------------------------------ Dados */

async function chamarApi(metodo, corpo, consulta = '') {
  const { data: { session } } = await supabaseClient.auth.getSession();
  const r = await fetch(`${API_EMAILS}${consulta}`, {
    method: metodo,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session?.access_token || ''}` },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(metodo === 'GET' ? 25000 : 60000)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
}

function inicioDoPeriodo() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (DIAS - 1));
  return d;
}

async function carregarEnvios() {
  renderLoading(document.getElementById('tbody-envios'), 7);
  const r = await safeSelect('email_envios', '*', q => q
    .gte('created_at', inicioDoPeriodo().toISOString())
    .order('created_at', { ascending: false })
    .limit(5000));
  if (r.error) {
    ENVIOS = [];
    renderEmpty(document.getElementById('tbody-envios'), 7, 'Banco ainda não está preparado',
      'Rode supabase/migrations/091_emails_e_moeda_dos_planos.sql no SQL Editor do Supabase.');
  } else {
    ENVIOS = r.data;
    renderEnvios();
  }
  renderKpis();
  renderGraficoDias();
  renderCategorias();
}

async function carregarSituacao() {
  // O quadro aparece na hora; a consulta à AWS completa depois.
  if (!SITUACAO) { SITUACAO = { verificando: true }; renderConexao(); }
  try {
    SITUACAO = await chamarApi('GET', null, `?dias=${DIAS}`);
  } catch (e) {
    SITUACAO = { erroApi: e.name === 'TimeoutError' ? 'A AWS demorou para responder' : e.message };
  }
  renderConexao();
  renderKpis();
}

async function carregarTemplates() {
  const r = await safeSelect('email_templates', '*', q => q.order('updated_at', { ascending: false }));
  TEMPLATES = r.error ? [] : r.data;
  renderTemplates();
}

/* ------------------------------------------------------------ Conexão */

function renderConexao() {
  const host = document.getElementById('conexao-ses');
  const s = SITUACAO || {};
  let html = '';

  if (s.verificando) {
    html = `<div class="conexao-texto"><strong>Amazon SES</strong>
      <p>Verificando a conexão com a sua conta AWS...</p><ul class="conexao-lista" id="conexao-passos"></ul></div>
      <button type="button" class="btn btn-primary" id="btn-conectar-ses">Conectar Amazon SES</button>`;
  } else if (s.erroApi) {
    html = `<div class="conexao-texto"><strong>Não foi possível falar com a função de e-mails</strong>
      <p>${escapeHtml(s.erroApi)}. Você ainda pode tentar conectar.</p><ul class="conexao-lista" id="conexao-passos"></ul></div>
      <button type="button" class="btn btn-primary" id="btn-conectar-ses">Conectar Amazon SES</button>`;
  } else if (!s.configurado) {
    html = `<div class="conexao-texto"><strong>Amazon SES sem chaves</strong>
      <p>Coloque AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY e EMAIL_FROM nas variáveis da Vercel.</p></div>`;
  } else if (!s.conectado) {
    const itens = [
      ['Conjunto de configuração "love-eventos"', s.eventos?.conjunto],
      ['Eventos publicados no SNS', s.eventos?.destino],
      ['Inscrição da Love confirmada', s.eventos?.inscricao === 'confirmada'],
      [`Eventos ligados a todo e-mail de ${s.dominio || 'love.com.br'}`, s.identidade?.conjunto === 'love-eventos']
    ];
    html = `
      <div class="conexao-texto">
        <strong>Conecte os eventos do Amazon SES</strong>
        <p>Sem isso, os disparos aparecem como Enviado, mas entregas, bounces, denúncias e aberturas não chegam. A Love cria a ligação na sua conta AWS sozinha.</p>
        <ul class="conexao-lista">${itens.map(([t, ok]) => `<li class="${ok ? 'is-ok' : ''}">${ok ? '✓' : '·'} ${escapeHtml(t)}</li>`).join('')}</ul>
        <ul class="conexao-lista" id="conexao-passos"></ul>
      </div>
      <button type="button" class="btn btn-primary" id="btn-conectar-ses">Conectar Amazon SES</button>`;
  } else if (s.conta && !s.conta.producao) {
    html = `<div class="conexao-texto"><strong>Conta do SES em sandbox</strong>
      <p>Só sai e-mail para endereços verificados no SES. Peça o acesso de produção no console da AWS (SES → Account dashboard → Request production access).</p></div>`;
  }

  host.hidden = !html;
  host.innerHTML = html;
  document.getElementById('btn-conectar-ses')?.addEventListener('click', conectarSes);
}

async function conectarSes() {
  const botao = document.getElementById('btn-conectar-ses');
  const lista = document.getElementById('conexao-passos');
  botao.disabled = true;
  botao.textContent = 'Conectando...';
  try {
    const r = await chamarApi('POST', { acao: 'conectar' });
    lista.innerHTML = r.passos.map(p => `
      <li class="${p.ok ? 'is-ok' : 'is-erro'}">${p.ok ? '✓' : '×'} ${escapeHtml(p.nome)}${p.detalhe ? ` <span>${escapeHtml(p.detalhe)}</span>` : ''}</li>`).join('');
    if (r.ok) {
      toast('Amazon SES conectado');
      setTimeout(carregarSituacao, 4000);
    } else {
      toast('Algum passo falhou. Veja o motivo na lista.');
    }
  } catch (e) {
    toast(e.message);
  }
  botao.disabled = false;
  botao.textContent = 'Conectar Amazon SES';
}

/* ------------------------------------------------------------ Métricas */

function renderKpis() {
  const total = ENVIOS.length;
  const entregues = ENVIOS.filter(e => e.status === 'entregue').length;
  const bounces = ENVIOS.filter(e => e.status === 'bounce').length;
  const denuncias = ENVIOS.filter(e => e.status === 'denuncia').length;
  const falhas = ENVIOS.filter(e => FALHAS.includes(e.status)).length;
  const aguardando = ENVIOS.filter(e => e.status === 'enviado' || e.status === 'atrasado').length;
  const finalizados = total - aguardando;
  const taxa = finalizados ? (entregues / finalizados) * 100 : null;
  const abertos = ENVIOS.filter(e => e.aberto_em).length;

  const reputacao = SITUACAO?.conta?.reputacao;
  const textoReputacao = reputacao === 'HEALTHY' ? 'Reputação saudável no SES'
    : reputacao === 'PROBATION' ? 'Conta em observação no SES'
      : reputacao === 'SHUTDOWN' ? 'Envio suspenso pelo SES'
        : `${formatNumber(abertos)} aberturas`;

  const custo = SITUACAO?.custo;
  const valorCusto = custo && !custo.erro
    ? (custo.brl != null ? formatCurrency(custo.brl) : `US$ ${custo.usd.toFixed(4)}`)
    : '—';
  const subCusto = custo?.erro ? (/not enabled/i.test(custo.erro) ? 'Cost Explorer ainda não ativado na AWS' : /not authorized|AccessDenied/i.test(custo.erro) ? 'Sem permissão ce:GetCostAndUsage' : 'Custo indisponível agora')
    : custo ? `US$ ${Number(custo.usd || 0).toFixed(4)} na AWS SES` : 'Carregando...';

  const tile = (label, value, sub) => `
    <div class="kpi"><p class="kpi-label">${label}</p><p class="kpi-value">${value}</p><p class="kpi-sub">${sub}</p></div>`;

  document.getElementById('kpi-grid').innerHTML = [
    tile('Total de disparos', formatNumber(total), `${formatNumber(entregues)} entregues com sucesso`),
    tile('Entregabilidade', taxa == null ? '—' : `${taxa.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`, textoReputacao),
    tile('Bounces / falhas', formatNumber(falhas), `${formatNumber(bounces)} bounces · ${formatNumber(denuncias)} denúncias`),
    tile('Custo acumulado', valorCusto, subCusto)
  ].join('');
}

function diasDoPeriodo() {
  const inicio = inicioDoPeriodo();
  return Array.from({ length: DIAS }, (_, i) => {
    const d = new Date(inicio);
    d.setDate(d.getDate() + i);
    return d;
  });
}

const chaveDoDia = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function renderGraficoDias() {
  const host = document.getElementById('grafico-dias');
  const dias = diasDoPeriodo();
  const porDia = new Map(dias.map(d => [chaveDoDia(d), { disparados: 0, entregues: 0, bounces: 0 }]));
  ENVIOS.forEach(e => {
    const b = porDia.get(chaveDoDia(new Date(e.created_at)));
    if (!b) return;
    b.disparados += 1;
    if (e.status === 'entregue') b.entregues += 1;
    if (FALHAS.includes(e.status)) b.bounces += 1;
  });
  const serie = dias.map(d => ({ dia: d, ...porDia.get(chaveDoDia(d)) }));

  const largura = Math.max(host.clientWidth || 560, 280);
  const altura = 240;
  const m = { esq: 36, dir: 8, topo: 10, base: 26 };
  const w = largura - m.esq - m.dir;
  const h = altura - m.topo - m.base;
  const maximo = Math.max(4, ...serie.map(s => s.disparados));
  const teto = Math.ceil(maximo / 4) * 4;
  const y = v => m.topo + h - (v / teto) * h;
  const grupo = w / serie.length;
  const barra = Math.max(2, Math.min(18, (grupo - 6) / 3));
  const passoRotulo = Math.ceil(serie.length / 10);

  const grade = [0, .25, .5, .75, 1].map(f => Math.round(f * teto)).map(v => `
    <line x1="${m.esq}" x2="${largura - m.dir}" y1="${y(v)}" y2="${y(v)}" class="custos-grade" />
    <text x="${m.esq - 8}" y="${y(v) + 4}" text-anchor="end" class="custos-eixo">${v}</text>`).join('');

  const barras = serie.map((s, i) => {
    const centro = m.esq + grupo * i + grupo / 2;
    const rect = (v, k, dx) => v ? `<rect x="${centro + dx}" y="${y(v)}" width="${barra}" height="${y(0) - y(v)}" rx="2" fill="${CORES_EMAIL[k]}"><title>${s.dia.toLocaleDateString('pt-BR')}: ${v} ${k}</title></rect>` : '';
    return `
      ${rect(s.disparados, 'disparados', -barra * 1.5 - 1)}
      ${rect(s.entregues, 'entregues', -barra / 2)}
      ${rect(s.bounces, 'bounces', barra / 2 + 1)}
      ${i % passoRotulo === 0 ? `<text x="${centro}" y="${altura - 6}" text-anchor="middle" class="custos-eixo">${s.dia.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</text>` : ''}`;
  }).join('');

  host.innerHTML = `
    <svg width="${largura}" height="${altura}" role="img" aria-label="Volume e entregas diárias">${grade}${barras}</svg>
    <ul class="grafico-legenda">
      <li><span style="background:${CORES_EMAIL.disparados}"></span>Disparados</li>
      <li><span style="background:${CORES_EMAIL.entregues}"></span>Entregues</li>
      <li><span style="background:${CORES_EMAIL.bounces}"></span>Bounces e falhas</li>
    </ul>`;
}

function renderCategorias() {
  const host = document.getElementById('grafico-categorias');
  const total = ENVIOS.length;
  const mapa = new Map();
  ENVIOS.forEach(e => mapa.set(e.categoria || 'Sistema', (mapa.get(e.categoria || 'Sistema') || 0) + 1));
  const linhas = [...mapa.entries()].sort((a, b) => b[1] - a[1]);

  host.innerHTML = `
    ${linhas.length ? `<ul class="categorias-barras">
      ${linhas.map(([nome, qtd]) => {
        const pct = Math.round((qtd / total) * 100);
        return `<li>
          <div class="categorias-linha"><span>${escapeHtml(nome)}</span><strong>${pct}% (${formatNumber(qtd)})</strong></div>
          <div class="categorias-trilho"><span style="width:${Math.max(pct, 1)}%"></span></div>
        </li>`;
      }).join('')}
    </ul>` : '<div class="empty-state"><strong>Nenhum disparo no período</strong><p>Os envios aparecem aqui assim que saírem pelo SES.</p></div>'}
    <div class="categorias-provedor"><span>Provedor principal</span><strong>Amazon SES</strong></div>`;
}

/* ------------------------------------------------------------ Registro */

function latencia(ms) {
  if (ms == null) return '—';
  return ms >= 1000 ? `${(ms / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}s` : `${ms}ms`;
}

function renderEnvios() {
  const tbody = document.getElementById('tbody-envios');
  const termo = document.getElementById('busca').value.trim().toLowerCase();
  const status = document.getElementById('filtro-status').value;
  const lista = ENVIOS.filter(e => (!status || e.status === status)
    && (!termo || [e.destinatario, e.assunto, e.template, e.remetente].some(v => String(v || '').toLowerCase().includes(termo))));

  if (!lista.length) {
    renderEmpty(tbody, 7, 'Nenhum disparo', ENVIOS.length ? 'Nada encontrado para esse filtro.' : 'Nenhum e-mail saiu pelo SES neste período.');
    return;
  }

  tbody.innerHTML = lista.slice(0, 500).map(e => {
    const [rotulo, classe] = STATUS_EMAIL[e.status] || [e.status, ''];
    return `
      <tr data-envio="${e.id}">
        <td><span class="cell-strong">${escapeHtml(e.assunto || e.template || '—')}</span>${e.template && e.template !== e.assunto ? `<span class="cell-sub">${escapeHtml(e.template)}</span>` : ''}</td>
        <td class="cell-mono">${escapeHtml(e.destinatario)}</td>
        <td class="cell-muted">${escapeHtml(e.remetente || '—')}</td>
        <td>${badge(rotulo, classe)}</td>
        <td class="cell-muted">${escapeHtml(e.provedor || 'Amazon SES')}</td>
        <td class="col-numero cell-mono">${latencia(e.latencia_ms)}</td>
        <td class="cell-muted" title="${escapeHtml(formatDateTime(e.created_at))}">${escapeHtml(formatRelative(e.created_at))}</td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-envio]').forEach(tr => tr.addEventListener('click', () => {
    abrirEnvio(ENVIOS.find(e => e.id === tr.dataset.envio));
  }));
}

/* ------------------------------------------------------------ Telas internas
   Escrever e-mail, template e detalhe de um disparo abrem dentro da própria
   página (sem pop-up nem drawer): as abas somem, o título ganha a seta de
   voltar e o conteúdo ocupa a área principal. */

let ABA_ATUAL = 'metricas';

function abrirVisao(titulo, html) {
  document.getElementById('abas-emails').hidden = true;
  ['metricas', 'templates', 'layout'].forEach(a => { document.getElementById(`aba-${a}`).hidden = true; });
  document.getElementById('header-actions').hidden = true;

  const cabecalho = document.querySelector('.header-bar-titulo');
  cabecalho.innerHTML = `
    <a class="header-bar-voltar" href="#" title="Voltar" aria-label="Voltar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6l6 6" /></svg>
    </a>
    <h1>${escapeHtml(titulo)}</h1>`;
  cabecalho.querySelector('.header-bar-voltar').addEventListener('click', (e) => { e.preventDefault(); fecharVisao(); });

  const visao = document.getElementById('visao-emails');
  visao.innerHTML = html;
  visao.hidden = false;
  window.scrollTo(0, 0);
  return visao;
}

function fecharVisao() {
  const visao = document.getElementById('visao-emails');
  visao.hidden = true;
  visao.innerHTML = '';
  document.querySelector('.header-bar-titulo').innerHTML = '<h1>E-mails</h1>';
  document.getElementById('header-actions').hidden = false;
  document.getElementById('abas-emails').hidden = false;
  document.getElementById(`aba-${ABA_ATUAL}`).hidden = false;
  if (ABA_ATUAL === 'layout') atualizarPreviaLayout();
}

/* ------------------------------------------------------------ Disparo */

function abrirEnvio(e) {
  const [rotulo, classe] = STATUS_EMAIL[e.status] || [e.status, ''];
  const linha = (rotulo, valor) => valor ? `<div class="dados-linha"><span class="rotulo">${rotulo}</span><span class="valor">${valor}</span></div>` : '';
  const NOME_EVENTO = { send: 'Enviado ao SES', delivery: 'Entregue', bounce: 'Bounce', complaint: 'Denúncia de spam', reject: 'Rejeitado', open: 'Aberto', click: 'Link clicado', deliverydelay: 'Entrega atrasada', renderingfailure: 'Falha ao montar' };

  abrirVisao(e.assunto || e.template || 'E-mail', `
    <section class="email-detalhe">
      <div class="card">
        <div class="card-head"><div><h2>Dados do disparo</h2><p>${escapeHtml(e.destinatario)}</p></div></div>
        <div class="card-body">
          <div class="lista-dados">
            ${linha('Status', badge(rotulo, classe))}
            ${linha('Erro', e.erro ? escapeHtml(e.erro) : '')}
            ${linha('Template', escapeHtml(e.template || ''))}
            ${linha('Categoria', escapeHtml(e.categoria || ''))}
            ${linha('Remetente', escapeHtml(e.remetente || ''))}
            ${linha('Destinatário', escapeHtml(e.destinatario))}
            ${linha('Provedor', escapeHtml(e.provedor || 'Amazon SES'))}
            ${linha('Latência', latencia(e.latencia_ms))}
            ${linha('Enviado em', escapeHtml(formatDateTime(e.created_at)))}
            ${linha('Entregue em', e.entregue_em ? escapeHtml(formatDateTime(e.entregue_em)) : '')}
            ${linha('Aberto em', e.aberto_em ? escapeHtml(formatDateTime(e.aberto_em)) : '')}
            ${linha('Clicado em', e.clicado_em ? escapeHtml(formatDateTime(e.clicado_em)) : '')}
            ${linha('ID no SES', e.message_id ? `<span class="cell-mono">${escapeHtml(e.message_id)}</span>` : '')}
          </div>
        </div>
      </div>
      <div class="email-detalhe-lado">
        ${e.trecho ? `<div class="card"><div class="card-head"><div><h2>Extrato</h2></div></div>
          <div class="card-body"><p class="email-trecho">${escapeHtml(e.trecho)}</p></div></div>` : ''}
        <div class="card"><div class="card-head"><div><h2>Eventos da AWS</h2></div></div>
          <div class="card-body">${(e.eventos || []).length
            ? `<ul class="email-eventos">${e.eventos.map(ev => `<li><span>${escapeHtml(NOME_EVENTO[ev.tipo] || ev.tipo)}</span><span class="cell-muted">${escapeHtml(formatDateTime(ev.em))}</span></li>`).join('')}</ul>`
            : '<p class="cell-muted" style="margin:0">Nenhum evento recebido ainda.</p>'}</div>
        </div>
      </div>
    </section>`);
}

/* ------------------------------------------------------------ Escrever */

function opcoesDeCategoria(atual) {
  const lista = atual && !CATEGORIAS_EMAIL.includes(atual) ? [...CATEGORIAS_EMAIL, atual] : CATEGORIAS_EMAIL;
  return lista.map(c => `<option ${c === (atual || 'Comunicados') ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
}

/** Editor à esquerda e prévia com o layout salvo à direita. */
function telaComPrevia(campos, acoes) {
  return `
    <section class="layout-email email-composer">
      <div class="card">
        <form class="card-body" id="form-visao">${campos}
          <div class="layout-email-acoes">${acoes}</div>
        </form>
      </div>
      <div class="card layout-email-previa">
        <div class="card-head"><div><h2>Prévia</h2><p>Como chega na caixa de entrada, com o layout salvo</p></div></div>
        <iframe id="previa-visao" title="Prévia do e-mail" sandbox=""></iframe>
      </div>
    </section>`;
}

function ligarPrevia(editor, assunto, exemplo) {
  const iframe = document.getElementById('previa-visao');
  const troca = v => exemplo ? trocarVariaveis(v, exemplo) : v;
  const atualizar = () => {
    const titulo = assunto.value.trim()
      ? `<p style="margin:0 0 16px;font-size:12px;color:#94a3b8;">Assunto: ${escapeHtml(troca(assunto.value.trim()))}</p>` : '';
    iframe.srcdoc = montarLayoutEmail(titulo + (troca(editor.html()) || '<p style="color:#94a3b8">O texto aparece aqui.</p>'), LAYOUT);
  };
  let espera = null;
  const agendar = () => { clearTimeout(espera); espera = setTimeout(atualizar, 200); };
  document.getElementById('form-visao').addEventListener('input', agendar);
  document.getElementById('form-visao').addEventListener('keyup', agendar);
  atualizar();
  return atualizar;
}

function abrirEscrever(template) {
  const remetente = SITUACAO?.remetente || 'Love <contato@love.com.br>';

  abrirVisao('Escrever e-mail', telaComPrevia(`
    <label class="field">
      <span class="field-label">Remetente</span>
      <input class="field-input" name="de" type="text" value="${escapeHtml(remetente)}">
    </label>
    <label class="field">
      <span class="field-label">Para</span>
      <textarea class="field-textarea" name="para" rows="2" placeholder="email@exemplo.com, outro@exemplo.com"></textarea>
    </label>
    <div class="field-row">
      <label class="field">
        <span class="field-label">Template</span>
        <select class="field-select" name="template">
          <option value="">Sem template</option>
          ${TEMPLATES.map(t => `<option value="${t.id}" ${template?.id === t.id ? 'selected' : ''}>${escapeHtml(t.nome)}</option>`).join('')}
        </select>
      </label>
      <label class="field">
        <span class="field-label">Categoria</span>
        <select class="field-select" name="categoria">${opcoesDeCategoria(template?.categoria)}</select>
      </label>
    </div>
    <label class="field">
      <span class="field-label">Assunto</span>
      <input class="field-input" name="assunto" type="text" value="${escapeHtml(template?.assunto || '')}">
    </label>
    <div class="field">
      <span class="field-label">Mensagem</span>
      <div id="editor-email"></div>
    </div>
    ${SITUACAO?.conta && !SITUACAO.conta.producao ? '<p class="field-hint">Conta do SES em sandbox: só chega a endereços verificados na AWS.</p>' : ''}`,
  `<button type="button" class="btn-texto" id="btn-cancelar">Cancelar</button>
   <button type="button" class="btn btn-primary" id="btn-enviar">Enviar</button>`));

  const form = document.getElementById('form-visao');
  let atualizar = () => {};
  const editor = EditorRico.montar(document.getElementById('editor-email'), { placeholder: 'Escreva o e-mail.', tabela: false, aoMudar: () => atualizar() });
  editor.definir(template?.html || '');
  atualizar = ligarPrevia(editor, form.assunto);

  form.template.addEventListener('change', () => {
    const t = TEMPLATES.find(x => x.id === form.template.value);
    if (!t) return;
    form.assunto.value = t.assunto;
    form.categoria.innerHTML = opcoesDeCategoria(t.categoria);
    editor.definir(t.html);
    atualizar();
  });

  document.getElementById('btn-cancelar').addEventListener('click', fecharVisao);
  document.getElementById('btn-enviar').addEventListener('click', async () => {
    const t = TEMPLATES.find(x => x.id === form.template.value);
    const dados = {
      acao: 'enviar',
      de: form.de.value.trim(),
      para: form.para.value,
      assunto: form.assunto.value.trim(),
      categoria: form.categoria.value,
      template: t?.nome || '',
      html: editor.html()
    };
    if (!dados.para.trim()) return toast('Informe o destinatário');
    if (!dados.assunto) return toast('Informe o assunto');

    const botao = document.getElementById('btn-enviar');
    botao.disabled = true;
    botao.textContent = 'Enviando...';
    try {
      const r = await chamarApi('POST', dados);
      toast(r.falhas?.length
        ? `${r.enviados} enviado(s); falhou para ${r.falhas.map(f => f.para).join(', ')}`
        : `${r.enviados} e-mail(s) enviado(s)`);
      fecharVisao();
      carregarEnvios();
    } catch (e) {
      toast(e.message);
      botao.disabled = false;
      botao.textContent = 'Enviar';
    }
  });
}

/* ------------------------------------------------------------ Templates
   Template = o CONTEÚDO de um e-mail que se repete (assunto + texto), para
   não escrever do zero. Layout = a MOLDURA de todos (logo, cores, rodapé). */

function renderTemplates() {
  const tbody = document.getElementById('tbody-templates');
  const termo = document.getElementById('busca-templates').value.trim().toLowerCase();
  const lista = TEMPLATES.filter(t => !termo || [t.nome, t.assunto, t.categoria].some(v => String(v || '').toLowerCase().includes(termo)));
  if (!lista.length) {
    renderEmpty(tbody, 4, 'Nenhum template', termo ? 'Nada encontrado para essa busca.' : 'Crie um modelo para reaproveitar nos envios.');
    return;
  }
  tbody.innerHTML = lista.map(t => `
    <tr data-template="${t.id}">
      <td class="cell-strong">${escapeHtml(t.nome)}${AUTOMATICOS[t.nome] ? `<span class="cell-sub">Automático</span>` : ''}</td>
      <td>${escapeHtml(t.assunto)}</td>
      <td>${badge(t.categoria || 'Comunicados')}</td>
      <td class="cell-muted">${escapeHtml(formatDateTime(t.updated_at))}</td>
    </tr>`).join('');
  tbody.querySelectorAll('[data-template]').forEach(tr => tr.addEventListener('click', () => {
    abrirTemplate(TEMPLATES.find(t => t.id === tr.dataset.template));
  }));
}

function abrirTemplate(item) {
  const editando = Boolean(item);
  const auto = editando ? AUTOMATICOS[item.nome] : null;

  abrirVisao(editando ? 'Editar template' : 'Novo template', telaComPrevia(`
    ${auto
      ? `<p class="field-hint" style="margin:0 0 1rem">${escapeHtml(auto.quando)}</p>`
      : '<p class="field-hint" style="margin:0 0 1rem">Um template guarda o assunto e o texto de um e-mail que se repete. Em <strong>Escrever e-mail</strong>, escolha o template e ele preenche tudo.</p>'}
    <div class="field-row">
      <label class="field">
        <span class="field-label">Nome</span>
        <input class="field-input" name="nome" type="text" placeholder="Ex.: Novidades do mês" value="${escapeHtml(item?.nome || '')}"${auto ? ' readonly' : ''}>
      </label>
      <label class="field">
        <span class="field-label">Categoria</span>
        <select class="field-select" name="categoria">${opcoesDeCategoria(item?.categoria)}</select>
      </label>
    </div>
    <label class="field">
      <span class="field-label">Assunto</span>
      <input class="field-input" name="assunto" type="text" value="${escapeHtml(item?.assunto || '')}">
    </label>
    <div class="field">
      <span class="field-label">Mensagem</span>
      <div id="editor-template"></div>
    </div>`,
  `${editando && !auto ? '<button type="button" class="btn btn-ghost" id="btn-remover-template" style="margin-right:auto">Remover</button>' : ''}
   ${editando && !auto ? '<button type="button" class="btn btn-ghost" id="btn-usar-template">Usar no envio</button>' : ''}
   <button type="button" class="btn-texto" id="btn-cancelar">Cancelar</button>
   <button type="button" class="btn btn-primary" id="btn-salvar">Salvar</button>`));

  const form = document.getElementById('form-visao');
  let atualizar = () => {};
  const editor = EditorRico.montar(document.getElementById('editor-template'), { placeholder: 'Escreva o modelo.', tabela: false, aoMudar: () => atualizar() });
  editor.definir(item?.html || '');
  atualizar = ligarPrevia(editor, form.assunto, auto?.exemplo);

  document.getElementById('btn-cancelar').addEventListener('click', fecharVisao);
  document.getElementById('btn-usar-template')?.addEventListener('click', () => abrirEscrever(item));
  document.getElementById('btn-remover-template')?.addEventListener('click', async () => {
    if (!(await confirmar(`Remover o template "${item.nome}"?`, { titulo: 'Remover template', rotulo: 'Remover' }))) return;
    const { error } = await supabaseClient.from('email_templates').delete().eq('id', item.id);
    if (error) return toast(`Não foi possível remover: ${error.message}`);
    toast('Template removido');
    fecharVisao();
    carregarTemplates();
  });

  document.getElementById('btn-salvar').addEventListener('click', async () => {
    const payload = {
      nome: form.nome.value.trim(),
      categoria: form.categoria.value,
      assunto: form.assunto.value.trim(),
      html: editor.html(),
      updated_at: new Date().toISOString()
    };
    if (!payload.nome) return toast('Dê um nome ao template');
    if (!payload.assunto) return toast('Informe o assunto');

    const botao = document.getElementById('btn-salvar');
    botao.disabled = true;
    const { error } = editando
      ? await supabaseClient.from('email_templates').update(payload).eq('id', item.id)
      : await supabaseClient.from('email_templates').insert(payload);
    botao.disabled = false;
    if (error) return toast(`Não foi possível salvar: ${error.message}`);
    toast(editando ? 'Template atualizado' : 'Template criado');
    fecharVisao();
    carregarTemplates();
  });
}

/* ------------------------------------------------------------ Layout
   Logo, cores e rodapé que envolvem os e-mails escritos no Admin (tabela
   email_layout). montarLayoutEmail() é a mesma montagem de layoutLove() em
   api/emails.js — mudou lá, mude aqui. */

const LAYOUT_PADRAO = { logo_url: '', logo_largura: 120, cor_fundo: '#F4F6F7', cor_destaque: '#183b54', rodape: 'Love · love.com.br' };
let LAYOUT = { ...LAYOUT_PADRAO };

const PREVIA_CORPO = `
  <p>Olá, Maria!</p>
  <p>Este é um exemplo de como os e-mails da Love chegam na caixa de entrada. O texto que você escrever em <strong>Escrever e-mail</strong> entra aqui, no meio da caixa.</p>
  <p><a href="https://love.com.br">Os links aparecem na cor de destaque</a>.</p>
  <p>Um abraço,<br>Equipe Love</p>`;

function corHex(cor, padrao) {
  return /^#[0-9a-f]{6}$/i.test(String(cor || '')) ? cor : padrao;
}

function montarLayoutEmail(corpo, l) {
  const fundo = corHex(l.cor_fundo, LAYOUT_PADRAO.cor_fundo);
  const destaque = corHex(l.cor_destaque, LAYOUT_PADRAO.cor_destaque);
  const largura = Math.min(400, Math.max(40, Number(l.logo_largura) || 120));
  const topo = l.logo_url
    ? `<img src="${escapeHtml(l.logo_url)}" alt="Love" width="${largura}" style="display:block;margin:0 auto;width:${largura}px;max-width:100%;height:auto;border:0;">`
    : `<span style="font-size:22px;font-weight:700;color:${destaque};letter-spacing:-0.5px;">Love</span>`;
  const rodape = escapeHtml(l.rodape || '').replace(/\n/g, '<br>');
  const texto = String(corpo || '').replace(/<a\s/gi, `<a style="color:${destaque};" `);
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"></head>
<body style="margin:0;padding:0;background-color:${fundo};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color:${fundo};padding:24px 0;">
    <tr><td align="center">
      <table width="560" border="0" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border-radius:10px;border:1px solid #E4E4E7;overflow:hidden;">
        <tr><td style="padding:24px;text-align:center;border-bottom:1px solid #F0F0F2;">${topo}</td></tr>
        <tr><td style="padding:28px 24px;color:#334155;font-size:15px;line-height:1.6;">${texto}</td></tr>
        <tr><td style="padding:16px 24px;text-align:center;font-size:12px;line-height:1.5;color:#94a3b8;border-top:1px solid #F0F0F2;">${rodape}</td></tr>
      </table>
    </td></tr>
  </table>
</body></html>`;
}

async function carregarLayout() {
  const r = await safeSelect('email_layout', '*', q => q.eq('id', 1));
  if (r.error) {
    document.getElementById('form-layout').innerHTML = `<div class="empty-state"><strong>Banco ainda não está preparado</strong>
      <p>Rode supabase/migrations/092_email_layout.sql no SQL Editor do Supabase.</p></div>`;
    return;
  }
  LAYOUT = { ...LAYOUT_PADRAO, ...(r.data[0] || {}) };
  renderFormLayout();
}

function campoCor(nome, rotulo, valor) {
  return `
    <label class="field">
      <span class="field-label">${rotulo}</span>
      <span class="campo-cor">
        <input type="color" data-cor="${nome}" value="${escapeHtml(valor)}" aria-label="${rotulo}">
        <input class="field-input" name="${nome}" type="text" maxlength="7" value="${escapeHtml(valor)}">
      </span>
    </label>`;
}

function lerFormLayout() {
  const form = document.getElementById('form-layout');
  return {
    logo_url: form.logo_url.value.trim(),
    logo_largura: Number(form.logo_largura.value) || 120,
    cor_fundo: form.cor_fundo.value.trim(),
    cor_destaque: form.cor_destaque.value.trim(),
    rodape: form.rodape.value
  };
}

function atualizarPreviaLayout() {
  const iframe = document.getElementById('previa-layout');
  const form = document.getElementById('form-layout');
  if (!iframe || !form || !form.logo_url) return;
  iframe.srcdoc = montarLayoutEmail(PREVIA_CORPO, lerFormLayout());
}

function renderFormLayout() {
  const form = document.getElementById('form-layout');
  form.innerHTML = `
    ${campoImagem('logo_url', 'Logo', LAYOUT.logo_url)}
    <label class="field">
      <span class="field-label">Largura do logo (px)</span>
      <input class="field-input" name="logo_largura" type="number" min="40" max="400" step="10" value="${escapeHtml(LAYOUT.logo_largura)}">
    </label>
    <div class="field-row">
      ${campoCor('cor_fundo', 'Cor do fundo', corHex(LAYOUT.cor_fundo, LAYOUT_PADRAO.cor_fundo))}
      ${campoCor('cor_destaque', 'Cor de destaque', corHex(LAYOUT.cor_destaque, LAYOUT_PADRAO.cor_destaque))}
    </div>
    <label class="field">
      <span class="field-label">Rodapé</span>
      <textarea class="field-textarea" name="rodape" rows="3" placeholder="Love · love.com.br">${escapeHtml(LAYOUT.rodape || '')}</textarea>
    </label>
    <div class="layout-email-acoes">
      <button type="button" class="btn btn-ghost" id="btn-layout-padrao">Voltar ao padrão</button>
      <button type="button" class="btn btn-primary" id="btn-salvar-layout">Salvar layout</button>
    </div>`;

  ligarCamposDeImagem(form, 'emails');

  // Seletor de cor e o campo de texto andam juntos.
  form.querySelectorAll('[data-cor]').forEach(seletor => {
    const texto = form.querySelector(`input[name="${seletor.dataset.cor}"]`);
    seletor.addEventListener('input', () => { texto.value = seletor.value; atualizarPreviaLayout(); });
    texto.addEventListener('input', () => { if (/^#[0-9a-f]{6}$/i.test(texto.value)) seletor.value = texto.value; });
  });
  form.addEventListener('input', atualizarPreviaLayout);

  document.getElementById('btn-layout-padrao').addEventListener('click', () => {
    LAYOUT = { ...LAYOUT_PADRAO };
    renderFormLayout();
    toast('Padrão aplicado na prévia. Salve para usar.');
  });

  document.getElementById('btn-salvar-layout').addEventListener('click', async () => {
    const d = lerFormLayout();
    if (!/^#[0-9a-f]{6}$/i.test(d.cor_fundo) || !/^#[0-9a-f]{6}$/i.test(d.cor_destaque)) {
      return toast('Use cores no formato #RRGGBB');
    }
    const botao = document.getElementById('btn-salvar-layout');
    botao.disabled = true;
    const { error } = await supabaseClient.from('email_layout').upsert({
      id: 1,
      logo_url: d.logo_url || null,
      logo_largura: Math.min(400, Math.max(40, Math.round(d.logo_largura))),
      cor_fundo: d.cor_fundo,
      cor_destaque: d.cor_destaque,
      rodape: d.rodape.trim(),
      updated_at: new Date().toISOString()
    });
    botao.disabled = false;
    if (error) return toast(`Não foi possível salvar: ${error.message}`);
    LAYOUT = { ...LAYOUT, ...d };
    toast('Layout salvo. Os próximos e-mails já saem assim.');
  });

  atualizarPreviaLayout();
}
