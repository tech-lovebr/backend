/* ==========================================================================
   LOVE ADMIN — Shell (sidebar + topbar) e guarda de autenticação
   Carregado por todas as páginas internas, sempre antes do script da página.
   ========================================================================== */

const NAV_SECTIONS = [
  {
    label: 'Visão geral',
    items: [
      { page: 'dashboard', href: 'dashboard.html', text: 'Dashboard', icon: 'grid' },
      {
        // O grupo só abre e fecha os filhos; não leva a nenhuma página.
        grupo: 'fornecedores', text: 'Fornecedores', icon: 'store',
        children: [
          { page: 'fornecedores', href: 'fornecedores.html', text: 'Cadastros' },
          { page: 'produtos', href: 'produtos.html', text: 'Produtos' },
          { page: 'planos', href: 'planos.html', text: 'Planos' }
        ]
      },
      {
        grupo: 'clientes', text: 'Anfitriões', icon: 'users',
        children: [
          { page: 'anfitrioes', href: 'anfitrioes.html', text: 'Cadastros' },
          { page: 'eventos', href: 'eventos.html', text: 'Eventos' }
        ]
      }
    ]
  },
  {
    label: 'Operação',
    items: [
      { page: 'financeiro', href: 'financeiro.html', text: 'Financeiro', icon: 'wallet' },
      { page: 'atendimento', href: 'atendimento.html', text: 'Atendimento', icon: 'chat', badge: 'tickets-abertos' },
      { page: 'verificacoes', href: 'verificacoes.html', text: 'Verificações', icon: 'identidade', badge: 'verificacoes-pendentes' },
      {
        grupo: 'settings', text: 'Operacional', icon: 'settings',
        children: [
          { page: 'custos', href: 'custos.html', text: 'Custos' },
          { page: 'servidor', href: 'servidor.html', text: 'Servidor' },
          { page: 'gateways', href: 'gateways.html', text: 'Gateways' },
          { page: 'emails', href: 'emails.html', text: 'E-mails' }
        ]
      }
    ]
  },
  {
    label: 'Vendas',
    items: [
      { page: 'servicos', href: 'servicos.html', text: 'Love Benefícios', icon: 'shield' },
      { page: 'viagens', href: 'viagens.html', text: 'Love Viagens', icon: 'plane' }
    ]
  },
  {
    label: 'CMS',
    items: [
      {
        grupo: 'conteudo', text: 'Conteúdo', icon: 'artigo',
        children: [
          { page: 'cms', href: 'cms.html', text: 'Blog' },
          { page: 'cms-notificacoes', href: 'cms-notificacoes.html', text: 'Notificações' },
          // Banners das homes dos anfitriões e dos fornecedores (abas na página).
          { page: 'banners', href: 'banners.html', text: 'Banners' },
          { page: 'cms-legal', href: 'cms-legal.html', text: 'Legal' },
          // Aulas do Hub (hub.love.com.br/workshops).
          { page: 'workshops', href: 'workshops.html', text: 'Workshops' }
        ]
      },
      // Central de ajuda dos anfitriões e dos fornecedores (abas na página).
      { page: 'ajuda', href: 'ajuda.html', text: 'Central de ajuda', icon: 'ajuda' }
    ]
  },
  {
    label: 'CRM',
    items: [
      // Captura e prospecção de leads de fornecedores (Google Maps e sites).
      { page: 'engine', href: 'engine.html', text: 'Prospect Engine', icon: 'alvo' },
      // Indicar um amigo dos anfitriões: % de comissão e quem indicou quem (migration 141).
      { page: 'indicacoes', href: 'indicacoes.html', text: 'Indicações', icon: 'indicacao' }
    ]
  }
];

