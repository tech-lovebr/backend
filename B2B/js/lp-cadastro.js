/* ==========================================================================
   LOVE HUB — Landing de cadastro rápido de fornecedores (/lp1, /lp2...).
   O nome da landing vem de <body data-origem="lp1">. Ele fica guardado neste
   navegador e vai nos dados da conta (origem_cadastro): no e-mail já no
   cadastro; no Google, quando a conta nova chega em signup?completar=1.
   Depois do cadastro a pessoa segue o onboarding normal do Hub.
   ========================================================================== */
(function () {
  const origem = document.body.dataset.origem || '';
  const $ = id => document.getElementById(id);
  try { localStorage.setItem('b2b-origem-cadastro', JSON.stringify({ origem, em: Date.now() })); } catch (e) { /* sem armazenamento */ }

  const form = $('lp-form');
  const campoEmail = $('lp-email');
  const campoSenha = $('lp-senha');
  const erro = $('lp-erro');
  const botao = $('lp-criar');
  const regras = $('lp-regras');

  const mostrarErro = texto => { erro.textContent = texto; erro.classList.remove('is-info'); erro.hidden = false; };

  /* Captura (à direita do título): nome, e-mail, celular, empresa e tipo de
     negócio vão para /api/lp-cadastro, que grava em cadastros_landing (lista
     do Admin › Fornecedores › Cadastros) e manda o e-mail de boas-vindas.
     Depois a caixa vira a criação do acesso (Google ou e-mail e senha). Se a
     api falhar, a pessoa segue para criar o acesso do mesmo jeito. */
  const CHAVE_CAPTURA = 'b2b-lp-cadastro';
  const captura = $('lp-captura');
  const cardConta = $('criar-conta');
  let capturado = null;
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_CAPTURA) || 'null');
    if (g && g.origem === origem && Date.now() - Number(g.em) < 30 * 864e5) capturado = g;
  } catch (e) { /* sem armazenamento */ }

  const primeiroNome = nome => String(nome || '').trim().split(/\s+/)[0] || '';
  function mostrarConta(dados, avisoEmail) {
    captura.hidden = true;
    cardConta.hidden = false;
    if (dados && dados.email && !campoEmail.value) campoEmail.value = dados.email;
    const nome = primeiroNome(dados && dados.nome);
    $('lp-card-titulo').textContent = nome ? 'Pronto, ' + nome + '! Agora crie seu acesso' : 'Crie seu acesso';
    $('lp-card-sub').textContent = avisoEmail && dados && dados.email
      ? 'Enviamos um e-mail de boas-vindas para ' + dados.email + '. Crie seu acesso para cadastrar o seu primeiro produto.'
      : 'Crie seu acesso para cadastrar o seu primeiro produto e encontrar clientes.';
  }
  if (capturado || location.hash === '#criar-conta') mostrarConta(capturado, false);

  // Os botões "Criar conta grátis" da página levam até a caixa da direita.
  const abrirCadastro = () => {
    const alvo = cardConta.hidden ? captura : cardConta;
    alvo.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => { const c = alvo.querySelector('input:not([type="hidden"]):not([tabindex="-1"])'); if (c && !c.closest('[hidden]')) c.focus({ preventScroll: true }); }, 450);
  };
  document.querySelectorAll('[data-lp-criar]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    abrirCadastro();
  }));

  // Celular com máscara: (11) 99999-9999.
  const campoCel = $('lp-celular');
  campoCel.addEventListener('input', () => {
    const d = campoCel.value.replace(/\D/g, '').slice(0, 11);
    campoCel.value = d.length > 10 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7)
      : d.length > 6 ? '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6)
      : d.length > 2 ? '(' + d.slice(0, 2) + ') ' + d.slice(2)
      : d.length ? '(' + d : '';
  });

  const erroCap = $('lp-captura-erro');
  const botaoCap = $('lp-captura-btn');
  $('lp-captura-form').addEventListener('submit', async e => {
    e.preventDefault();
    erroCap.hidden = true;
    const dados = {
      origem,
      nome: $('lp-nome').value.trim(),
      email: $('lp-cap-email').value.trim().toLowerCase(),
      celular: campoCel.value.trim(),
      empresa: $('lp-empresa').value.trim(),
      categoria: $('lp-categoria').value,
      consentimento: $('lp-aceite').checked,
      site: $('lp-site').value
    };
    const falta = (id, texto) => { erroCap.textContent = texto; erroCap.hidden = false; $(id).focus(); };
    if (dados.nome.length < 2) return falta('lp-nome', 'Digite o seu nome.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) return falta('lp-cap-email', 'Digite um e-mail válido.');
    if (dados.celular.replace(/\D/g, '').length < 10) return falta('lp-celular', 'Digite o celular com DDD.');
    if (dados.empresa.length < 2) return falta('lp-empresa', 'Digite o nome da empresa.');
    if (!dados.categoria) return falta('lp-categoria', 'Escolha o tipo de negócio.');
    if (!dados.consentimento) return falta('lp-aceite', 'Para continuar, aceite os Termos e a Política de privacidade.');

    const q = new URLSearchParams(location.search);
    const utm = {};
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].forEach(k => { if (q.get(k)) utm[k] = q.get(k).slice(0, 120); });
    if (Object.keys(utm).length) dados.utm = utm;

    botaoCap.disabled = true;
    botaoCap.textContent = 'Cadastrando...';
    let resposta = null;
    try {
      const r = await fetch('/api/lp-cadastro', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(dados) });
      resposta = await r.json().catch(() => null);
      if (!r.ok) resposta = null;
    } catch (err) { resposta = null; }
    botaoCap.disabled = false;
    botaoCap.textContent = 'Cadastrar';

    capturado = { id: resposta && resposta.id, origem, nome: dados.nome, email: dados.email, empresa: dados.empresa, categoria: dados.categoria, em: Date.now() };
    try { localStorage.setItem(CHAVE_CAPTURA, JSON.stringify(capturado)); } catch (err) { /* sem armazenamento */ }
    const gtag = /** @type {any} */ (window).gtag;
    if (typeof gtag === 'function') gtag('event', 'generate_lead', { origem });
    mostrarConta(capturado, !!(resposta && resposta.email_enviado));
    cardConta.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  $('lp-google').addEventListener('click', () => entrarComGoogleHub(location.origin + '/dashboard'));

  $('lp-ver-senha').addEventListener('click', e => {
    const mostrar = campoSenha.type === 'password';
    campoSenha.type = mostrar ? 'text' : 'password';
    e.currentTarget.textContent = mostrar ? 'Ocultar' : 'Mostrar';
    e.currentTarget.setAttribute('aria-pressed', String(mostrar));
    campoSenha.focus();
  });

  const pintarRegras = () => {
    const r = regrasDaSenhaHub(campoSenha.value);
    regras.querySelectorAll('[data-regra]').forEach(li => li.classList.toggle('is-ok', !!r[li.dataset.regra]));
  };
  campoSenha.addEventListener('focus', () => { regras.hidden = false; pintarRegras(); });
  campoSenha.addEventListener('input', pintarRegras);

  function avisoConfirmeEmail(email) {
    form.hidden = true;
    document.querySelector('.lp-ou').hidden = true;
    $('lp-google').hidden = true;
    $('lp-card-titulo').textContent = 'Confirme seu e-mail';
    $('lp-card-sub').textContent = 'Enviamos um link para ' + email + '. Clique nele para continuar o cadastro. Confira também o spam.';
    const reenviar = $('lp-reenviar');
    reenviar.hidden = false;
    reenviar.onclick = async () => {
      reenviar.disabled = true;
      const { error } = await supabaseClient.auth.resend({ type: 'signup', email, options: { emailRedirectTo: location.origin + '/dashboard' } });
      reenviar.textContent = error ? 'Aguarde um minuto e tente de novo' : 'E-mail reenviado';
    };
  }

  form.addEventListener('submit', async e => {
    e.preventDefault();
    erro.hidden = true;
    const email = campoEmail.value.trim();
    const password = campoSenha.value;
    if (!email) { mostrarErro('Digite o seu e-mail.'); campoEmail.focus(); return; }
    if (!senhaCumpreRegrasHub(password)) {
      regras.hidden = false;
      pintarRegras();
      campoSenha.focus();
      return;
    }
    botao.disabled = true;
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: location.origin + '/dashboard',
        data: { role: 'fornecedor', precisa_completar: true, origem_cadastro: origem, ...(capturado && capturado.empresa ? { company_name: capturado.empresa } : {}), ...(capturado && capturado.categoria ? { category: capturado.categoria } : {}), ...dadosDoDispositivo() }
      }
    });
    botao.disabled = false;
    if (error) {
      const recusada = mensagemSenhaRecusada(error);
      if (recusada) { mostrarErro(recusada); campoSenha.focus(); return; }
      mostrarErro(/already registered/i.test(error.message || '') ? 'Esse e-mail já tem uma conta. Tente entrar.' : 'Não foi possível criar sua conta. Confira os dados e tente de novo.');
      return;
    }
    // Com a confirmação ligada, o Supabase não dá erro para e-mail repetido:
    // devolve a conta sem nenhuma identidade.
    if (data?.user && Array.isArray(data.user.identities) && !data.user.identities.length) {
      mostrarErro('Esse e-mail já tem uma conta. Tente entrar.');
      return;
    }
    try { if (data?.user?.id) localStorage.setItem('b2b-onboarding-empresa', data.user.id); } catch (err) { /* sem armazenamento */ }
    if (!data?.session) { avisoConfirmeEmail(email); return; }
    location.href = 'signup?completar=1';
  });
})();
