/* ==========================================================================
   LOVE ADMIN — CRM › Indicações (programa Indicar um amigo dos anfitriões)
   - Configuração: afiliados_config (uma linha, id = 1): a % que quem indicou
     ganha sobre a comissão da Love nos presentes do amigo, e liga/desliga.
     A página /indicar-amigo dos anfitriões lê dali, então muda na hora.
   - Lista: admin_listar_indicacoes() (migration 141), uma linha por convite,
     com presentes pagos, comissão da Love e o ganho de quem indicou (calculado
     com a % atual).
   - O texto do e-mail do convite fica em E-mails › Templates ("Indicação de amigo").
   ========================================================================== */

const SITUACAO = {
  enviado: ['Convite enviado', ''],
  cadastrado: ['Criou a conta', 'badge-success']
};

let INDICACOES = [];
let CONFIG = null;

document.addEventListener('DOMContentLoaded', async () => {
  if (!(await window.adminReady)) return;

  moverControlesParaHeader();
  document.getElementById('busca').addEventListener('input', render);
  document.getElementById('filtro-situacao').addEventListener('change', render);
  ligarConfig();

  await Promise.all([carregarConfig(), carregarIndicacoes()]);
});

/* ------------------------------------------------------------ Configuração */

async function carregarConfig() {
  const r = await safeSelect('afiliados_config', '*', q => q.eq('id', 1));
  CONFIG = (r.data || [])[0] || null;
  const form = document.getElementById('form-config');
  if (!CONFIG) {
    document.getElementById('config-atualizado').textContent = r.error
      ? 'Rode supabase/migrations/141_indicacoes.sql no SQL Editor do Supabase.'
      : 'Configuração não encontrada.';
    form.comissao.disabled = true;
    form.ativo.disabled = true;
    return;
  }
  form.comissao.value = Number(CONFIG.comissao_percentual);
  form.ativo.checked = !!CONFIG.ativo;
  document.getElementById('btn-salvar-config').disabled = true;
  document.getElementById('config-atualizado').textContent = CONFIG.atualizado_em
    ? `Alterado pela última vez em ${formatDateTime(CONFIG.atualizado_em)}.` : '';
}