// Ícones no mesmo traço do sidebar do B2B (Tabler outline, stroke 1.6).
const ICONS = {
  indicacao: '<path d="M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0" /><path d="M6 21v-2a4 4 0 0 1 4 -4h4" /><path d="M15 19l2 2l4 -4" />',
  alvo: '<path d="M12 12m-1 0a1 1 0 1 0 2 0a1 1 0 1 0 -2 0" /><path d="M12 7a5 5 0 1 0 5 5" /><path d="M13 3.055a9 9 0 1 0 7.941 7.945" /><path d="M15 6v3h3l3 -3h-3v-3z" /><path d="M15 9l-3 3" />',
  grid: '<path d="M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" /><path d="M14 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4" />',
  store: '<path d="M3 21l18 0" /><path d="M3 7v1a3 3 0 0 0 6 0v-1m0 1a3 3 0 0 0 6 0v-1m0 1a3 3 0 0 0 6 0v-1h-18l2 -4h14l2 4" /><path d="M5 21l0 -10.15" /><path d="M19 21l0 -10.15" /><path d="M9 21v-4a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v4" />',
  users: '<path d="M9 7m-4 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0" /><path d="M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /><path d="M21 21v-2a4 4 0 0 0 -3 -3.85" />',
  calendar: '<path d="M4 5m0 2a2 2 0 0 1 2 -2h12a2 2 0 0 1 2 2v12a2 2 0 0 1 -2 2h-12a2 2 0 0 1 -2 -2z" /><path d="M16 3l0 4" /><path d="M8 3l0 4" /><path d="M4 11l16 0" /><path d="M8 15h2v2h-2z" />',
  wallet: '<path d="M17 8v-3a1 1 0 0 0 -1 -1h-10a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1 -1 1h-12a2 2 0 0 1 -2 -2v-12" /><path d="M20 12v4h-4a2 2 0 0 1 0 -4h4" />',
  identidade: '<path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3z" /><path d="M9 10m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" /><path d="M15 8l2 0" /><path d="M15 12l2 0" /><path d="M7 16l10 0" />',
  menu: '<path d="M4 6l16 0" /><path d="M4 12l16 0" /><path d="M4 18l16 0" />',
  shield: '<path d="M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06" /><path d="M15 19l2 2l4 -4" />',
  plane: '<path d="M16 10h4a2 2 0 0 1 0 4h-4l-4 7h-3l2 -7h-4l-2 2h-3l2 -4l-2 -4h3l2 2h4l-2 -7h3z" />',
  banner: '<path d="M15 8h.01" /><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z" /><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5" /><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3" />',
  artigo: '<path d="M19 3v18h-14a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2z" /><path d="M7 7h8" /><path d="M7 11h8" /><path d="M7 15h5" />',
  ajuda: '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0" /><path d="M12 17l0 .01" /><path d="M12 13.5a1.5 1.5 0 0 1 1 -1.5a2.6 2.6 0 1 0 -3 -4" />',
  legal: '<path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M5 8v-3a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2h-5" /><path d="M3 13h6" /><path d="M6 10v6" />',
  sino: '<path d="M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6" /><path d="M9 17v1a3 3 0 0 0 6 0v-1" />',
  chat: '<path d="M3 7a2 2 0 0 1 2 -2h14a2 2 0 0 1 2 2v10a2 2 0 0 1 -2 2h-14a2 2 0 0 1 -2 -2v-10z" /><path d="M3 7l9 6l9 -6" />',
  settings: '<path d="M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z" /><path d="M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0" />',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
}

const CHEVRON = '<svg class="sidebar-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6" /></svg>';

/* ----------------------------------------------------- Guarda de sessão */

/**
 * Exige sessão válida E registro ativo na tabela `admins`.
 * Ter conta no Supabase não basta: um fornecedor ou um casal logado que
 * tentasse abrir o Admin cai fora aqui (e o banco também o bloquearia).
 * Páginas aguardam `window.adminReady` antes de consultar dados.
 */
window.adminReady = (async () => {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (!session) {
    window.location.replace('login.html');
    return null;
  }

  // A tabela admins fica longe (cada consulta ~0,3s). A verificação feita
  // há menos de 10 minutos nesta aba vale: a página já busca os dados e a
  // confirmação roda por trás. O banco continua barrando quem não é admin.
  const CHAVE_ADMIN = 'love-admin-verificado';
  const verificar = async () => {
    const { data: admin, error } = await supabaseClient
      .from('admins')
      .select('id, name, email, role, active')
      .eq('id', session.user.id)
      .maybeSingle();
    if (error) console.error('[admin] não foi possível verificar o papel de administrador:', error.message);
    if (!admin || !admin.active) {
      try { sessionStorage.removeItem(CHAVE_ADMIN); } catch (e) { /* ignora */ }
      await supabaseClient.auth.signOut();
      window.location.replace('login.html?erro=sem-acesso');
      return null;
    }
    try { sessionStorage.setItem(CHAVE_ADMIN, JSON.stringify({ id: session.user.id, em: Date.now(), admin })); } catch (e) { /* ignora */ }
    return admin;
  };

  let guardado = null;
  try { guardado = JSON.parse(sessionStorage.getItem(CHAVE_ADMIN) || 'null'); } catch (e) { /* ignora */ }
  let admin;
  if (guardado && guardado.id === session.user.id && Date.now() - guardado.em < 10 * 60 * 1000) {
    admin = guardado.admin;
    verificar(); // confirma por trás
  } else {
    admin = await verificar();
    if (!admin) return null;
  }

  window.adminUser = { ...admin, email: admin.email || session.user.email };
  return window.adminUser;
})();

