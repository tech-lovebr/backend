// @ts-check
// Indicar um amigo (/indicar-amigo, menu da conta): o anfitrião digita o
// e-mail de um amigo, a Love manda o convite para criar a conta
// (/api/indicar-amigo) e, quando o amigo recebe presentes, quem indicou ganha
// a porcentagem do programa sobre a comissão da Love (migration 141).
// A porcentagem vem de afiliados_config (definida no Admin), lida a cada
// abertura da página.
//
// Também guarda o ?indicacao=<id> do link do e-mail (no /cadastro e na
// plataforma) e, quando a conta nova entra, liga a conta à indicação.
// API: window.LoveIndicar.render(), window.LoveIndicar.vincular()
(function () {
  'use strict';

  const CHAVE = 'love-indicacao';
  const TRINTA_DIAS = 30 * 864e5;
  const ehUuid = (/** @type {string} */ v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
  /** @param {unknown} v */
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  /** @param {number} v */
  const reais = (v) => `R$ ${Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  /** @param {number} v */
  const pct = (v) => `${Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  /** @param {string} iso */
  const data = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('pt-BR') : ''; };
  const w = /** @type {any} */ (window);
  const db = () => (typeof supabaseClient !== 'undefined' ? supabaseClient : null);

  // --------------------------------------------------------------------------
  // Link do e-mail: guarda a indicação até a conta ser criada
  // --------------------------------------------------------------------------
  function capturar() {
    let id = '';
    try { id = new URLSearchParams(location.search).get('indicacao') || ''; } catch (e) { /* URL estranha */ }
    if (!ehUuid(id)) return;
    try { localStorage.setItem(CHAVE, JSON.stringify({ id, em: Date.now() })); } catch (e) { /* sem armazenamento */ }
  }
  function guardada() {
    try {
      const g = JSON.parse(localStorage.getItem(CHAVE) || 'null');
      if (g && ehUuid(g.id) && Date.now() - Number(g.em) < TRINTA_DIAS) return g.id;
    } catch (e) { /* nada guardado */ }
    return null;
  }

  /** Ao entrar na plataforma: liga a conta à indicação (pelo link ou pelo e-mail). Nunca atrapalha a entrada. */
  async function vincular() {
    const c = db();
    if (!c) return;
    try { if (sessionStorage.getItem('love-indicacao-conferida')) return; } catch (e) { /* segue */ }
    const id = guardada();
    const { data: r, error } = await c.rpc('vincular_indicacao', { p_indicacao: id });
    if (error) return; // migration 141 ainda não rodou: tenta de novo na próxima entrada
    try { sessionStorage.setItem('love-indicacao-conferida', '1'); } catch (e) { /* segue */ }
    if (r && r.ok) { try { localStorage.removeItem(CHAVE); } catch (e) { /* segue */ } }
  }

  // --------------------------------------------------------------------------
  // Página
  // --------------------------------------------------------------------------
  /** @type {{ comissao: number, ativo: boolean, lista: any[], carregado: boolean, indisponivel: boolean, enviando: boolean, aviso: { tipo: string, texto: string } | null, email: string, saibaMais: boolean }} */
  const estado = { comissao: 0, ativo: true, lista: [], carregado: false, indisponivel: false, enviando: false, aviso: null, email: '', saibaMais: false };

  const ERROS = /** @type {Record<string, string>} */ ({
    email_invalido: 'Digite um e-mail válido.',
    proprio_email: 'Esse é o seu e-mail. Digite o e-mail do seu amigo.',
    ja_tem_conta: 'Esse e-mail já tem uma conta na Love.',
    ja_indicado: 'Esse e-mail já foi indicado por outra pessoa.',
    limite_diario: 'Você chegou ao limite de 20 indicações por dia. Tente de novo amanhã.',
    sem_conta: 'Entre com a sua conta de anfitrião para indicar.',
  });

  async function carregar() {
    const c = db();
    if (!c) return;
    const [cfg, lista] = await Promise.all([
      c.from('afiliados_config').select('comissao_percentual, ativo').eq('id', 1).maybeSingle(),
      c.rpc('minhas_indicacoes'),
    ]);
    if (cfg.error || lista.error) { estado.indisponivel = true; estado.carregado = true; return; }
    estado.indisponivel = false;
    estado.comissao = Number(cfg.data ? cfg.data.comissao_percentual : 0);
    estado.ativo = !cfg.data || cfg.data.ativo !== false;
    estado.lista = lista.data || [];
    estado.carregado = true;
  }

  function htmlLista() {
    if (!estado.lista.length) {
      return '<tr><td colspan="4" class="ind-vazio">Você ainda não indicou ninguém.</td></tr>';
    }
    return estado.lista.map(i => `
      <tr>
        <td><span class="ind-email">${esc(i.email)}</span></td>
        <td><span class="ind-status ind-status-${esc(i.status)}">${i.status === 'cadastrado' ? 'Criou a conta' : 'Convite enviado'}</span></td>
        <td class="ind-data">${esc(data(i.criado_em))}</td>
        <td class="ind-num">${reais(Number(i.ganho) || 0)}</td>
      </tr>`).join('');
  }

  function html() {
    if (!estado.carregado) return '<p class="ind-carregando">Carregando...</p>';
    if (estado.indisponivel) {
      return '<section class="dash-card ind-convite"><p class="ind-texto">O programa de indicação ainda não está disponível. Volte em breve.</p></section>';
    }
    const total = estado.lista.reduce((s, i) => s + (Number(i.ganho) || 0), 0);
    const cadastrados = estado.lista.filter(i => i.status === 'cadastrado').length;
    const aviso = estado.aviso ? `<p class="ind-aviso ind-aviso-${esc(estado.aviso.tipo)}" role="${estado.aviso.tipo === 'erro' ? 'alert' : 'status'}">${esc(estado.aviso.texto)}</p>` : '';
    return `
      <section class="dash-card ind-convite">
        <h3 class="ind-titulo">Indique um amigo e ganhe dinheiro</h3>
        <p class="ind-texto">Convide seus amigos para organizarem comemorações na Love e receba uma comissão sobre o valor dos presentes recebidos. <button type="button" class="ind-saiba-mais" data-ind-saiba-mais aria-expanded="${estado.saibaMais}" aria-controls="ind-saiba-mais-texto">${estado.saibaMais ? 'Mostrar menos' : 'Saiba mais'}</button></p>
        <p class="ind-texto ind-saiba-mais-texto" id="ind-saiba-mais-texto"${estado.saibaMais ? '' : ' hidden'}>Quando o seu amigo criar a conta pelo seu convite e receber presentes pela Love, você ganha <strong>${pct(estado.comissao)}</strong> da comissão da Love em cada presente.</p>
        ${estado.ativo ? `
        <form class="ind-form" data-ind-form novalidate>
          <label class="field-label" for="ind-email">E-mail do amigo</label>
          <div class="ind-linha">
            <input type="email" id="ind-email" class="field-input" placeholder="email@exemplo.com" autocomplete="off" inputmode="email" value="${esc(estado.email)}" required>
            <button type="submit" class="btn-primary ind-enviar"${estado.enviando ? ' disabled' : ''}>${estado.enviando ? 'Enviando...' : 'Enviar convite'}</button>
          </div>
          ${aviso}
        </form>` : '<p class="ind-texto">As indicações estão pausadas no momento.</p>'}
      </section>

      <div class="ind-metricas">
        <div class="dash-card ind-metrica"><span class="ind-metrica-rotulo">Indicações enviadas</span><strong class="ind-metrica-valor">${estado.lista.length}</strong></div>
        <div class="dash-card ind-metrica"><span class="ind-metrica-rotulo">Amigos cadastrados</span><strong class="ind-metrica-valor">${cadastrados}</strong></div>
        <div class="dash-card ind-metrica"><span class="ind-metrica-rotulo">Você ganhou</span><strong class="ind-metrica-valor">${reais(total)}</strong></div>
      </div>

      <h3 class="ind-lista-titulo">Suas indicações</h3>
      <section class="dash-card love-tabela-caixa ind-lista">
        <div class="w-full overflow-x-auto">
          <table class="love-tabela w-full text-left border-collapse font-sans">
            <thead><tr><th>E-mail</th><th>Situação</th><th>Indicado em</th><th class="ind-num">Você ganhou</th></tr></thead>
            <tbody>${htmlLista()}</tbody>
          </table>
        </div>
      </section>`;
  }

  function desenhar() {
    const raiz = document.getElementById('indicar-raiz');
    if (raiz) raiz.innerHTML = html();
  }

  async function render() {
    estado.aviso = null;
    if (!estado.carregado) desenhar();
    await carregar().catch(() => { estado.indisponivel = true; estado.carregado = true; });
    desenhar();
  }

  /** @param {string} email */
  async function enviar(email) {
    const c = db();
    if (!c || estado.enviando) return;
    estado.email = email;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { estado.aviso = { tipo: 'erro', texto: ERROS.email_invalido }; desenhar(); return; }
    estado.enviando = true; estado.aviso = null; desenhar();
    try {
      const { data: r, error } = await c.rpc('criar_indicacao', { p_email: email });
      if (error) throw error;
      if (!r || !r.ok) { estado.aviso = { tipo: 'erro', texto: ERROS[(r && r.erro) || ''] || 'Não foi possível enviar agora. Tente de novo.' }; return; }
      const { data: sessao } = await c.auth.getSession();
      const token = sessao && sessao.session ? sessao.session.access_token : '';
      const resp = await fetch('/api/indicar-amigo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: r.id }),
      }).then(x => x.json()).catch(() => null);
      if (resp && resp.enviado) {
        estado.aviso = { tipo: 'ok', texto: `Convite enviado para ${email}.` };
        estado.email = '';
      } else if (resp && resp.motivo === 'enviado_recentemente') {
        estado.aviso = { tipo: 'ok', texto: `Você já convidou ${email} nas últimas 24 horas.` };
        estado.email = '';
      } else if (resp && resp.motivo === 'descadastrado') {
        estado.aviso = { tipo: 'erro', texto: 'Esse e-mail pediu para não receber mensagens da Love.' };
      } else {
        estado.aviso = { tipo: 'erro', texto: 'A indicação foi salva, mas o e-mail não saiu agora. Tente enviar de novo mais tarde.' };
      }
      await carregar();
    } catch (e) {
      estado.aviso = { tipo: 'erro', texto: 'Não foi possível enviar agora. Tente de novo.' };
    } finally {
      estado.enviando = false;
      desenhar();
    }
  }

  // Saiba mais: abre (e fecha) o texto logo abaixo, sem sair da página.
  document.addEventListener('click', (e) => {
    const alvo = e.target instanceof Element ? e.target.closest('[data-ind-saiba-mais]') : null;
    if (!alvo) return;
    estado.saibaMais = !estado.saibaMais;
    const campo = /** @type {HTMLInputElement|null} */ (document.getElementById('ind-email'));
    if (campo) estado.email = campo.value;
    desenhar();
  });

  document.addEventListener('submit', (e) => {
    const form = e.target instanceof HTMLFormElement && e.target.matches('[data-ind-form]') ? e.target : null;
    if (!form) return;
    e.preventDefault();
    const campo = /** @type {HTMLInputElement|null} */ (form.querySelector('#ind-email'));
    enviar(String(campo ? campo.value : '').trim().toLowerCase());
  });

  capturar();
  w.LoveIndicar = { render, vincular };
})();
