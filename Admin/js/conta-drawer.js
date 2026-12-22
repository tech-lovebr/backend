/* ==========================================================================
   LOVE ADMIN — Drawer de conta (único)

   Um cadastro é a mesma pessoa vista de três lugares: Últimos cadastros no
   dashboard, Cadastros de B2B e Cadastros de Anfitriões. Antes cada página
   desenhava o seu próprio painel; agora as três chamam ContaDrawer.abrir(),
   então o que aparece é literalmente o mesmo HTML.

   A origem, o provedor e o horário exato vêm de auth.users pela
   admin_listar_contas() (SECURITY DEFINER) — a tabela de autenticação não é
   exposta pela API. O resto vem das tabelas de perfil.
   ========================================================================== */

const ORIGENS = {
  b2b: { rotulo: 'Fornecedor', badge: 'badge-info', plataforma: 'Fornecedores' },
  anfitriao: { rotulo: 'Anfitrião', badge: 'badge-success', plataforma: 'Plataforma principal' },
  sem_origem: { rotulo: 'Sem origem', badge: 'badge-danger', plataforma: 'Não identificada' }
};

const PROVEDORES = {
  email: 'E-mail e senha (padrão)',
  google: 'Google',
  apple: 'Apple',
  desconhecido: 'Não informado'
};

/* Selo ao lado do e-mail, de como o endereço foi verificado: "Google Check"
   quando a conta foi criada pelo Google (o Google garante o e-mail na hora);
   "E-mail Check" quando a pessoa se cadastrou com e-mail e clicou no link de
   confirmação; sem isso, "Não verificado". Vem do provedor e da confirmação
   guardados em auth.users, então vale também para as contas antigas. */
function seloDaConta(c) {
  if (c.provedor === 'google') return '<span class="selo-verificado selo-google">Google Check</span>';
  if (c.provedor === 'apple') return '<span class="selo-verificado selo-google">Apple Check</span>';
  if (c.provedor === 'desconhecido' || c.email_confirmado == null) return '';
  return c.email_confirmado
    ? '<span class="selo-verificado">E-mail Check</span>'
    : '<span class="selo-verificado selo-pendente">Não verificado</span>';
}

/** Data e hora completas — para saber o momento exato do cadastro. */
function dataHoraCompleta(valor) {
  if (!valor) return null;
  const dt = new Date(valor);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

/** Linha de "rótulo: valor" só quando há valor. */
function linhaOpcional(rotulo, valor) {
  const texto = String(valor ?? '').trim();
  if (!texto) return '';
  return `
    <div class="dados-linha">
      <span class="rotulo">${escapeHtml(rotulo)}</span>
      <span class="valor">${escapeHtml(texto)}</span>
    </div>`;
}

/** Linha que sempre aparece e cujo valor já vem como HTML (campos de edição). */
function linhaFixa(rotulo, html) {
  return `
    <div class="dados-linha">
      <span class="rotulo">${escapeHtml(rotulo)}</span>
      <span class="valor">${html}</span>
    </div>`;
}

/* --------------------------------------------------- Dispositivo e navegador

   auth.users não guarda nada disso. Vem de duas fontes, nessa ordem:

   1. o metadado gravado no momento do cadastro — exato, mas só existe para
      quem se cadastrou depois de a captura entrar no ar;
   2. o user_agent da sessão mais recente — aproximado: é o último aparelho
      usado, não necessariamente o do cadastro, e some quando a sessão expira.

   Quando o dado é da segunda fonte, o drawer diz isso em vez de fingir
   precisão que não tem. */

const APARELHOS = { mobile: 'Celular', tablet: 'Tablet', desktop: 'Computador' };

function aparelhoDoUserAgent(ua) {
  if (/ipad|tablet/i.test(ua)) return 'tablet';
  if (/mobile|android|iphone|ipod/i.test(ua)) return 'mobile';
  return 'desktop';
}

function navegadorDoUserAgent(ua) {
  if (/edg\//i.test(ua)) return 'Edge';
  if (/opr\/|opera/i.test(ua)) return 'Opera';
  if (/samsungbrowser/i.test(ua)) return 'Samsung Internet';
  if (/firefox|fxios/i.test(ua)) return 'Firefox';
  if (/chrome|crios/i.test(ua)) return 'Chrome';   // CriOS = Chrome no iPhone
  if (/safari/i.test(ua)) return 'Safari';
  return null;
}

function acessoDaConta(c) {
  const juntar = (aparelho, navegador) =>
    [APARELHOS[aparelho] || aparelho, navegador].filter(Boolean).join(' · ');

  if (c.dispositivo || c.navegador) {
    return { texto: juntar(c.dispositivo, c.navegador), exato: true };
  }

  if (!c.user_agent) return null;

  return {
    texto: juntar(aparelhoDoUserAgent(c.user_agent), navegadorDoUserAgent(c.user_agent)),
    exato: false
  };
}

/** Último aparelho: o que o site/Hub gravou (modelo · sistema · navegador);
 *  sem isso, o que dá para tirar do user agent da sessão mais recente. */
function ultimoAparelho(c) {
  if (c.ultimo_aparelho) return c.ultimo_aparelho;
  const ua = c.user_agent;
  if (!ua) return null;
  const ios = ua.match(/(iPhone|iPad|iPod).*?OS (\d+)[_.](\d+)/);
  const android = ua.match(/Android (\d+)(?:[.\d]*)?; (?:[a-z]{2}-[a-z]{2}; )?([^;)]+?)(?: Build|\))/i);
  const sistema = ios ? `${ios[1]} · iOS ${ios[2]}.${ios[3]}`
    : android ? [android[2] !== 'K' ? android[2].trim() : '', `Android ${android[1]}`].filter(Boolean).join(' · ')
    : /Windows NT/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'Mac'
    : APARELHOS[aparelhoDoUserAgent(ua)];
  return [sistema, navegadorDoUserAgent(ua)].filter(Boolean).join(' · ');
}