/* --------------------------------------------------------- Renderização */

document.addEventListener('DOMContentLoaded', async () => {
  const admin = await window.adminReady;
  if (!admin) return;

  // Sem a faixa azul em degradê: fundo normal e títulos na cor da sidebar (#181D24).
  renderSidebar();
  renderTopbar(admin);
  renderHeaderBar();
  vigiarAperto();
  document.body.classList.add('is-ready');
  refreshTicketBadge();
  refreshVerificacoesBadge();
});

/* Menu só com ícones quando falta espaço: se uma tabela da página não cabe
   (as colunas ficam espremidas e cortadas), o menu lateral encolhe para os
   ícones e devolve a largura ao conteúdo. Passando o mouse, ele abre por cima.
   Volta ao normal quando a janela cresce de novo. Só no computador (acima de
   1024px); abaixo disso o menu já é escondido. */
function vigiarAperto() {
  const corpo = document.body;
  let larguraQueApertou = 0;
  const apertado = () => [...document.querySelectorAll('.admin-content .table-wrap')]
    .some(w => w.offsetParent && w.scrollWidth > w.clientWidth + 2);
  const conferir = () => {
    if (window.innerWidth <= 1024) { corpo.classList.remove('sidebar-compacta'); return; }
    if (!corpo.classList.contains('sidebar-compacta')) {
      if (apertado()) { corpo.classList.add('sidebar-compacta'); larguraQueApertou = window.innerWidth; }
      return;
    }
    // Janela maior do que quando apertou: tenta o menu completo e desiste se apertar de novo.
    if (window.innerWidth >= larguraQueApertou + 60) {
      corpo.classList.remove('sidebar-compacta');
      if (apertado()) corpo.classList.add('sidebar-compacta');
      larguraQueApertou = window.innerWidth;
    }
  };
  let espera = null;
  const depois = () => { clearTimeout(espera); espera = setTimeout(conferir, 120); };
  window.addEventListener('resize', depois);
  const conteudo = document.querySelector('.admin-content');
  if (conteudo) new MutationObserver(depois).observe(conteudo, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
  depois();
}

function renderSidebar() {
  const host = document.getElementById('admin-sidebar');
  if (!host) return;

  const current = document.body.dataset.page;

  const item = (dados) => `
    <a class="admin-nav-item ${dados.page === current ? 'is-active' : ''}" href="${dados.href}" title="${dados.text}">
      <span class="admin-nav-icon-box">${icon(dados.icon)}</span>
      <span class="admin-nav-text">${dados.text}</span>
      ${dados.badge ? `<span class="admin-nav-badge" id="${dados.badge}" hidden></span>` : ''}
    </a>`;

  /* O grupo navega e abre: o rótulo é um link para o próprio dashboard e a
     seta ao lado é um botão separado, que só mostra e esconde os filhos.
     Fundir os dois obrigaria a escolher entre navegar e expandir. */
  const grupo = (dados) => {
    // Já nasce aberto quando a página atual é uma das filhas — senão você
    // estaria numa tela sem nada no menu indicando onde está.
    const aberto = dados.children.some(f => f.page === current) || (dados.grupo === 'conteudo' && current === 'cms-artigo');
    // A linha inteira abre e fecha os filhos.
    return `
      <div class="admin-nav-grupo-linha">
        <button type="button" class="admin-nav-item admin-nav-grupo-link admin-nav-grupo-toggle ${aberto ? 'is-open' : ''}"
                data-grupo="${dados.grupo}" aria-expanded="${aberto}" title="${dados.text}">
          <span class="admin-nav-icon-box">${icon(dados.icon)}</span>
          <span class="admin-nav-text">${dados.text}</span>
          ${CHEVRON}
        </button>
      </div>
      <div class="admin-nav-children" data-filhos="${dados.grupo}" ${aberto ? '' : 'hidden'}>
        ${dados.children.map(f => `
          <a class="admin-nav-subitem ${f.page === current ? 'is-active' : ''}" href="${f.href}">${f.text}</a>
        `).join('')}
      </div>`;
  };

  const sections = NAV_SECTIONS.map(section => `
    <p class="admin-nav-label">${section.label}</p>
    ${section.items.map(i => (i.grupo ? grupo(i) : item(i))).join('')}
  `).join('');

  host.innerHTML = `
    <a href="dashboard.html" class="admin-sidebar-brand" aria-label="Love Admin, ir para o Dashboard">
      <img src="assets/love-logo-tinta.svg?v=1" alt="Love" class="marca-logo"><em class="marca-etiqueta">Admin</em>
    </a>
    <nav class="admin-nav">${sections}</nav>
    ${perfilDoRodape(window.adminUser || {})}`;
  ligarPerfil(host);


  host.querySelectorAll('[data-grupo]').forEach(botao => {
    botao.addEventListener('click', () => {
      const filhos = host.querySelector(`[data-filhos="${botao.dataset.grupo}"]`);
      const abrindo = filhos.hidden;
      filhos.hidden = !abrindo;
      botao.classList.toggle('is-open', abrindo);
      botao.setAttribute('aria-expanded', String(abrindo));
    });
  });

  const backdrop = document.getElementById('sidebar-backdrop');
  if (backdrop) {
    backdrop.addEventListener('click', () => {
      host.classList.remove('is-open');
      backdrop.classList.remove('is-open');
    });
  }
}

/**
 * Barra de título no topo do conteúdo — mesmo formato da .b2b-header-bar do
 * Portal do Fornecedor: fundo claro, sangrando até as bordas do conteúdo.
 */
function renderHeaderBar() {
  const content = document.querySelector('.admin-content');
  if (!content || content.querySelector('.admin-header-bar')) return;

  // Uma página pode apontar para o site que ela administra (data-title-link);
  // o ícone abre em outra aba, com rel de segurança.
  const link = document.body.dataset.titleLink;
  const atalho = link ? `
    <a class="header-bar-link" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer"
       title="Abrir ${escapeHtml(link.replace(/^https?:\/\//, ''))}" aria-label="Abrir site em nova aba">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6" />
        <path d="M11 13l9 -9" /><path d="M15 4h5v5" />
      </svg>
    </a>` : '';

  // Página de dentro de outra (ex.: um artigo do Blog): ícone de voltar à
  // esquerda do título, apontando para data-voltar.
  const voltar = document.body.dataset.voltar ? `
    <a class="header-bar-voltar" href="${escapeHtml(document.body.dataset.voltar)}" title="Voltar" aria-label="Voltar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6l6 6" /></svg>
    </a>` : '';

  const barra = document.createElement('div');
  barra.className = 'admin-header-bar';
  barra.innerHTML = `
    <div class="header-bar-titulo">
      ${voltar}
      ${document.body.dataset.title === '' ? '' : `<h1>${escapeHtml(document.body.dataset.title || 'Painel')}</h1>`}
      ${atalho}
    </div>
    <div class="admin-header-actions" id="header-actions"></div>`;
  content.prepend(barra);
}

/* Iniciais do avatar — mesma regra do Hub (B2B/js/utils.js avatarInitials)
   e da plataforma (js/app.js avatarIniciais): primeira letra das duas
   primeiras palavras. "Victor Maranhão" → VM; vazio → "?". */
function iniciaisDoAvatar(nome) {
  const letras = String(nome || '').trim().split(/\s+/)
    .map(palavra => (palavra.match(/[\p{L}\p{N}]/u) || [''])[0])
    .filter(Boolean).slice(0, 2).join('').toLocaleUpperCase('pt-BR');
  return letras || '?';
}

/** @param {{ name?: string, email?: string }} admin */
function renderTopbar(admin) {
  const host = document.getElementById('admin-topbar');
  if (!host) return;

  host.innerHTML = `
    <button type="button" class="btn btn-ghost btn-sm btn-sidebar-toggle" id="btn-toggle-sidebar" aria-label="Abrir menu">
      ${icon('menu')}
    </button>`;


  host.querySelector('#btn-toggle-sidebar').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('admin-sidebar')?.classList.toggle('is-open');
    document.getElementById('sidebar-backdrop')?.classList.toggle('is-open');
  });

}