const porcento = v => `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;

function ligarConfig() {
  const form = document.getElementById('form-config');
  const botao = document.getElementById('btn-salvar-config');
  const mudou = () => {
    if (!CONFIG) return;
    botao.disabled = Number(form.comissao.value) === Number(CONFIG.comissao_percentual) && form.ativo.checked === !!CONFIG.ativo;
  };
  form.comissao.addEventListener('input', mudou);
  form.ativo.addEventListener('change', mudou);

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (!CONFIG) return;
    const bruto = String(form.comissao.value).replace(',', '.').trim();
    const valor = Number(bruto);
    if (bruto === '' || !Number.isFinite(valor) || valor < 0 || valor > 100 || !/^\d+(\.\d{1,2})?$/.test(bruto)) {
      return toast('A comissão vai de 0 a 100, com até 2 casas decimais.');
    }
    const ativo = form.ativo.checked;
    const linhas = [];
    if (valor !== Number(CONFIG.comissao_percentual)) linhas.push(`Comissão por indicação: de ${porcento(CONFIG.comissao_percentual)} para ${porcento(valor)}.`);
    if (ativo !== !!CONFIG.ativo) linhas.push(`Programa: de ${CONFIG.ativo ? 'ativo' : 'desligado'} para ${ativo ? 'ativo' : 'desligado'}.`);
    if (!linhas.length) return;
    const ok = await confirmar(`${linhas.join(' ')} A página "Indicar um amigo" dos anfitriões muda na hora e todos os ganhos passam a ser calculados com o valor novo.`,
      { titulo: 'Salvar indicações', rotulo: 'Salvar' });
    if (!ok) return;

    botao.disabled = true;
    const { data: { session } } = await supabaseClient.auth.getSession();
    const { error } = await supabaseClient.from('afiliados_config')
      .update({ comissao_percentual: valor, ativo, atualizado_em: new Date().toISOString(), atualizado_por: session?.user?.id || null })
      .eq('id', 1);
    if (error) {
      toast(`Não foi possível salvar: ${error.message}`);
      botao.disabled = false;
      return;
    }
    toast('Indicações salvas');
    await Promise.all([carregarConfig(), carregarIndicacoes()]); // o ganho usa a % nova
  });
}

/* ------------------------------------------------------------ Lista */

async function carregarIndicacoes() {
  const tbody = document.getElementById('tbody');
  renderLoading(tbody, 9);
  const { data, error } = await supabaseClient.rpc('admin_listar_indicacoes');
  if (error) {
    INDICACOES = [];
    renderKpis();
    return renderEmpty(tbody, 9, 'Não foi possível carregar as indicações',
      /admin_listar_indicacoes|does not exist|schema cache/i.test(error.message || '')
        ? 'Rode supabase/migrations/141_indicacoes.sql no SQL Editor do Supabase.' : error.message);
  }
  INDICACOES = data || [];
  renderKpis();
  render();
}

function renderKpis() {
  const soma = campo => INDICACOES.reduce((t, i) => t + (Number(i[campo]) || 0), 0);
  const cadastros = INDICACOES.filter(i => i.status === 'cadastrado').length;
  const tile = (rotulo, valor, sub) => `<div class="kpi"><p class="kpi-label">${rotulo}</p><p class="kpi-value">${valor}</p><p class="kpi-sub">${sub}</p></div>`;
  document.getElementById('kpi-grid').innerHTML = [
    tile('Indicações', formatNumber(INDICACOES.length), 'Convites enviados'),
    tile('Cadastros', formatNumber(cadastros), INDICACOES.length ? `${Math.round(cadastros / INDICACOES.length * 100)}% dos convites` : 'Nenhum convite ainda'),
    tile('Comissão da Love', formatCurrency(soma('comissao_love')), 'Nos presentes dos indicados'),
    tile('A pagar aos indicadores', formatCurrency(soma('ganho_indicador')), CONFIG ? `${porcento(CONFIG.comissao_percentual)} da comissão` : 'Com a porcentagem atual')
  ].join('');
}

function filtrar() {
  const termo = document.getElementById('busca').value.trim().toLowerCase();
  const situacao = document.getElementById('filtro-situacao').value;
  return INDICACOES.filter(i =>
    (!situacao || i.status === situacao)
    && (!termo || [i.indicador_nome, i.indicador_email, i.email_indicado, i.indicado_nome]
      .some(v => String(v || '').toLowerCase().includes(termo))));
}

const situacaoDe = i => badge(...(SITUACAO[i.status] || [i.status, '']));
const data = v => (v ? escapeHtml(formatDate(v)) : '<span class="cell-muted">—</span>');

function render() {
  const tbody = document.getElementById('tbody');
  const lista = filtrar();
  if (!lista.length) {
    return renderEmpty(tbody, 9, 'Nenhuma indicação',
      INDICACOES.length ? 'Ajuste a busca ou a situação.' : 'Quando um anfitrião indicar um amigo em "Indicar um amigo", o convite aparece aqui.');
  }
  tbody.innerHTML = lista.map(i => `
    <tr data-id="${escapeHtml(i.id)}">
      <td class="cell-strong">${escapeHtml(i.indicador_nome || '—')}<span class="cell-sub">${escapeHtml(i.indicador_email || '')}</span></td>
      <td class="cell-muted">${escapeHtml(i.email_indicado || '—')}</td>
      <td>${i.indicado_nome ? escapeHtml(i.indicado_nome) : '<span class="cell-muted">—</span>'}</td>
      <td>${situacaoDe(i)}</td>
      <td class="cell-muted">${data(i.enviado_em || i.criado_em)}</td>
      <td class="cell-muted">${data(i.cadastrado_em)}</td>
      <td class="col-numero">${formatNumber(i.presentes_pagos || 0)}</td>
      <td class="col-numero">${formatCurrency(i.comissao_love || 0)}</td>
      <td class="col-numero">${formatCurrency(i.ganho_indicador || 0)}</td>
    </tr>`).join('');
  tbody.querySelectorAll('tr[data-id]').forEach(tr => tr.addEventListener('click', () => abrirDetalhe(INDICACOES.find(i => i.id === tr.dataset.id))));
}

/* ------------------------------------------------------------ Detalhe
   Abre dentro da própria página (sem drawer nem pop-up): a lista some e o
   título ganha a seta de voltar. */

function abrirDetalhe(i) {
  if (!i) return;
  const lista = document.getElementById('lista-indicacoes');
  const acoes = document.getElementById('header-actions');
  const visao = document.getElementById('visao-indicacao');
  const cabecalho = document.querySelector('.header-bar-titulo');
  const tituloOriginal = cabecalho ? cabecalho.innerHTML : '';

  lista.hidden = true;
  if (acoes) acoes.hidden = true;
  if (cabecalho) {
    cabecalho.innerHTML = `
      <a class="header-bar-voltar" href="#" title="Voltar" aria-label="Voltar">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6l6 6" /></svg>
      </a>
      <h1>Indicação</h1>`;
  }

  const linha = (rotulo, valor) => `<div class="dados-linha"><span class="rotulo">${escapeHtml(rotulo)}</span><span class="valor">${valor}</span></div>`;
  const texto = v => escapeHtml(v || '—');
  const quando = v => (v ? escapeHtml(formatDateTime(v)) : '—');

  visao.hidden = false;
  visao.innerHTML = `
    <section class="card">
      <div class="card-body">
        <p class="drawer-section-title" style="margin-top:0">Quem indicou</p>
        <div class="lista-dados">
          ${linha('Nome', texto(i.indicador_nome))}
          ${linha('E-mail', texto(i.indicador_email))}
        </div>

        <p class="drawer-section-title">Quem foi indicado</p>
        <div class="lista-dados">
          ${linha('E-mail indicado', texto(i.email_indicado))}
          ${linha('Quem se cadastrou', i.indicado_nome ? texto(i.indicado_nome) : 'Ainda não criou a conta')}
          ${linha('Situação', situacaoDe(i))}
        </div>

        <p class="drawer-section-title">Datas</p>
        <div class="lista-dados">
          ${linha('Indicado em', quando(i.criado_em))}
          ${linha('Convite enviado em', quando(i.enviado_em))}
          ${linha('Cadastrou em', quando(i.cadastrado_em))}
        </div>

        <p class="drawer-section-title">Valores</p>
        <div class="lista-dados">
          ${linha('Presentes pagos', formatNumber(i.presentes_pagos || 0))}
          ${linha('Comissão da Love', escapeHtml(formatCurrency(i.comissao_love || 0)))}
          ${linha('Ganho de quem indicou', `${escapeHtml(formatCurrency(i.ganho_indicador || 0))}${CONFIG ? `<span class="cell-muted"> · ${porcento(CONFIG.comissao_percentual)} da comissão</span>` : ''}`)}
        </div>
        <p class="field-hint" style="margin:.75rem 0 0">Contam os presentes pagos aos eventos de quem se cadastrou, depois do cadastro. O ganho usa a porcentagem atual do programa.</p>
      </div>
    </section>`;

  const fechar = () => {
    visao.hidden = true;
    visao.innerHTML = '';
    lista.hidden = false;
    if (acoes) acoes.hidden = false;
    if (cabecalho) cabecalho.innerHTML = tituloOriginal;
  };
  cabecalho?.querySelector('.header-bar-voltar')?.addEventListener('click', e => { e.preventDefault(); fechar(); });
}