const ContaDrawer = (() => {
  // Nos Cadastros o painel abre na mesma caixa da tabela (emLinha); no
  // Dashboard continua como pop-up.
  let alvoEmLinha = null;
  function emLinha(cfg) { alvoEmLinha = cfg; }
  const abrirPainel = (opcoes) => Drawer.open({ ...opcoes, emLinha: alvoEmLinha });

  let CONTAS = null;
  let DADOS = null;
  let carregando = null;

  /** O dashboard já carrega tudo isso para os KPIs — reaproveita em vez de buscar de novo. */
  function semear({ contas, dados }) {
    if (contas) CONTAS = contas;
    if (dados) DADOS = dados;
  }

  async function carregar() {
    if (CONTAS && DADOS) return;
    if (carregando) return carregando;

    carregando = (async () => {
      const [contas, fornecedores, clientes, eventos, carteira, contratos, convidados, presentes, produtos] =
        await Promise.all([
          CONTAS ? { data: CONTAS } : supabaseClient.rpc('admin_listar_contas'),
          safeSelect('fornecedores', '*'),
          safeSelect('clientes', '*'),
          safeSelect('eventos', '*'),
          safeSelect('wallet_transactions', 'fornecedor_id, type, amount, created_at'),
          safeSelect('contracts', 'fornecedor_id, valor_total, status, created_at'),
          safeSelect('convidados', 'evento_id, cliente_id, status, extra'),
          safeSelect('presentes', 'evento_id, cliente_id, valor, status'),
          safeSelect('products', '*')
        ]);

      CONTAS = contas.data || [];
      DADOS = {
        fornecedores: fornecedores.data,
        clientes: clientes.data,
        eventos: eventos.data,
        carteira: carteira.data,
        contratos: contratos.data,
        convidados: convidados.data,
        presentes: presentes.data,
        produtos: produtos.data
      };
    })();

    await carregando;
    carregando = null;
  }

  /**
   * Quando a admin_listar_contas() não responde (migration 015 ainda não
   * rodada, por exemplo), monta o mínimo a partir da tabela de perfil para o
   * drawer abrir mesmo assim, em vez de não abrir nada.
   */
  function contaDeReserva(id) {
    const f = (DADOS.fornecedores || []).find(x => x.id === id);
    if (f) return { id, nome: f.company_name, email: f.email, origem: 'b2b', provedor: 'desconhecido', criado_em: f.created_at };

    const c = (DADOS.clientes || []).find(x => x.id === id);
    if (c) return { id, nome: c.couple_name, email: c.email, origem: 'anfitriao', provedor: 'desconhecido', criado_em: c.created_at };

    return null;
  }

  async function abrir(idOuConta) {
    if (!idOuConta) return;

    // Abrir outra conta sempre começa em leitura: o modo de edição é do
    // cadastro que estava aberto, não do drawer.
    EDITANDO = false;

    await carregar();

    const conta = typeof idOuConta === 'string'
      ? (CONTAS.find(c => c.id === idOuConta) || contaDeReserva(idOuConta))
      : idOuConta;

    if (!conta) {
      toast('Não foi possível carregar esta conta.');
      return;
    }

    desenhar(conta);
  }

  /* Data de nascimento pedida no cadastro: clientes.birthday (anfitrião) ou
     fornecedores.birthday (Hub); "AAAA-MM-DD" vira "DD/MM/AAAA". */
  function dataDeNascimento(c) {
    const cad = c.origem === 'b2b'
      ? (DADOS?.fornecedores || []).find(x => x.id === c.id)
      : (DADOS?.clientes || []).find(x => x.id === c.id);
    const valor = String(cad?.birthday || cad?.data_nascimento || '').trim();
    if (!valor) return null;
    const iso = valor.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? `${iso[3]}/${iso[2]}/${iso[1]}` : valor;
  }

  /** "DD/MM/AAAA" vira "DD/MM/AAAA (34 anos)"; data inválida fica como está. */
  function nascimentoComIdade(texto) {
    const m = String(texto || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!m) return texto;
    const dia = Number(m[1]), mes = Number(m[2]), ano = Number(m[3]);
    const nascimento = new Date(ano, mes - 1, dia);
    if (nascimento.getFullYear() !== ano || nascimento.getMonth() !== mes - 1 || nascimento.getDate() !== dia) return texto;
    const hoje = new Date();
    const jaFez = hoje.getMonth() + 1 > mes || (hoje.getMonth() + 1 === mes && hoje.getDate() >= dia);
    const idade = hoje.getFullYear() - ano - (jaFez ? 0 : 1);
    if (idade < 0 || idade > 130) return texto;
    return `${texto} (${idade} ${idade === 1 ? 'ano' : 'anos'})`;
  }

  /* ------------------------------------------------- Edição do cadastro

     O cabeçalho ganha "Editar": os campos que o Admin pode corrigir viram
     caixas na própria linha, sem trocar de tela. O que não se edita daqui
     (e-mail, datas de acesso, UID) continua texto — mudar e-mail é mexer na
     autenticação, não no cadastro. */

  let EDITANDO = false;

  const CAMPOS_EDITAVEIS = [
    { id: 'razao_social', rotulo: 'Razão social', tipo: 'texto', placeholder: 'Razão social da empresa' },
    { id: 'cnpj', rotulo: 'CNPJ', tipo: 'texto', placeholder: '00.000.000/0000-00' },
    { id: 'contact_name', rotulo: 'Responsável', tipo: 'texto', placeholder: 'Nome do responsável' },
    { id: 'category', rotulo: 'Categoria', tipo: 'categoria' }
  ];

  /* No Dashboard (painel fora da página da conta), o nome leva ao cadastro
     completo: fornecedor em Fornecedores, anfitrião em Anfitriões. */
  function nomeComLink(c, texto) {
    const pagina = c.origem === 'b2b' ? 'fornecedores.html' : c.origem === 'anfitriao' ? 'anfitrioes.html' : '';
    if (alvoEmLinha || !pagina) return escapeHtml(texto);
    return `<a class="dados-link" href="${pagina}?conta=${encodeURIComponent(c.id)}">${escapeHtml(texto)}</a>`;
  }

  const fornecedorDe = id => (DADOS?.fornecedores || []).find(x => x.id === id);

  const campoTexto = (id, valor, placeholder = '', tipo = 'text') =>
    `<input class="field-input dados-campo" id="ed-${id}" type="${tipo}" value="${escapeHtml(valor || '')}" placeholder="${escapeHtml(placeholder)}">`;

  /* Cadastro antigo pode ter categoria fora da lista de hoje ("Buffet" em
     vez de "Buffet e Gastronomia"). Ela entra como opção para abrir o modo
     de edição não apagar o que já estava gravado. */
  const campoCategoria = valor => {
    const atual = String(valor || '').trim();
    const lista = atual && !CATEGORIAS_FORNECEDOR.includes(atual)
      ? [atual, ...CATEGORIAS_FORNECEDOR]
      : CATEGORIAS_FORNECEDOR;
    return `
      <select class="field-select dados-campo" id="ed-category">
        <option value="">Não informada</option>
        ${lista.map(cat => `<option value="${escapeHtml(cat)}"${cat === atual ? ' selected' : ''}>${escapeHtml(cat)}</option>`).join('')}
      </select>`;
  };

  /* Quem e a empresa vem antes de tudo no drawer do fornecedor: razao
     social, documento, responsavel e o segmento em que ela atua. Sem razao
     social preenchida, o nome da conta ocupa a linha - e o nome da empresa. */
  function identidadeDoFornecedor(c, linha) {
    if (c.origem !== 'b2b') return '';
    const f = fornecedorDe(c.id);
    if (!f) return '';
    // Fora da edição, razão social, documento etc. ficam em "Informações da empresa".
    if (!EDITANDO) return linha('Nome', nomeComLink(c, f.company_name || c.nome || '—'));
    if (EDITANDO) {
      return CAMPOS_EDITAVEIS.map(campo => linha(campo.rotulo, campo.tipo === 'categoria'
        ? campoCategoria(f.category)
        : campoTexto(campo.id, f[campo.id], campo.placeholder))).join('');
    }
    return [
      linha('Razão social', escapeHtml(f.razao_social || c.nome || '—')),
      f.cnpj ? linha('CNPJ', escapeHtml(f.cnpj)) : '',
      f.contact_name ? linha('Responsável', escapeHtml(f.contact_name)) : '',
      linha('Categoria', escapeHtml(f.category || 'Não informada'))
    ].join('');
  }

  /* Situação da conta, no cabeçalho ao lado do nome. Bloqueio da
     autenticação manda em tudo: uma conta banida não está "ativa" porque o
     cadastro diz que sim. */
  function situacaoDaConta(c) {
    if (c.bloqueado) return { rotulo: 'Desativada', classe: 'badge-danger' };
    const f = fornecedorDe(c.id);
    const status = String(f?.status || '').toLowerCase();
    if (status === 'suspenso' || status === 'suspensa') return { rotulo: 'Suspensa', classe: 'badge-warning' };
    if (status === 'desativado' || status === 'inativo') return { rotulo: 'Desativada', classe: 'badge-danger' };
    return { rotulo: 'Ativa', classe: 'badge-success' };
  }

  /** Botões do cabeçalho: Editar, ou Cancelar + Salvar durante a edição. */
  function acoesDoCabecalho(c) {
    if (c.origem !== 'b2b' || !fornecedorDe(c.id)) return '';
    return EDITANDO
      ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-cancelar-edicao">Cancelar</button>
         <button type="button" class="btn btn-primary btn-sm" id="btn-salvar-edicao">Salvar</button>`
      : `<button type="button" class="btn btn-ghost btn-sm" id="btn-editar-conta">
           <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3"/><path d="M13.5 6.5l4 4"/></svg>
           <span>Editar</span>
         </button>`;
  }

  function ligarEdicao(c) {
    document.getElementById('btn-editar-conta')?.addEventListener('click', () => { EDITANDO = true; desenhar(c); });
    document.getElementById('btn-cancelar-edicao')?.addEventListener('click', () => { EDITANDO = false; desenhar(c); });
    document.getElementById('btn-salvar-edicao')?.addEventListener('click', () => salvarEdicao(c));
  }

  const valorDoCampo = id => {
    const el = document.getElementById(`ed-${id}`);
    return el ? el.value.trim() : null;
  };

  async function salvarEdicao(c) {
    const f = fornecedorDe(c.id);
    if (!f) return;

    // Campo vazio grava null: "" deixaria a linha existindo e vazia no banco.
    const mudancas = {};
    CAMPOS_EDITAVEIS.forEach(campo => { mudancas[campo.id] = valorDoCampo(campo.id) || null; });
    mudancas.phone = valorDoCampo('phone') || null;
    mudancas.address = valorDoCampo('address') || null;
    mudancas.city = valorDoCampo('city') || null;
    mudancas.state = valorDoCampo('state') || null;
    mudancas.birthday = valorDoCampo('birthday') || null;

    const botao = document.getElementById('btn-salvar-edicao');
    if (botao) botao.disabled = true;

    const { error } = await supabaseClient.from('fornecedores').update(mudancas).eq('id', c.id);
    if (error) {
      if (botao) botao.disabled = false;
      toast(`Não foi possível salvar: ${error.message}`);
      return;
    }

    // Atualiza o que já está em memória para o drawer e a lista refletirem
    // agora, sem recarregar a página.
    Object.assign(f, mudancas);
    EDITANDO = false;
    desenhar(c);
    toast('Cadastro atualizado.');
  }

  /* Foto da conta: a do cadastro ou a que o Google mandou ao criar a conta
     (admin_listar_contas().foto, migration 130). Sem foto, o ícone de perfil. */
  function fotoDaConta(c) {
    const cad = (DADOS?.clientes || []).find(x => x.id === c.id) || fornecedorDe(c.id);
    const url = String(c.foto || cad?.avatar_url || '').trim();
    const valida = url.toLowerCase().startsWith('https://');
    const icone = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7" /></svg>`;
    return `
      <div class="conta-foto${valida ? ' tem-foto' : ''}" aria-label="Foto de perfil">
        ${valida ? `<img src="${escapeHtml(url)}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.parentNode.classList.remove('tem-foto');this.remove()">` : ''}
        ${icone}
      </div>`;
  }

  function desenhar(c) {
    const semOrigem = c.origem === 'sem_origem';
    const origem = ORIGENS[c.origem] || ORIGENS.sem_origem;
    const acesso = acessoDaConta(c);

    const linha = (rotulo, valor) => `
      <div class="dados-linha">
        <span class="rotulo">${escapeHtml(rotulo)}</span>
        <span class="valor">${valor}</span>
      </div>`;

    const nascimento = dataDeNascimento(c);
    // Em Fornecedores e Anfitriões o canal e o proprio assunto da pagina;
    // so no dashboard, que mistura os dois, a linha diz alguma coisa.
    const mostrarCanal = !alvoEmLinha;

    const situacao = situacaoDaConta(c);

    abrirPainel({
      title: c.nome || c.email || 'Conta',
      semTitulo: true,
      selo: badge(situacao.rotulo, situacao.classe),
      acoes: acoesDoCabecalho(c),
      avatar: fotoDaConta(c),
      body: `
        <div class="lista-dados">
          ${identidadeDoFornecedor(c, linha) || linha('Nome', nomeComLink(c, c.nome || '—'))}
          ${linha('E-mail', `${escapeHtml(c.email || '—')}${seloDaConta(c)}`)}
          ${c.origem === 'b2b' && !EDITANDO && fornecedorDe(c.id) ? '' : linha('Data de nascimento', EDITANDO && c.origem === 'b2b'
            ? campoTexto('birthday', fornecedorDe(c.id)?.birthday, '', 'date')
            : escapeHtml((c.origem === 'anfitriao' ? nascimentoComIdade(nascimento) : nascimento) || 'Não informada'))}
          ${c.origem === 'anfitriao' ? linha('Data do evento', escapeHtml(dataDoEventoDoCadastro(c))) : ''}
          ${mostrarCanal ? linha('Canal', escapeHtml(origem.rotulo)) : ''}
          ${c.origem === 'anfitriao' ? linha('Interesse', escapeHtml(interesseDoCadastro(c))) : ''}
          ${linha('Criada em', escapeHtml(dataHoraCompleta(c.criado_em) || '—'))}
          ${acesso && acesso.exato ? linha('Cadastrou-se em', escapeHtml(acesso.texto)) : ''}
          ${ultimoAparelho(c) ? linha('Último aparelho', escapeHtml(ultimoAparelho(c))) : ''}
          ${linha('Último acesso', escapeHtml(dataHoraCompleta(c.ultimo_acesso) || 'nunca'))}
          ${linha('Sessões', c.sessoes == null ? '—' : formatNumber(c.sessoes))}
          ${linha('UID', `<code class="dados-id">${escapeHtml(c.id)}</code>`)}
        </div>

        ${detalheDaConta(c)}

        ${semOrigem ? `
          <p class="drawer-section-title">Classificar</p>
          <p class="cell-muted" style="font-size:.8125rem;line-height:1.7;margin:0 0 1rem">
            Esta conta chegou sem identificação de plataforma — é o que acontece no
            login social, que não envia o papel junto. Escolha onde ela entra:
            a conta passa a aparecer na lista correspondente.
          </p>

          <label class="field">
            <span class="field-label">Nome</span>
            <input class="field-input" id="nome-conta" type="text" value="${escapeHtml(c.nome || '')}"
                   placeholder="${escapeHtml(c.email || '')}">
          </label>

          <div style="display:flex;gap:.625rem">
            <button type="button" class="btn btn-ghost" style="flex:1" data-destino="b2b">É um fornecedor</button>
            <button type="button" class="btn btn-ghost" style="flex:1" data-destino="anfitriao">É um anfitrião</button>
          </div>` : ''}`,
      footer: `
        <button type="button" class="btn btn-ghost" id="btn-fechar">Fechar</button>
        <button type="button" class="btn btn-neutro" id="btn-bloquear">
          ${c.bloqueado ? 'Desbloquear usuário' : 'Bloquear usuário'}
        </button>`
    });

    document.getElementById('btn-fechar').addEventListener('click', () => Drawer.close());
    document.getElementById('btn-bloquear').addEventListener('click', () => pedirConfirmacao(c));
    ligarEdicao(c);

    document.querySelectorAll('[data-destino]').forEach(btn => {
      btn.addEventListener('click', () => classificar(c, btn.dataset.destino));
    });

    const fornecedor = c.origem === 'b2b'
      ? (DADOS.fornecedores || []).find(x => x.id === c.id)
      : null;
    if (fornecedor) ligarBonificacao(c, fornecedor);
    if (c.origem === 'anfitriao') carregarEmailsDaConta(c);
    if (c.origem === 'anfitriao' || c.origem === 'b2b') carregarConversasDaConta(c);

    document.querySelectorAll('[data-produto]').forEach(btn => {
      btn.addEventListener('click', () => {
        const produto = (DADOS.produtos || []).find(p => p.id === btn.dataset.produto);
        if (produto) abrirProduto(produto, c);
      });
    });

    document.querySelectorAll('[data-evento]').forEach(btn => {
      btn.addEventListener('click', () => {
        const evento = (DADOS.eventos || []).find(e => e.id === btn.dataset.evento);
        if (evento) abrirEvento(evento, c);
      });
    });
  }

  /* Bloquear e excluir são coisas diferentes e a caixa precisa deixar isso
     explícito, porque uma é reversível e a outra não. As três saídas ficam
     lado a lado: cancelar, bloquear (ou desbloquear) e excluir. */
  function pedirConfirmacao(c) {
    const corpo = Drawer.corpo();
    const bloqueada = !!c.bloqueado;
    const acao = bloqueada ? 'Desbloquear' : 'Bloquear';

    const aviso = document.createElement('div');
    aviso.className = 'drawer-acoes-conta';
    aviso.innerHTML = `
      <button type="button" class="drawer-acoes-fechar" id="btn-cancelar-acao" aria-label="Fechar" title="Fechar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
      <p class="drawer-acoes-titulo">${acao} ${escapeHtml(c.nome || c.email || 'esta conta')}?</p>
      <p class="drawer-acoes-texto drawer-acoes-texto--perigo">
        Atenção: Excluir é definitivo, a conta é excluída, assim como tudo que ela
        criou. Esta ação não pode ser desfeita.
      </p>
      <div class="drawer-acoes-botoes">
        <button type="button" class="btn btn-neutro btn-sm" id="btn-confirmar-bloqueio">${acao}</button>
        <button type="button" class="btn btn-danger btn-sm" id="btn-confirmar-exclusao">Excluir</button>
      </div>`;

    corpo.appendChild(aviso);
    aviso.scrollIntoView({ behavior: 'smooth', block: 'end' });

    const botaoRodape = document.getElementById('btn-bloquear');
    botaoRodape.disabled = true;

    document.getElementById('btn-cancelar-acao').addEventListener('click', () => {
      aviso.remove();
      botaoRodape.disabled = false;
    });

    document.getElementById('btn-confirmar-bloqueio')
      .addEventListener('click', () => bloquear(c, !bloqueada));

    document.getElementById('btn-confirmar-exclusao')
      .addEventListener('click', () => excluir(c));
  }

  async function bloquear(c, bloquear) {
    Drawer.setFooterBusy(true);

    const { error } = await supabaseClient.rpc('admin_bloquear_conta', {
      p_id: c.id,
      p_bloquear: bloquear
    });

    Drawer.setFooterBusy(false);

    if (error) {
      toast(faltaMigration(error, 'admin_bloquear_conta')
        ? 'Rode supabase/migrations/018_bloquear_conta.sql no Supabase.'
        : `Não foi possível ${bloquear ? 'bloquear' : 'desbloquear'}: ${error.message}`);
      return;
    }

    Drawer.close();
    toast(bloquear ? 'Conta bloqueada.' : 'Conta desbloqueada.');
    window.location.reload();
  }

  async function excluir(c) {
    Drawer.setFooterBusy(true);

    const { error } = await supabaseClient.rpc('admin_excluir_conta', { p_id: c.id });

    Drawer.setFooterBusy(false);

    if (error) {
      toast(faltaMigration(error, 'admin_excluir_conta')
        ? 'Rode supabase/migrations/017_excluir_conta_e_dispositivo.sql no Supabase.'
        : `Não foi possível excluir: ${error.message}`);
      return;
    }

    Drawer.close();
    toast('Conta excluída.');
    window.location.reload();
  }

  /** Distingue "a função ainda não existe no banco" de um erro de verdade. */
  function faltaMigration(error, nome) {
    return new RegExp(`${nome}|does not exist|schema cache`, 'i').test(error.message || '');
  }

  /**
   * O que a conta tem além dos dados de autenticação: o cadastro que a pessoa
   * preenche em configurações e, no caso do anfitrião, os eventos que criou.
   */
  function detalheDaConta(c) {
    if (c.origem === 'b2b') return detalheFornecedor(c.id) + (EDITANDO ? '' : conversasDaConta());
    if (c.origem === 'anfitriao') return detalheAnfitriao(c.id) + conversasDaConta() + fluxoDeEmails(c);
    return '';
  }

  function detalheFornecedor(id) {
    const f = (DADOS.fornecedores || []).find(x => x.id === id);
    if (!f) return '';

    const contratos = (DADOS.contratos || []).filter(x => x.fornecedor_id === id);
    const ativos = contratos.filter(x => x.status !== 'quitado');
    const entradas = (DADOS.carteira || [])
      .filter(x => x.fornecedor_id === id && x.type === 'credit')
      .reduce((t, x) => t + (Number(x.amount) || 0), 0);

    const cadastro = [
      // Razao social, CNPJ, responsavel e categoria sobem para o topo do
      // drawer (identidadeDoFornecedor); aqui fica o resto do cadastro.
      EDITANDO
        ? linhaFixa('Telefone', campoTexto('phone', f.phone, '(00) 00000-0000', 'tel'))
        : linhaOpcional('Telefone', f.phone),
      // Endereco e cidade na mesma linha: sao a mesma informacao partida em duas.
      EDITANDO
        ? linhaFixa('Endereço', `
            <div class="dados-campo-endereco">
              ${campoTexto('address', f.address, 'Rua, número, bairro')}
              ${campoTexto('city', f.city, 'Cidade')}
              <select class="field-select" id="ed-state">
                <option value="">UF</option>
                ${UFS.map(uf => `<option value="${uf}"${uf === f.state ? ' selected' : ''}>${uf}</option>`).join('')}
              </select>
            </div>`)
        : linhaOpcional('Endereço', [f.address, [f.city, f.state].filter(Boolean).join(' / ')].filter(Boolean).join(' · ')),
      blocoDoPlano(f),
      linhaOpcional('Chave Pix', f.pix_key)
    ].join('');

    if (!EDITANDO) return `
      ${secoesDoCadastroHub(f, id)}

      ${acoesDoPlano(f)}

      <p class="drawer-section-title">Operação</p>
      <div class="lista-dados">
        ${linhaOpcional('Contratos', `${formatNumber(ativos.length)} ativos de ${formatNumber(contratos.length)}`)}
        ${linhaOpcional('Entradas na carteira', formatCurrency(entradas))}
      </div>

      ${blocoDeProdutos(id)}`;

    return `
      <p class="drawer-section-title">Cadastro do fornecedor</p>
      ${cadastro
        ? `<div class="lista-dados">${cadastro}</div>`
        : `<p class="cell-muted" style="font-size:.8125rem;margin:0">Nada preenchido em configurações ainda.</p>`}

      ${acoesDoPlano(f)}

      <p class="drawer-section-title">Operação</p>
      <div class="lista-dados">
        ${linhaOpcional('Contratos', `${formatNumber(ativos.length)} ativos de ${formatNumber(contratos.length)}`)}
        ${linhaOpcional('Entradas na carteira', formatCurrency(entradas))}
      </div>

      ${blocoDeProdutos(id)}`;
  }

  /* ------------------------------- Tudo o que o fornecedor preenche no Hub

     Mesmas seções de Configurações do Hub: informações pessoais, da empresa,
     atendimento e pagamento. Campo vazio aparece como "Não informado", para
     o Admin ver o que falta, e não só o que existe. */
  const TIPO_EMPRESA = { MEI: 'MEI', LIMITED: 'Sociedade limitada (Ltda)', INDIVIDUAL: 'Empresário individual', ASSOCIATION: 'Associação' };
  const FATURAMENTO = { 5000: 'Até R$ 5 mil', 10000: 'R$ 5 mil a R$ 10 mil', 20000: 'R$ 10 mil a R$ 20 mil', 50000: 'R$ 20 mil a R$ 50 mil', 100000: 'R$ 50 mil a R$ 100 mil', 200000: 'Acima de R$ 100 mil' };
  const REDES = { instagram: 'Instagram', linkedin: 'LinkedIn', tiktok: 'TikTok', facebook: 'Facebook', youtube: 'YouTube' };

  /* Redes sociais do fornecedor: só o ícone de cada uma; clicar abre o perfil. */
  const ICONES_REDES = {
    instagram: '<rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r=".6" fill="currentColor" />',
    facebook: '<path d="M15 3h-2.5A3.5 3.5 0 0 0 9 6.5V9H6.5v3.5H9V21h3.5v-8.5H15l.5-3.5h-3V7a1 1 0 0 1 1-1H15z" />',
    linkedin: '<rect x="3" y="3" width="18" height="18" rx="3" /><path d="M8 10.5V17M8 7.5v.01M12 17v-6.5M12 13.5a2.5 2.5 0 0 1 5 0V17" />',
    tiktok: '<path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" /><path d="M14 3c.4 2.6 2.2 4.4 5 4.7" />',
    youtube: '<rect x="2.5" y="5.5" width="19" height="13" rx="4" /><path d="M10.5 9.5v5l4.5-2.5z" fill="currentColor" />'
  };
  const SITES_REDES = { instagram: 'https://instagram.com/', facebook: 'https://facebook.com/', linkedin: 'https://linkedin.com/in/', tiktok: 'https://tiktok.com/@', youtube: 'https://youtube.com/@' };
  function linkDaRede(rede, valor) {
    const v = String(valor || '').trim();
    if (/^https?:\/\//i.test(v)) return v;
    if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(v)) return 'https://' + v;
    return (SITES_REDES[rede] || 'https://') + v.replace(/^@/, '');
  }
  function iconesDasRedes(f) {
    const itens = Object.entries(f.social_links || {}).filter(([, url]) => String(url || '').trim());
    if (!itens.length) return '';
    return `<span class="redes-icones">${itens.map(([rede, url]) => {
      const nome = REDES[rede] || rede;
      const icone = ICONES_REDES[rede] || '<circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />';
      return `<a href="${escapeHtml(linkDaRede(rede, url))}" target="_blank" rel="noopener" class="rede-icone" title="${escapeHtml(nome)}" aria-label="${escapeHtml(nome)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icone}</svg></a>`;
    }).join('')}</span>`;
  }

  /* Seção em acordeão (começa fechada). */
  const acordeao = (titulo, conteudo) => `
      <details class="secao-acordeao">
        <summary><span>${escapeHtml(titulo)}</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg></summary>
        <div class="lista-dados">${conteudo}</div>
      </details>`;

  const soDigitos = v => String(v ?? '').replace(/\D/g, '');
  function formatarCpf(v) {
    const d = soDigitos(v);
    return d.length === 11 ? d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4') : String(v ?? '');
  }
  function formatarCnpj(v) {
    const d = soDigitos(v);
    if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
    if (d.length === 11) return formatarCpf(d);
    return String(v ?? '');
  }
  function formatarCep(v) {
    const d = soDigitos(v);
    return d.length === 8 ? d.replace(/(\d{5})(\d{3})/, '$1-$2') : String(v ?? '');
  }
  const simOuNao = v => v == null ? '' : (v ? 'Sim' : 'Não');

  function linhaCadastro(rotulo, valor) {
    const texto = String(valor ?? '').trim();
    return linhaFixa(rotulo, texto ? escapeHtml(texto) : '<span class="cell-muted">Não informado</span>');
  }

  function secoesDoCadastroHub(f, id) {
    const doc = String(f.document_type || 'cnpj').toLowerCase() === 'cpf' ? 'CPF da empresa' : 'CNPJ';
    const cidadeUf = (cidade, uf) => [cidade, uf].filter(Boolean).join(' / ');

    const raio = f.service_radius_km == null ? '' : (Number(f.service_radius_km) === 0 ? 'Qualquer distância' : `${f.service_radius_km} km`);
    const parcelas = f.max_installments_no_interest == null ? ''
      : (Number(f.max_installments_no_interest) > 1 ? `Até ${f.max_installments_no_interest}x sem juros` : 'À vista');
    const redes = iconesDasRedes(f);

    return `
      ${acordeao('Informações pessoais', [
        linhaCadastro('Nome do responsável', f.contact_name),
        linhaCadastro('CPF', formatarCpf(f.responsavel_cpf)),
        linhaCadastro('Data de nascimento', dataDeNascimento({ origem: 'b2b', id })),
        linhaCadastro('Celular', f.phone)
      ].join(''))}

      ${acordeao('Informações da empresa', `
        ${linhaCadastro('Razão social', f.razao_social)}
        ${linhaCadastro('Nome fantasia', f.company_name)}
        ${linhaCadastro(doc, formatarCnpj(f.cnpj))}
        ${linhaCadastro('Tipo de empresa', TIPO_EMPRESA[f.tipo_empresa] || f.tipo_empresa)}
        ${linhaCadastro('Faturamento mensal', FATURAMENTO[Math.round(Number(f.faturamento_mensal))] || (f.faturamento_mensal != null ? formatCurrency(f.faturamento_mensal) : ''))}
        ${linhaCadastro('Categoria', f.category)}
        ${linhaCadastro('CEP', formatarCep(f.cep))}
        ${linhaCadastro('Endereço', [f.address, f.endereco_numero, f.endereco_complemento].map(v => String(v || '').trim()).filter(Boolean).join(', '))}
        ${linhaCadastro('Cidade', cidadeUf(f.city, f.state))}
        ${linhaCadastro('Descrição', f.description)}`)}

      <p class="drawer-section-title">Atendimento</p>
      <div class="lista-dados">
        ${linhaCadastro('Raio de atendimento', raio)}
        ${linhaCadastro('Aceita visitas', simOuNao(f.aceita_visitas))}
        ${linhaCadastro('Oferece amostra', simOuNao(f.oferece_amostra))}
        ${redes ? linhaFixa('Redes sociais', redes) : linhaCadastro('Redes sociais', '')}
      </div>

      <p class="drawer-section-title">Pagamento</p>
      <div class="lista-dados">
        ${linhaCadastro('Parcelamento', parcelas)}
        ${linhaCadastro('Quitar tudo até o evento', simOuNao(f.requires_full_payment_by_event))}
        ${linhaCadastro('Sinal para reservar a data', f.deposit_percent != null ? `${f.deposit_percent}%` : '')}
        ${linhaCadastro('Prazo para quitar o restante', f.deposit_deadline_days != null ? `${f.deposit_deadline_days} dias antes do evento` : '')}
        ${linhaCadastro('Chave Pix', f.pix_key)}
        ${blocoDoPlano(f)}
      </div>`;
  }

  /* ----------------------------------------------- Produtos e serviços

     A vitrine do fornecedor pode ter dezenas de itens e não é o assunto
     principal do drawer. Fica recolhida atrás da contagem: quem quer ver
     abre, quem não quer não paga o espaço. --------------------------- */

  function produtosDe(id) {
    return (DADOS.produtos || []).filter(p => p.fornecedor_id === id);
  }

  function blocoDeProdutos(id) {
    const produtos = produtosDe(id);
    if (!produtos.length) return '';

    const lista = produtos
      .slice()
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
      .map(p => `
        <button type="button" class="evento-conta" data-produto="${escapeHtml(p.id)}">
          <span class="nome">${escapeHtml(p.name || 'Sem nome')}</span>
          ${p.active === false ? badge('inativo', 'badge-warning') : ''}
          <svg class="evento-conta-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="m9 5 7 7-7 7"/>
          </svg>
        </button>`).join('');

    return `
      <details class="lista-recolhivel">
        <summary class="lista-recolhivel-topo">
          <span class="rotulo">Produtos</span>
          <span class="valor">${formatNumber(produtos.length)}</span>
          <svg class="evento-conta-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/>
          </svg>
        </summary>
        <div class="lista-recolhivel-corpo">${lista}</div>
      </details>`;
  }

  const TIPOS_DE_OFERTA = { servico: 'Serviço', produto: 'Produto', pacote: 'Pacote' };

  const TIPOS_DE_PRECO = {
    POR_PESSOA: 'Por pessoa',
    POR_HORA: 'Por hora',
    VALOR_FIXO: 'Valor fixo',
    SOB_CONSULTA: 'Sob consulta'
  };

  /** O preço mostrado acompanha o modelo escolhido no wizard do B2B. */
  function precoDoProduto(p) {
    const base = Number(p.price) || 0;
    const teto = Number(p.price_max) || 0;
    if (teto > base) return `${formatCurrency(base)} a ${formatCurrency(teto)}`;
    if (!base) return 'sob consulta';
    return formatCurrency(base);
  }

  function abrirProduto(produto, conta) {
    const extra = produto.extra || {};
    const precificacao = extra.pricing || {};
    const escopo = extra.scope || {};

    const dado = (rotulo, valor) => `
      <div class="dados-linha">
        <span class="rotulo">${escapeHtml(rotulo)}</span>
        <span class="valor">${valor}</span>
      </div>`;

    const listaDeTextos = (titulo, itens) => {
      const limpos = (itens || []).filter(Boolean);
      if (!limpos.length) return '';
      return `
        <p class="drawer-section-title">${escapeHtml(titulo)}</p>
        <ul class="lista-simples">${limpos.map(i => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`;
    };

    abrirPainel({
      title: produto.name || 'Sem nome',
      subtitle: [TIPOS_DE_OFERTA[extra.offerType] || extra.offerType, produto.category]
        .filter(Boolean).join(' · '),
      back: () => desenhar(conta),
      body: `
        ${produto.cover_image_url
          ? `<img class="produto-capa" src="${escapeHtml(produto.cover_image_url)}" alt="">`
          : ''}

        <div class="lista-dados">
          ${dado('Situação', produto.active === false
            ? '<span class="valor-bloqueado">Inativo</span>'
            : 'Ativo')}
          ${dado('Categoria', escapeHtml(produto.category || '—'))}
          ${extra.subcategory ? dado('Subcategoria', escapeHtml(extra.subcategory)) : ''}
          ${dado('Preço', escapeHtml(precoDoProduto(produto)))}
          ${precificacao.type
            ? dado('Modelo de preço', escapeHtml(TIPOS_DE_PRECO[precificacao.type] || precificacao.type))
            : ''}
          ${dado('Cadastrado em', escapeHtml(dataHoraCompleta(produto.created_at) || '—'))}
          ${Array.isArray(produto.gallery) && produto.gallery.length
            ? dado('Imagens na galeria', formatNumber(produto.gallery.length))
            : ''}
        </div>

        ${produto.description
          ? `<p class="drawer-section-title">Descrição</p>
             <p class="texto-corrido">${escapeHtml(produto.description)}</p>`
          : ''}

        ${listaDeTextos('O que está incluso', escopo.included)}
        ${listaDeTextos('O que não está incluso', escopo.excluded)}`,
      footer: `<button type="button" class="btn btn-ghost" id="btn-fechar">Fechar</button>`
    });

    document.getElementById('btn-fechar').addEventListener('click', () => Drawer.close());
  }

  /* ------------------------------------------------- Plano do fornecedor

     O Pro pode chegar por dois caminhos e eles não valem a mesma coisa:
     assinatura paga se renova sozinha; cortesia do Admin tem prazo. Por isso
     o plano aparece com procedência e, quando tem prazo, com o vencimento.
     --------------------------------------------------------------------- */

  // A cortesia é dada em blocos de 30 dias, até 90.
  const BONIFICACAO_PASSOS = [30, 60, 90];
  const BONIFICACAO_MAXIMA = 90;

  function planoVencido(f) {
    return !!f.plan_expira_em && new Date(f.plan_expira_em) < new Date();
  }

  /** Pro de cortesia que já passou da validade vale como gratuito. */
  function planoVigente(f) {
    if ((f.plan || 'Gratuito') !== 'Pro') return 'Gratuito';
    return planoVencido(f) ? 'Gratuito' : 'Pro';
  }

  function origemDoPlano(f) {
    if (f.plan_origem === 'bonificacao_admin') return 'Bonificação admin';
    if (f.plan_origem === 'cartao') {
      const final = f.plan_cartao_final ? `•••• ${f.plan_cartao_final}` : 'cartão cadastrado';
      return [f.plan_cartao_bandeira, final].filter(Boolean).join(' ');
    }
    return null;
  }

  function blocoDoPlano(f) {
    const vigente = planoVigente(f);
    const origem = origemDoPlano(f);
    const podeBonificar = vigente === 'Gratuito' && diasDisponiveis(f).length > 0;

    // No gratuito o próprio valor é o gatilho da cortesia: um botão separado
    // ocupava espaço para uma ação que nasce de olhar justamente esta linha.
    const valorDoPlano = podeBonificar
      ? '<button type="button" class="valor-acionavel" id="link-plano">Gratuito</button>'
      : (vigente === 'Pro' ? 'Pro' : 'Gratuito');

    return [
      `<div class="dados-linha">
         <span class="rotulo">Plano</span>
         <span class="valor">${valorDoPlano}</span>
       </div>`,
      vigente === 'Pro' && origem ? linhaOpcional('Origem do plano', origem) : '',
      vigente === 'Pro' && f.plan_expira_em
        ? linhaOpcional('Vence em', dataHoraCompleta(f.plan_expira_em))
        : '',
      vigente === 'Gratuito' && planoVencido(f)
        ? linhaOpcional('Bonificação anterior', `venceu em ${dataHoraCompleta(f.plan_expira_em)}`)
        : ''
    ].join('');
  }

  /** Blocos que ainda cabem no teto de 90 dias desta conta. */
  function diasDisponiveis(f) {
    const concedidos = f.plan_bonificado_dias || 0;
    return BONIFICACAO_PASSOS.filter(d => concedidos + d <= BONIFICACAO_MAXIMA);
  }

  function acoesDoPlano(f) {
    const opcoes = diasDisponiveis(f);
    if (planoVigente(f) !== 'Gratuito' || !opcoes.length) return '';

    return `
      <div class="bonificacao-caixa" id="caixa-bonificacao" hidden>
        <div class="bonificacao-topo">
          <p class="bonificacao-titulo" id="bonificacao-titulo">Deseja dar um upgrade cortesia?</p>
          <button type="button" class="bonificacao-fechar" id="btn-fechar-bonificacao" aria-label="Fechar">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" d="M6 18 18 6M6 6l12 12"/></svg>
          </button>
        </div>

        <div class="bonificacao-stepper" id="bonificacao-escolha">
          <select class="field-select bonificacao-select" id="bonificacao-dias" aria-label="Dias de cortesia">
            ${opcoes.map(d => `<option value="${d}">${d}</option>`).join('')}
          </select>
          <span class="bonificacao-unidade">dias</span>
          <button type="button" class="btn btn-primary" id="btn-confirmar-bonificacao">Bonificar</button>
        </div>

        <div class="bonificacao-stepper" id="bonificacao-confirma" hidden>
          <button type="button" class="btn btn-ghost" id="btn-nao-bonificar">Não</button>
          <button type="button" class="btn btn-primary" id="btn-sim-bonificar">Sim</button>
        </div>
      </div>`;
  }

  function ligarBonificacao(conta, f) {
    const gatilho = document.getElementById('link-plano');
    const caixa = document.getElementById('caixa-bonificacao');
    if (!gatilho || !caixa) return;

    const titulo = document.getElementById('bonificacao-titulo');
    const escolha = document.getElementById('bonificacao-escolha');
    const confirma = document.getElementById('bonificacao-confirma');
    const select = document.getElementById('bonificacao-dias');

    const dias = () => Number(select.value);

    /* A confirmação ocupa o lugar do seletor, em vez de abrir outra caixa:
       a pergunta nasce exatamente de onde a escolha foi feita. */
    const verEscolha = () => {
      titulo.textContent = 'Deseja dar um upgrade cortesia?';
      escolha.hidden = false;
      confirma.hidden = true;
    };

    const verConfirmacao = () => {
      titulo.textContent = `Tem certeza? Pro por ${dias()} dias.`;
      escolha.hidden = true;
      confirma.hidden = false;
    };

    const fechar = () => {
      caixa.hidden = true;
      select.selectedIndex = 0;
      verEscolha();
    };

    gatilho.addEventListener('click', () => { caixa.hidden = false; });
    document.getElementById('btn-fechar-bonificacao').addEventListener('click', fechar);

    document.getElementById('btn-confirmar-bonificacao').addEventListener('click', verConfirmacao);
    // "Não" volta ao seletor, não fecha: quem hesitou costuma querer outro prazo.
    document.getElementById('btn-nao-bonificar').addEventListener('click', verEscolha);
    document.getElementById('btn-sim-bonificar')
      .addEventListener('click', () => bonificar(conta, dias()));
  }

  async function bonificar(conta, dias) {
    const botao = document.getElementById('btn-sim-bonificar');
    botao.disabled = true;

    const { data, error } = await supabaseClient.rpc('admin_bonificar_plano', {
      p_id: conta.id,
      p_dias: dias
    });

    if (error) {
      botao.disabled = false;
      const faltaFuncao = /admin_bonificar_plano|does not exist|schema cache/i.test(error.message || '');
      toast(faltaFuncao
        ? 'Rode supabase/migrations/024_bonificacao_em_dias.sql no Supabase.'
        : error.message);
      return;
    }

    // Atualiza o cache local para o drawer já redesenhar com o plano novo.
    const f = (DADOS.fornecedores || []).find(x => x.id === conta.id);
    if (f) {
      f.plan = 'Pro';
      f.plan_origem = 'bonificacao_admin';
      f.plan_expira_em = data;
      f.plan_bonificado_dias = (f.plan_bonificado_dias || 0) + dias;
    }

    toast(`Pro liberado por ${dias} dias.`);
    desenhar(conta);
  }

  function detalheAnfitriao(id) {
    const cliente = (DADOS.clientes || []).find(x => x.id === id);
    const eventos = (DADOS.eventos || []).filter(x => x.cliente_id === id);

    const cadastro = cliente ? [
      linhaOpcional('Telefone', cliente.phone),
      linhaOpcional('CPF', cliente.cpf),
      linhaOpcional('Cidade', cliente.city),
      linhaOpcional('Status da conta', cliente.status)
    ].join('') : '';

    /* A linha mostra só nome e categoria; o resto abre ao clicar, no mesmo
       drawer. Antes tudo ficava exposto de uma vez e a lista virava um muro
       de números para quem tem vários eventos. */
    const listaEventos = eventos.length
      ? eventos
          .slice()
          .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
          .map(e => linhaDeEvento(e))
          .join('')
      : rascunhoDoCadastro(cliente)
        || `<p class="cell-muted" style="font-size:.8125rem;margin:0">Esta conta ainda não criou nenhum evento.</p>`;

    return `
      <p class="drawer-section-title">Cadastro do anfitrião</p>
      ${cadastro
        ? `<div class="lista-dados">${cadastro}</div>`
        : `<p class="cell-muted" style="font-size:.8125rem;margin:0">Nada preenchido em configurações ainda.</p>`}

      <p class="drawer-section-title">
        Eventos${eventos.length ? ` (${formatNumber(eventos.length)})` : ''}
      </p>
      ${listaEventos}`;
  }

  /* ------------------------------------------------ Conversas e solicitações
     Quantas conversas a conta tem e com quem, sem abrir o conteúdo:
     anfitrião → solicitações criadas, propostas recebidas e os fornecedores
     com quem conversa; fornecedor → propostas enviadas e os anfitriões com
     quem conversa. Lê conversations, messages (só a contagem),
     pedidos_orcamento e propostas_pedido (o admin lê tudo pela RLS). */
  function conversasDaConta() {
    return `
      <p class="drawer-section-title">Conversas e solicitações</p>
      <div id="conversas-da-conta"><p class="cell-muted" style="font-size:.8125rem;margin:0">Carregando…</p></div>`;
  }

  async function carregarConversasDaConta(c) {
    const host = () => document.getElementById('conversas-da-conta');
    if (!host()) return;
    const anfitriao = c.origem === 'anfitriao';
    const coluna = anfitriao ? 'cliente_id' : 'fornecedor_id';
    let conversas = [], pedidos = [], propostas = [], porConversa = new Map();
    try {
      const [rc, rp, rpr] = await Promise.all([
        safeSelect('conversations', 'id, fornecedor_id, cliente_id, created_at, last_message_at', q => q.eq(coluna, c.id)),
        anfitriao ? safeSelect('pedidos_orcamento', 'id, categoria, status, created_at', q => q.eq('cliente_id', c.id)) : { data: [] },
        anfitriao ? { data: [] } : safeSelect('propostas_pedido', 'id, status, pedido_id, created_at', q => q.eq('fornecedor_id', c.id))
      ]);
      if (rc.error) throw rc.error;
      conversas = rc.data || [];
      pedidos = rp.data || [];
      propostas = rpr.data || [];
      if (anfitriao && pedidos.length) {
        const r = await safeSelect('propostas_pedido', 'id, status, pedido_id, fornecedor_id', q => q.in('pedido_id', pedidos.map(p => p.id)));
        propostas = r.data || [];
      }
      if (conversas.length) {
        const r = await safeSelect('messages', 'conversation_id', q => q.in('conversation_id', conversas.map(x => x.id)).limit(10000));
        (r.data || []).forEach(m => porConversa.set(m.conversation_id, (porConversa.get(m.conversation_id) || 0) + 1));
      }
    } catch (e) {
      if (host()) host().innerHTML = '<p class="cell-muted" style="font-size:.8125rem;margin:0">Não foi possível ler as conversas.</p>';
      return;
    }
    const alvo = host();
    if (!alvo) return; // trocou de conta enquanto carregava

    const plural = (n, um, varios) => `${formatNumber(n)} ${n === 1 ? um : varios}`;
    const mensagens = [...porConversa.values()].reduce((t, n) => t + n, 0);
    const numero = (rotulo, valor, sub) => `<div class="conta-numero"><span class="conta-numero-valor">${valor}</span><span class="conta-numero-rotulo">${rotulo}</span>${sub ? `<span class="conta-numero-sub">${sub}</span>` : ''}</div>`;
    const numeros = anfitriao ? [
      numero('Solicitações criadas', formatNumber(pedidos.length), pedidos.length ? plural(pedidos.filter(p => p.status === 'aberto').length, 'aberta', 'abertas') : ''),
      numero('Propostas recebidas', formatNumber(propostas.length), propostas.length ? plural(propostas.filter(p => p.status === 'aceita').length, 'aceita', 'aceitas') : ''),
      numero('Fornecedores em conversa', formatNumber(conversas.length), conversas.length ? plural(mensagens, 'mensagem', 'mensagens') : '')
    ] : [
      numero('Anfitriões em conversa', formatNumber(conversas.length), conversas.length ? plural(mensagens, 'mensagem', 'mensagens') : ''),
      numero('Propostas enviadas', formatNumber(propostas.length), propostas.length ? plural(propostas.filter(p => p.status === 'aceita').length, 'aceita', 'aceitas') : ''),
      numero('Solicitações respondidas', formatNumber(new Set(propostas.map(p => p.pedido_id)).size), '')
    ];

    const nomeDoOutro = x => {
      if (anfitriao) {
        const f = (DADOS.fornecedores || []).find(y => y.id === x.fornecedor_id);
        return f ? (f.company_name || f.email || 'Fornecedor') : 'Fornecedor';
      }
      const cli = (DADOS.clientes || []).find(y => y.id === x.cliente_id);
      return cli ? (cli.couple_name || cli.full_name || cli.email || 'Anfitrião') : 'Anfitrião';
    };
    const lista = conversas
      .slice()
      .sort((a, b) => new Date(b.last_message_at || 0) - new Date(a.last_message_at || 0))
      .map(x => {
        const outro = anfitriao ? x.fornecedor_id : x.cliente_id;
        const n = porConversa.get(x.id) || 0;
        return `
          <div class="conversa-conta">
            <button type="button" class="conversa-conta-nome" data-abrir-conta="${escapeHtml(outro)}" title="Abrir esta conta">${escapeHtml(nomeDoOutro(x))}</button>
            <span class="conversa-conta-info">${plural(n, 'mensagem', 'mensagens')}${x.last_message_at ? ` · última em ${escapeHtml(formatDate(x.last_message_at))}` : ''}</span>
          </div>`;
      }).join('');

    alvo.innerHTML = `
      <div class="conta-numeros">${numeros.join('')}</div>
      ${conversas.length
        ? `<p class="conversa-conta-titulo">Com quem conversa</p><div class="conversas-conta">${lista}</div>`
        : `<p class="cell-muted" style="font-size:.8125rem;margin:.625rem 0 0">${anfitriao ? 'Ainda não conversou com nenhum fornecedor.' : 'Ainda não conversou com nenhum anfitrião.'}</p>`}`;
    alvo.querySelectorAll('[data-abrir-conta]').forEach(b => b.addEventListener('click', () => abrir(b.dataset.abrirConta)));
  }

  /* ------------------------------------------------ Fluxo de e-mails
     Os e-mails que já saíram para o anfitrião (email_envios): quando foi
     enviado e se foi aberto. */
  const STATUS_DO_EMAIL = {
    entregue: ['Entregue', 'badge-success'], enviado: ['Enviado', 'badge-info'], atrasado: ['Atrasado', 'badge-warning'],
    bounce: ['Não entregue', 'badge-danger'], denuncia: ['Marcado como spam', 'badge-danger'], rejeitado: ['Rejeitado', 'badge-danger'], falhou: ['Falhou', 'badge-danger']
  };
  const FALHOU_EMAIL = ['bounce', 'denuncia', 'rejeitado', 'falhou'];

  /* Fluxo de e-mails da conta, em acordeão (começa fechado). */
  function fluxoDeEmails() {
    return `
      <details class="secao-acordeao">
        <summary><span>Fluxo de e-mails</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m6 9 6 6 6-6"/></svg></summary>
        <div id="emails-da-conta"><p class="cell-muted" style="font-size:.8125rem;margin:0">Carregando…</p></div>
      </details>`;
  }

  async function carregarEmailsDaConta(c) {
    const host = () => document.getElementById('emails-da-conta');
    if (!host() || !c.email) { if (host()) host().innerHTML = '<p class="cell-muted" style="font-size:.8125rem;margin:0">Conta sem e-mail.</p>'; return; }
    const email = String(c.email).toLowerCase();
    let r, d;
    try {
      [r, d] = await Promise.all([
      safeSelect('email_envios', 'template, assunto, status, created_at, entregue_em, aberto_em, clicado_em, erro', q => q.ilike('destinatario', email.replace(/[%_\\]/g, '\\$&')).order('created_at', { ascending: false }).limit(50)),
      safeSelect('email_descadastros', 'email', q => q.eq('email', email))
      ]);
    } catch (e) {
      r = { error: e };
    }
    const alvo = host();
    if (!alvo) return; // trocou de conta enquanto carregava
    if (r.error) { alvo.innerHTML = '<p class="cell-muted" style="font-size:.8125rem;margin:0">Não foi possível ler os e-mails.</p>'; return; }
    const envios = r.data;
    const descadastrado = (d.data || []).length > 0;

    // Só o que já saiu: quando foi enviado e se foi aberto (e quando).
    const quando = d => `<span class="cell-muted">${escapeHtml(dataHoraCompleta(d))}</span>`;
    const linhas = envios.map(e => {
      const falhou = FALHOU_EMAIL.includes(e.status);
      const situacao = falhou
        ? badge(STATUS_DO_EMAIL[e.status][0], STATUS_DO_EMAIL[e.status][1])
        : [
            e.aberto_em ? badge('Aberto', 'badge-success') + quando(e.aberto_em) : badge('Não aberto'),
            e.clicado_em ? badge('Clicou no link', 'badge-success') + quando(e.clicado_em) : badge('Não clicou')
          ].map(x => `<span class="email-conta-passo">${x}</span>`).join('');
      return `
      <div class="email-conta">
        <span class="email-conta-nome">${escapeHtml(e.assunto || e.template || 'E-mail')}<span class="cell-muted">Enviado em ${escapeHtml(dataHoraCompleta(e.created_at))}</span></span>
        <span class="email-conta-situacao">${situacao}</span>
      </div>`;
    }).join('');

    alvo.innerHTML = `
      ${descadastrado ? '<p class="jornada-aviso">Pediu para não receber e-mails de ofertas e lembretes da Love.</p>' : ''}
      ${linhas ? `<div class="emails-conta">${linhas}</div>` : '<p class="cell-muted" style="font-size:.8125rem;margin:0">Nenhum e-mail enviado ainda.</p>'}`;
  }

  /* Tipo de evento escolhido no cadastro (onboarding) por quem ainda não
     terminou de criar o evento: aparece como rascunho, sem abrir detalhe. */
  const TIPOS_DO_CADASTRO = { wedding: 'Casamento', birthday: 'Aniversário', anniversary: 'Bodas', baby_shower: 'Chá de bebê / fraldas', baby: 'Chá de bebê / fraldas', bridal_shower: 'Chá de panela', gender_reveal: 'Chá revelação', corporate: 'Corporativo' };
  /* O que a pessoa respondeu no onboarding do cadastro: o tipo de evento
     que quer celebrar e a data dele ("Ainda não sei", migration 139). */
  const clienteDaConta = c => (DADOS?.clientes || []).find(x => x.id === c.id);
  function interesseDoCadastro(c) {
    const cli = clienteDaConta(c);
    if (!cli || !cli.intended_event_type) return 'Não informado';
    return cli.intended_event_type_label || TIPOS_DO_CADASTRO[cli.intended_event_type] || EVENT_TYPE_LABELS[cli.intended_event_type] || cli.intended_event_type;
  }
  function dataDoEventoDoCadastro(c) {
    const cli = clienteDaConta(c);
    if (cli?.intended_event_date) return formatDate(cli.intended_event_date);
    return cli?.intended_event_date_unknown ? 'Ainda não sei' : 'Não informado';
  }

  function rascunhoDoCadastro(cliente) {
    if (!cliente || !cliente.intended_event_type) return '';
    const tipo = cliente.intended_event_type_label || TIPOS_DO_CADASTRO[cliente.intended_event_type] || EVENT_TYPE_LABELS[cliente.intended_event_type] || cliente.intended_event_type;
    const data = cliente.intended_event_date ? ` · ${formatDate(cliente.intended_event_date)}` : '';
    return `
      <div class="evento-conta evento-conta-rascunho">
        <span class="nome">${escapeHtml(tipo)}<span class="cell-muted">${escapeHtml(data)}</span></span>
        ${badge('Rascunho', 'badge-warning')}
      </div>`;
  }

  function linhaDeEvento(e) {
    const categoria = EVENT_TYPE_LABELS[e.tipo] || e.tipo || '—';
    // Evento criado mas ainda sem convite publicado: o link (slug) só é gravado ao publicar.
    const rascunho = !e.slug ? badge('Rascunho', 'badge-warning') : '';
    return `
      <button type="button" class="evento-conta" data-evento="${escapeHtml(e.id)}">
        <span class="nome">${escapeHtml(e.titulo || 'Sem título')}</span>
        ${rascunho}
        <span class="evento-conta-categoria">${escapeHtml(categoria)}</span>
        <svg class="evento-conta-seta" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path stroke-linecap="round" stroke-linejoin="round" d="m9 5 7 7-7 7"/>
        </svg>
      </button>`;
  }

  /* O evento ocupa o drawer inteiro em vez de abrir um acordeão: são muitos
     números para caber embaixo de uma linha de lista. A seta de voltar no
     cabeçalho redesenha a conta, sem fechar e reabrir o drawer. */
  function abrirEvento(evento, conta) {
    const convidados = (DADOS.convidados || []).filter(g => g.evento_id === evento.id);
    const presentes = (DADOS.presentes || []).filter(p => p.evento_id === evento.id);
    const recebidos = presentes.filter(p => p.status === 'recebido');

    const somarPessoas = lista => lista.reduce((t, g) => t + pessoasDoConvidado(g), 0);
    const porStatus = st => somarPessoas(convidados.filter(g => g.status === st));
    const somar = lista => lista.reduce((t, p) => t + (Number(p.valor) || 0), 0);

    const convite = evento.slug ? `https://love.com.br/${evento.slug}` : null;

    const dado = (rotulo, valor) => `
      <div class="dados-linha">
        <span class="rotulo">${escapeHtml(rotulo)}</span>
        <span class="valor">${valor}</span>
      </div>`;

    const caixa = (rotulo, valor) => `
      <div class="stat-box">
        <span class="label">${escapeHtml(rotulo)}</span>
        <span class="value">${formatNumber(valor)}</span>
      </div>`;

    abrirPainel({
      title: evento.titulo || 'Sem título',
      subtitle: EVENT_TYPE_LABELS[evento.tipo] || evento.tipo || '',
      back: () => desenhar(conta),
      body: `
        <div class="lista-dados">
          ${dado('Data do evento', escapeHtml(formatDate(evento.data_evento) || '—'))}
          ${dado('Convidados', formatNumber(somarPessoas(convidados)))}
        </div>

        <div class="stat-row stat-row--convidados stat-row--compacto">
          ${caixa('Confirmados', porStatus('confirmado'))}
          ${caixa('Pendentes', porStatus('pendente'))}
          ${caixa('Recusados', porStatus('recusado'))}
        </div>

        <div class="lista-dados">
          ${dado('Presentes na lista', formatNumber(presentes.length))}
          ${dado('Valor da lista de presentes', formatCurrency(somar(presentes)))}
          ${dado('Presentes recebidos', formatNumber(recebidos.length))}
          ${dado('Valor recebido', formatCurrency(somar(recebidos)))}
          ${dado('Status do evento', statusDoEvento(evento))}
          ${dado('Página do convite', convite
            ? `<a href="${escapeHtml(convite)}" target="_blank" rel="noopener" class="link-convite">love.com.br/${escapeHtml(evento.slug)}</a>`
            : '<span class="cell-muted">sem endereço definido</span>')}
        </div>`,
      footer: `
        ${evento.deleted_at ? '<button type="button" class="btn btn-primary" id="btn-restaurar-evento">Restaurar evento</button>' : ''}
        <button type="button" class="btn btn-ghost" id="btn-fechar">Fechar</button>`
    });

    document.getElementById('btn-fechar').addEventListener('click', () => Drawer.close());
    document.getElementById('btn-restaurar-evento')?.addEventListener('click', () =>
      restaurarEvento(evento, () => abrirEvento(evento, conta)));
  }

  const STATUS_EVENTO = { rascunho: 'Rascunho', ativo: 'Ativo', encerrado: 'Encerrado' };

  function statusDoEvento(evento) {
    if (evento.deleted_at) {
      const quando = dataHoraCompleta(evento.deleted_at);
      return `<span class="valor-bloqueado">Excluído pelo criador${quando ? ` em ${escapeHtml(quando)}` : ''}</span>`;
    }
    return escapeHtml(STATUS_EVENTO[evento.status] || evento.status || '—');
  }

  async function classificar(conta, destino) {
    const nome = (document.getElementById('nome-conta')?.value || '').trim();

    if (!nome) {
      toast('Informe o nome antes de classificar.');
      return;
    }

    Drawer.setFooterBusy(true);

    const alvo = destino === 'b2b'
      ? { tabela: 'fornecedores', linha: { id: conta.id, company_name: nome, email: conta.email } }
      : { tabela: 'clientes', linha: { id: conta.id, couple_name: nome, email: conta.email } };

    const { error } = await supabaseClient.from(alvo.tabela).insert(alvo.linha);

    if (!error) {
      await supabaseClient.from('contas_sem_origem').delete().eq('id', conta.id);
    }

    Drawer.setFooterBusy(false);

    if (error) {
      toast(`Não foi possível classificar: ${error.message}`);
      return;
    }

    Drawer.close();
    toast(destino === 'b2b' ? 'Conta movida para Fornecedores.' : 'Conta movida para Anfitriões.');
    window.location.reload();
  }

  return { semear, carregar, abrir, emLinha };
})();