/* Perfil no rodapé do menu (como na referência): avatar com as iniciais,
   nome e e-mail; o menu abre para cima. */
function perfilDoRodape(admin) {
  const nome = admin.name || (admin.email || 'Administrador').split('@')[0];
  return `
    <div class="admin-user sidebar-perfil sidebar-perfil-rodape">
      <div class="admin-user-menu" id="user-menu" hidden>
        <p class="admin-user-menu-email">${escapeHtml(admin.email || '')}</p>
        <a href="configuracoes.html" class="admin-user-menu-item">Configurações</a>
        <a href="funcoes.html" class="admin-user-menu-item">Funções</a>
        <a href="https://love.com.br" target="_blank" rel="noopener noreferrer" class="admin-user-menu-item admin-user-menu-externo">
          Homepage
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6"/><path d="M11 13l9 -9"/><path d="M15 4h5v5"/></svg>
        </a>
        <button type="button" class="admin-user-menu-item" id="btn-logout">Sair</button>
      </div>
      <button type="button" class="sidebar-perfil-botao" id="btn-user-menu" aria-haspopup="true" aria-expanded="false" title="${escapeHtml(admin.email || '')}">
        <span class="perfil-avatar">${escapeHtml(iniciaisDoAvatar(admin.name || admin.email))}</span>
        <span class="perfil-textos">
          <span class="perfil-nome">${escapeHtml(nome)}</span>
          <span class="perfil-email">${escapeHtml(admin.email || '')}</span>
        </span>
        <svg class="perfil-seletor" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 9l4 -4l4 4"/><path d="M16 15l-4 4l-4 -4"/></svg>
      </button>
    </div>`;
}

function ligarPerfil(host) {
  const botaoMenu = host.querySelector('#btn-user-menu');
  const menu = /** @type {HTMLElement} */ (host.querySelector('#user-menu'));
  if (!botaoMenu || !menu) return;
  const fecharMenu = () => {
    menu.hidden = true;
    botaoMenu.setAttribute('aria-expanded', 'false');
  };
  botaoMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    botaoMenu.setAttribute('aria-expanded', String(!menu.hidden));
  });
  menu.addEventListener('click', e => e.stopPropagation());
  document.addEventListener('click', fecharMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharMenu(); });
  host.querySelector('#btn-logout').addEventListener('click', async () => {
    try { sessionStorage.removeItem('love-admin-verificado'); } catch (e) { /* ignora */ }
    await supabaseClient.auth.signOut();
    window.location.replace('login.html');
  });
}

/** Solicitações de verificação em análise (identidade do anfitrião e empresa do fornecedor). */
async function refreshVerificacoesBadge() {
  const el = document.getElementById('verificacoes-pendentes');
  if (!el) return;
  const [a, b] = await Promise.all([
    supabaseClient.from('verificacoes_identidade').select('cliente_id', { count: 'exact', head: true }).eq('status', 'em_analise'),
    supabaseClient.from('verificacoes_conta').select('id', { count: 'exact', head: true }).eq('status', 'em_analise')
  ]);
  const total = (a.count || 0) + (b.count || 0);
  el.textContent = total > 99 ? '99+' : String(total);
  el.hidden = !total;
}

/** Contador de chamados abertos no menu lateral. */
async function refreshTicketBadge() {
  const el = document.getElementById('tickets-abertos');
  if (!el) return;

  const { count, error } = await supabaseClient
    .from('tickets')
    .select('id', { count: 'exact', head: true })
    .in('status', ['aberto', 'em_andamento']);

  if (error || !count) return;
  el.textContent = count > 99 ? '99+' : count;
  el.hidden = false;
}

/* Ícone de cada caixa de números, escolhido pelo título (TPV, custo,
   faturamento...). As caixas são redesenhadas a cada filtro, então um
   observador marca de novo sempre que elas mudam. */
const ICONE_DO_KPI = [
  [/tpv/i, 'tpv'],
  [/custo|mês passado/i, 'custo'],
  [/média/i, 'media'],
  [/faturamento/i, 'faturamento'],
  [/lucro/i, 'lucro'],
  [/repasse/i, 'repasse']
];
function marcarIconesDosKpis() {
  document.querySelectorAll('.kpi-grid > .kpi').forEach(kpi => {
    const titulo = kpi.querySelector('.kpi-label')?.textContent || '';
    const achado = ICONE_DO_KPI.find(([regra]) => regra.test(titulo));
    const icone = achado ? achado[1] : 'grafico';
    if (kpi.dataset.icone !== icone) kpi.dataset.icone = icone;
  });
}
document.addEventListener('DOMContentLoaded', () => {
  marcarIconesDosKpis();
  new MutationObserver(marcarIconesDosKpis).observe(document.body, { childList: true, subtree: true });
});

/* Tabelas até o fim da tela (mesmo padrão de Meus convidados na plataforma):
   a última caixa de tabela da página desce até perto do fim da tela, mesmo
   vazia, com a paginação embaixo, e as linhas finas continuam abaixo do
   último item — mostra que ali cabem novos itens. */
function visivel(el) { return !!(el && el.offsetParent !== null && getComputedStyle(el).visibility !== 'hidden'); }

/** É a última coisa visível da página? (nada visível depois dela até o fim do conteúdo) */
function ehUltimaDaPagina(el) {
  const conteudo = el.closest('.admin-content');
  if (!conteudo) return false;
  for (let no = el; no && no !== conteudo; no = no.parentElement) {
    for (let irmao = no.nextElementSibling; irmao; irmao = irmao.nextElementSibling) {
      if (visivel(irmao) && irmao.getBoundingClientRect().height > 0) return false;
    }
  }
  return true;
}

function esticarTabelas() {
  document.querySelectorAll('.admin-content .table-card').forEach(card => {
    const wrap = card.querySelector(':scope > .table-wrap');
    const esticar = wrap && visivel(card) && ehUltimaDaPagina(card);
    card.classList.toggle('tabela-ate-o-fim', !!esticar);
    if (!esticar) { card.style.minHeight = ''; return; }

    const conteudo = card.closest('.admin-content');
    const rodape = document.querySelector(".admin-main > .admin-footer");
    const respiro = (parseFloat(getComputedStyle(conteudo).paddingBottom) || 24) + (rodape ? rodape.getBoundingClientRect().height : 0);
    const topo = card.getBoundingClientRect().top + window.scrollY;
    const altura = Math.max(320, Math.floor(window.innerHeight - topo - respiro));
    card.style.minHeight = `${altura}px`;

    // Onde terminam as linhas de verdade, e a altura de uma linha comum.
    const linhas = [...wrap.querySelectorAll('tbody > tr')].filter(visivel);
    const ultima = linhas[linhas.length - 1];
    const cabeca = wrap.querySelector('thead');
    const base = wrap.getBoundingClientRect().top;
    const fim = ultima ? ultima.getBoundingClientRect().bottom - base : (cabeca ? cabeca.getBoundingClientRect().bottom - base : 0);
    const comum = linhas.filter(tr => !tr.classList.contains('no-hover') && !tr.querySelector('td[colspan]'));
    const alturaDaLinha = comum.length ? Math.round(comum[comum.length - 1].getBoundingClientRect().height) : 49;
    wrap.style.setProperty('--fim-das-linhas', `${Math.round(fim)}px`);
    wrap.style.setProperty('--altura-da-linha', `${alturaDaLinha || 49}px`);
  });
}

let esticarAgendado = false;
function agendarEsticarTabelas() {
  if (esticarAgendado) return;
  esticarAgendado = true;
  requestAnimationFrame(() => { esticarAgendado = false; esticarTabelas(); });
}
document.addEventListener('DOMContentLoaded', () => {
  agendarEsticarTabelas();
  new MutationObserver(agendarEsticarTabelas).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  window.addEventListener('resize', agendarEsticarTabelas);
  window.addEventListener('load', agendarEsticarTabelas);
});

/* Versão do Admin, no padrão oficial de versões (SemVer: MAIOR.MENOR.CORREÇÃO).
   A cada atualização publicada, sobe um número:
     • CORREÇÃO (1.0.0 → 1.0.1): conserto ou ajuste visual, nada novo;
     • MENOR    (1.0.1 → 1.1.0): função ou tela nova, sem quebrar o que existe;
     • MAIOR    (1.1.0 → 2.0.0): mudança que muda o jeito de usar o Admin.
   Ao subir MENOR, a CORREÇÃO volta a 0; ao subir MAIOR, as duas voltam a 0. */
const VERSAO_ADMIN = '1.24.1';

/* Rodapé igual ao do Hub e da plataforma: © Love Hub Ltda + "Feito com
   amor…" à esquerda e, no lugar de Privacidade/Termos, a versão do Admin. */
document.addEventListener('DOMContentLoaded', () => {
  const main = document.querySelector('.admin-main');
  if (!main || main.querySelector(':scope > .admin-footer')) return;
  const rodape = document.createElement('footer');
  rodape.className = 'admin-footer';
  rodape.innerHTML = `
    <p>© ${new Date().getFullYear()} Love Hub Ltda. Feito com amor para momentos inesquecíveis.</p>
    <span class="admin-footer-versao" title="Versão do Admin">Versão ${VERSAO_ADMIN}</span>`;
  main.appendChild(rodape);
  agendarEsticarTabelas();
});

/* Dicas ao passar o mouse: caixinha branca da Love (a mesma do sino de
   Notificações da plataforma), nunca a caixinha do navegador. Vale para tudo
   do Admin: atributo title, <title> dentro de SVG (pontos de gráfico) e
   data-dica. Na primeira passada o texto vira data-dica e o title some, para
   o navegador não mostrar a dele por cima. */
(function ligarDicasDoAdmin() {
  let dica = null;
  let alvoAtual = null;

  function textoDe(el) {
    if (el.dataset && el.dataset.dica) return el.dataset.dica;
    const t = el.getAttribute('title');
    if (t) {
      el.removeAttribute('title');
      if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', t);
      el.setAttribute('data-dica', t);
      return t;
    }
    const filho = Array.from(el.children || []).find(c => c.tagName && c.tagName.toLowerCase() === 'title');
    if (filho) {
      const texto = filho.textContent.trim();
      filho.remove();
      if (texto) el.setAttribute('data-dica', texto);
      return texto;
    }
    return '';
  }

  function alvoDe(no) {
    for (let el = no instanceof Element ? no : null; el && el !== document.body; el = el.parentElement) {
      if (el.hasAttribute('data-dica') || el.hasAttribute('title')) return el;
      if (Array.from(el.children).some(c => c.tagName.toLowerCase() === 'title')) return el;
    }
    return null;
  }

  function esconder() {
    alvoAtual = null;
    if (dica) dica.classList.remove('is-visivel');
  }

  function mostrar(alvo) {
    const texto = textoDe(alvo);
    if (!texto) return;
    alvoAtual = alvo;
    if (!dica) {
      dica = document.createElement('div');
      dica.className = 'love-dica';
      dica.setAttribute('role', 'tooltip');
      document.body.appendChild(dica);
    }
    dica.textContent = texto;
    dica.classList.add('is-visivel');
    const r = alvo.getBoundingClientRect();
    const d = dica.getBoundingClientRect();
    let top = r.top - d.height - 8;
    if (top < 8) top = r.bottom + 8;
    const left = Math.max(8, Math.min(r.left + r.width / 2 - d.width / 2, window.innerWidth - d.width - 8));
    dica.style.top = `${top}px`;
    dica.style.left = `${left}px`;
  }

  document.addEventListener('mouseover', e => {
    const alvo = alvoDe(e.target);
    if (alvo && alvo !== alvoAtual) mostrar(alvo);
    else if (!alvo && alvoAtual) esconder();
  });
  document.addEventListener('mouseout', e => {
    if (!alvoAtual) return;
    const para = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (!para || !alvoAtual.contains(para)) esconder();
  });
  document.addEventListener('focusin', e => {
    const alvo = alvoDe(e.target);
    if (alvo && e.target.matches && e.target.matches(':focus-visible')) mostrar(alvo);
  });
  document.addEventListener('focusout', esconder);
  document.addEventListener('click', esconder, true);
  window.addEventListener('scroll', esconder, true);
})();
