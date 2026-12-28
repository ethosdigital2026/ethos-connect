const { invoke } = window.__TAURI__.core;
const { listen, emit, emitTo } = window.__TAURI__.event;

// Telas internas do app (abrem como um serviço, sem internet)
const URL_CALCULADORA = 'ethos://calculadora';
const SERVICO_CALCULADORA = {
  id: 'calculadora', nome: 'Calculadora', url: URL_CALCULADORA, tipo: 'calculadora', perfil: 'calculadora', hibernar: true,
};
const ehInterno = (s) => s?.tipo === 'calculadora';

const CONFIG_PADRAO = {
  versao: 1,
  calculadoraAdicionada: true,
  minutosHibernacao: 15,
  barraOculta: false,
  notificacoes: { ativas: true, discretas: false },
  bloqueioMinutos: 0,
  tema: 'claro',
  notasAbertas: false,
  lembretes: [],
  numerosRecentes: [],
  servicos: [
    { id: 'whatsapp', nome: 'WhatsApp', url: 'https://web.whatsapp.com/', tipo: 'whatsapp', perfil: 'whatsapp', hibernar: false },
    { id: 'whatsapp-business', nome: 'WhatsApp Business', url: 'https://web.whatsapp.com/', tipo: 'whatsapp-business', perfil: 'whatsapp-business', hibernar: false },
    { id: 'gmail', nome: 'Gmail', url: 'https://mail.google.com/', tipo: 'site', perfil: 'google', hibernar: true },
    { id: 'agenda', nome: 'Google Agenda', url: 'https://calendar.google.com/', tipo: 'site', perfil: 'google', hibernar: true },
    SERVICO_CALCULADORA,
  ],
};

// Sugestões rápidas no diálogo "Adicionar serviço"
const ATALHOS = [
  { nome: 'WhatsApp (outra conta)', url: 'https://web.whatsapp.com/', tipo: 'whatsapp', perfil: 'proprio', hibernar: false },
  { nome: 'Gmail', url: 'https://mail.google.com/', perfil: 'google', hibernar: true },
  { nome: 'Google Agenda', url: 'https://calendar.google.com/', perfil: 'google', hibernar: true },
  { nome: 'Google Drive', url: 'https://drive.google.com/', perfil: 'google', hibernar: true },
  { nome: 'Instagram', url: 'https://www.instagram.com/direct/inbox/', perfil: 'proprio', hibernar: true },
  { nome: 'Calculadora', url: URL_CALCULADORA, tipo: 'calculadora', perfil: 'calculadora', hibernar: true },
];

const PERFIS_COMPARTILHADOS = ['google', 'geral'];

let config;
let ativo = null;
let bloqueado = false;
let pinDefinido = false;
let servicoInicial = null;
let ultimoTotal = -1;
const estado = {}; // id -> { carregado, ultimoUso, naoLidas, conversa }

const $ = (s) => document.querySelector(s);
const est = (id) => (estado[id] ??= { carregado: false, ultimoUso: 0, naoLidas: 0, conversa: '' });
const servico = (id) => config.servicos.find((s) => s.id === id);
const ehWhatsApp = (s) => !!s?.tipo?.startsWith('whatsapp');
const escapar = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function salvar() {
  await invoke('salvar_config', { conteudo: JSON.stringify(config, null, 2) });
}

// ---------- Ícones ----------
function svgWhatsApp(cor, business) {
  const miolo = business
    ? `<text x="15" y="18.6" text-anchor="middle" font-family="Montserrat,Segoe UI,sans-serif" font-weight="700" font-size="9.5" fill="${cor}">B</text>`
    : `<path d="M12.2 10.6c.3-.7.8-.7 1.1-.7l.7 1.6c.1.3 0 .5-.2.7l-.4.4c.5 1 1.3 1.8 2.3 2.3l.4-.4c.2-.2.5-.3.7-.2l1.6.7c0 .4 0 .8-.7 1.1-.8.4-1.9.2-3.2-.7a8 8 0 0 1-2.6-2.6c-.8-1.3-1-2.4-.6-3.2z" fill="${cor}"/>`;
  return `<svg viewBox="0 0 30 30"><rect width="30" height="30" rx="8" fill="${cor}"/>
    <path d="M15 6.5a8.5 8.5 0 0 0-7.3 12.9L6.6 23.4l4.1-1.1A8.5 8.5 0 1 0 15 6.5z" fill="#fff"/>${miolo}</svg>`;
}

// O serviço de favicons do Google devolve o mesmo "G" para todos os produtos dele
const SVG_GMAIL = `<svg viewBox="0 0 30 30"><rect width="30" height="30" rx="8" fill="#fff"/>
  <path d="M7 10.5v10h3.2v-7.4L15 16.8l4.8-3.7v7.4H23v-10l-1.6-1.2L15 13.6 8.6 9.3z" fill="#EA4335"/>
  <path d="M7 20.5h3.2v-7.4L7 10.5z" fill="#4285F4"/><path d="M19.8 20.5H23v-10l-3.2 2.6z" fill="#34A853"/>
  <path d="M19.8 13.1 23 10.5 21.4 9.3l-1.6 1.2z" fill="#FBBC04"/></svg>`;
const SVG_AGENDA = `<svg viewBox="0 0 30 30"><rect width="30" height="30" rx="8" fill="#fff"/>
  <rect x="6.5" y="6.5" width="17" height="17" rx="2.5" fill="none" stroke="#4285F4" stroke-width="2"/>
  <path d="M6.5 11.5h17" stroke="#4285F4" stroke-width="2"/>
  <text x="15" y="20.8" text-anchor="middle" font-family="Montserrat,Segoe UI,sans-serif" font-weight="700" font-size="8.5" fill="#1A73E8">31</text></svg>`;
const SVG_SINO_DESLIGADO = '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-9.3-5M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/><path d="M3 3l18 18"/></svg>';
const SVG_OLHO_FECHADO = '<svg viewBox="0 0 24 24"><path d="M17.9 17.9A10 10 0 0 1 12 20c-7 0-11-8-11-8a18 18 0 0 1 5.1-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2"/><path d="M1 1l22 22"/></svg>';
const SVG_CALCULADORA = `<svg viewBox="0 0 30 30"><rect width="30" height="30" rx="8" fill="#F5B83D"/>
  <rect x="8.5" y="6" width="13" height="18" rx="2.2" fill="#0E2646"/>
  <rect x="10.5" y="8" width="9" height="3.6" rx="1" fill="#A9B8CF"/>
  <g fill="#fff"><circle cx="11.7" cy="15" r="1.1"/><circle cx="15" cy="15" r="1.1"/><circle cx="18.3" cy="15" r="1.1"/>
  <circle cx="11.7" cy="18.4" r="1.1"/><circle cx="15" cy="18.4" r="1.1"/><circle cx="11.7" cy="21.6" r="1.1"/><circle cx="15" cy="21.6" r="1.1"/></g>
  <rect x="17.2" y="17.4" width="2.2" height="5.3" rx="1.1" fill="#F5B83D"/></svg>`;
const ICONES_POR_SITE = { 'mail.google.com': SVG_GMAIL, 'calendar.google.com': SVG_AGENDA };

function criarIcone(s) {
  const el = document.createElement('span');
  el.className = 'icone';
  if (s.tipo === 'whatsapp') { el.innerHTML = svgWhatsApp('#25D366', false); return el; }
  if (s.tipo === 'whatsapp-business') { el.innerHTML = svgWhatsApp('#128C7E', true); return el; }
  if (s.tipo === 'calculadora') { el.innerHTML = SVG_CALCULADORA; return el; }

  const letra = () => {
    el.textContent = (s.nome || '?').trim().charAt(0).toUpperCase();
    el.classList.add('icone-letra');
  };
  let host;
  try { host = new URL(s.url).hostname; } catch { letra(); return el; }
  if (ICONES_POR_SITE[host]) { el.innerHTML = ICONES_POR_SITE[host]; return el; }
  const img = document.createElement('img');
  img.alt = '';
  img.src = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
  img.addEventListener('error', letra, { once: true });
  el.append(img);
  return el;
}

// ---------- Barra lateral ----------
function render() {
  const lista = $('#lista');
  lista.replaceChildren();
  config.servicos.forEach((s, i) => {
    const e = est(s.id);
    const btn = document.createElement('button');
    const atalho = i < 9 ? ` (Ctrl+${i + 1})` : '';
    btn.className = 'servico';
    btn.classList.toggle('ativo', s.id === ativo);
    btn.classList.toggle('hibernado', !e.carregado);
    btn.title = s.nome + atalho;
    btn.dataset.id = s.id;
    btn.append(criarIcone(s));

    const selo = document.createElement('span');
    selo.className = 'selo';
    btn.append(selo);

    // Marquinha no canto: notificações desligadas ou sem conteúdo
    if (s.notificacoes === 'desligada' || s.notificacoes === 'discreta') {
      const marca = document.createElement('span');
      marca.className = 'marca-notif';
      marca.innerHTML = s.notificacoes === 'desligada' ? SVG_SINO_DESLIGADO : SVG_OLHO_FECHADO;
      btn.append(marca);
      btn.title = `${s.nome}${atalho} · notificações ${s.notificacoes === 'desligada' ? 'desligadas' : 'sem conteúdo'}`;
    }

    btn.addEventListener('click', () => selecionar(s.id));
    btn.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      invoke('menu_servico', { id: s.id, zoom: s.zoom || 100, notificacoes: s.notificacoes || 'normal', interno: ehInterno(s) });
    });
    lista.append(btn);
    atualizarSelo(s.id);
  });
}

function atualizarSelo(id) {
  const selo = document.querySelector(`.servico[data-id="${CSS.escape(id)}"] .selo`);
  if (!selo) return;
  const n = est(id).naoLidas;
  selo.hidden = n === 0;
  selo.textContent = n > 99 ? '99+' : String(n);
}

function seloBarraDeTarefas(total) {
  return new Promise((resolve) => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#E5484D';
    ctx.beginPath();
    ctx.arc(16, 16, 16, 0, Math.PI * 2);
    ctx.fill();
    const texto = total > 99 ? '99+' : String(total);
    ctx.fillStyle = '#fff';
    ctx.font = `700 ${texto.length > 2 ? 13 : texto.length > 1 ? 17 : 21}px Montserrat, Segoe UI, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(texto, 16, 17);
    c.toBlob(async (blob) => resolve(Array.from(new Uint8Array(await blob.arrayBuffer()))), 'image/png');
  });
}

async function atualizarTotal() {
  const total = config.servicos.reduce((soma, s) => soma + est(s.id).naoLidas, 0);
  if (total === ultimoTotal) return;
  ultimoTotal = total;
  const png = total > 0 ? await seloBarraDeTarefas(total) : null;
  invoke('definir_contador', { total, png }).catch(console.error);
}

// ---------- Barra escondida e notificações ----------
async function ocultarBarra(ocultar) {
  config.barraOculta = ocultar;
  document.body.classList.toggle('barra-oculta', ocultar);
  await invoke('ocultar_barra', { ocultar });
  salvar().catch(console.error);
}

function aplicarNotificacoes() {
  const { ativas, discretas } = config.notificacoes;
  const notif = $('#btn-notif');
  notif.classList.toggle('desligado', !ativas);
  notif.title = ativas ? 'Notificações ligadas (clique para desligar)' : 'Notificações desligadas (clique para ligar)';

  const discreto = $('#btn-discreto');
  discreto.disabled = !ativas;
  discreto.classList.toggle('destaque', discretas);
  discreto.title = discretas
    ? 'Modo discreto: avisa só "nova mensagem", sem o conteúdo (clique para mostrar o conteúdo)'
    : 'Mostrando o conteúdo nas notificações (clique para o modo discreto)';

  invoke('definir_notificacoes', { ativas, discretas }).catch(console.error);
}

// Notificações de um serviço só: "normal", "discreta" (sem conteúdo) ou "desligada"
async function mudarNotificacoesServico(s, modo) {
  s.notificacoes = modo;
  await invoke('definir_notificacoes_servico', { id: s.id, modo });
  await salvar();
  render();
}

async function alterarNotificacoes(mudanca) {
  Object.assign(config.notificacoes, mudanca);
  aplicarNotificacoes();
  await salvar();
}

// ---------- Zoom (por serviço, mesmos níveis do Chrome) ----------
const NIVEIS_ZOOM = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
let temporizadorZoom = null;

function proximoZoom(atual, acao) {
  if (acao === 'normal') return 100;
  if (acao === 'mais') return NIVEIS_ZOOM.find((n) => n > atual) ?? NIVEIS_ZOOM.at(-1);
  return [...NIVEIS_ZOOM].reverse().find((n) => n < atual) ?? NIVEIS_ZOOM[0];
}

async function mudarZoom(id, acao) {
  const s = servico(id);
  if (!s) return;
  const novo = proximoZoom(s.zoom || 100, acao);
  s.zoom = novo;
  await invoke('definir_zoom', { id, fator: novo / 100 });
  salvar().catch(console.error);
  if (id === ativo) {
    atualizarZoomBarra();
    // Destaca o número rapidinho para mostrar que mudou
    const nivel = $('#zoom-nivel');
    nivel.classList.add('mudou');
    clearTimeout(temporizadorZoom);
    temporizadorZoom = setTimeout(() => nivel.classList.remove('mudou'), 900);
  }
}

// Mostra na barra o zoom do serviço aberto
function atualizarZoomBarra() {
  const s = ativo && servico(ativo);
  const zoom = s ? s.zoom || 100 : 100;
  $('#zoom-nivel').textContent = `${zoom}%`;
  $('#btn-zoom-menos').disabled = !s || zoom <= NIVEIS_ZOOM[0];
  $('#btn-zoom-mais').disabled = !s || zoom >= NIVEIS_ZOOM.at(-1);
  $('#zoom-nivel').disabled = !s;
}

// ---------- Serviços ----------
async function carregar(s, visivel) {
  await invoke('definir_notificacoes_servico', { id: s.id, modo: s.notificacoes || 'normal' });
  await invoke('abrir_servico', {
    id: s.id, url: s.url, nome: s.nome, perfil: s.perfil, visivel,
  });
  est(s.id).carregado = true;
  if (s.zoom && s.zoom !== 100) await invoke('definir_zoom', { id: s.id, fator: s.zoom / 100 });
}

async function selecionar(id) {
  const s = servico(id);
  if (!s || bloqueado) return;
  if (ativo) est(ativo).ultimoUso = Date.now();
  ativo = id;
  est(id).ultimoUso = Date.now();
  try { localStorage.setItem('ethos-ativo', id); } catch {}

  if (!est(id).carregado) await carregar(s, false);
  if (document.body.classList.contains('expandida')) await recolher(false);
  await invoke('mostrar_servico', { id });
  render();
  atualizarZoomBarra();
  enviarContextoNotas();
}

async function hibernar(id) {
  await invoke('hibernar_servico', { id });
  const e = est(id);
  e.carregado = false;
  e.naoLidas = 0;
  e.conversa = '';
  render();
  atualizarTotal();
  if (id === ativo) mostrarAbertura('Serviço hibernado. Clique no ícone para abrir de novo.');
}

function verificarHibernacao() {
  const limite = (config.minutosHibernacao || 15) * 60_000;
  const agora = Date.now();
  for (const s of config.servicos) {
    const e = est(s.id);
    if (s.hibernar && s.id !== ativo && e.carregado && agora - e.ultimoUso > limite) {
      hibernar(s.id).catch(console.error);
    }
  }
}

// ---------- Tela expandida (abertura e diálogos) ----------
async function expandir() {
  document.body.classList.add('expandida');
  await invoke('ui_expandir', { expandir: true });
}

async function recolher(mostrarAtivo = true) {
  if (bloqueado) return;
  $('#dialogo').hidden = true;
  $('#dialogo').classList.remove('dialogo-largo', 'dialogo-rolavel');
  dialogoDownloadsAberto = false;
  fecharPrevia();
  document.body.classList.remove('com-dialogo');
  if (!ativo || !servico(ativo) || !est(ativo).carregado) {
    mostrarAbertura(config.servicos.length ? 'Escolha um serviço na barra ao lado.' : 'Clique em + para adicionar um serviço.');
    return;
  }
  await invoke('ui_expandir', { expandir: false });
  document.body.classList.remove('expandida');
  if (mostrarAtivo) await invoke('mostrar_servico', { id: ativo });
}

function mostrarAbertura(msg) {
  $('#abertura-msg').textContent = msg;
  $('#dialogo').hidden = true;
  document.body.classList.remove('com-dialogo');
  expandir();
}

function abrirDialogo(html) {
  const form = $('#dialogo');
  form.innerHTML = html;
  form.classList.remove('dialogo-largo', 'dialogo-rolavel');
  dialogoDownloadsAberto = false;
  dialogoLembretesAberto = false;
  fecharPrevia();
  form.hidden = false;
  form.onsubmit = null;
  document.body.classList.add('com-dialogo');
  expandir();
  form.querySelector('[data-acao="cancelar"]')?.addEventListener('click', () => recolher());
  setTimeout(() => form.querySelector('input, select, button')?.focus(), 50);
  return form;
}

function dialogoServico(s = null) {
  const novo = !s;
  const form = abrirDialogo(`
    <h2>${novo ? 'Adicionar serviço' : 'Editar serviço'}</h2>
    ${novo ? `<div class="atalhos">${ATALHOS.map((a, i) => `<button type="button" data-i="${i}"></button>`).join('')}</div>` : ''}
    <div class="campo"><label for="f-nome">Nome</label><input id="f-nome" type="text" maxlength="40" required></div>
    <div class="campo" id="campo-url"><label for="f-url">Endereço do site</label><input id="f-url" type="text" placeholder="https://..." required></div>
    <div class="campo">
      <label for="f-perfil">Login</label>
      <select id="f-perfil">
        <option value="proprio">Separado (só deste serviço)</option>
        <option value="google">Conta Google compartilhada (Gmail, Agenda, Drive)</option>
        <option value="geral">Compartilhado com outros sites</option>
      </select>
      <div class="ajuda">Serviços com o mesmo login ficam conectados juntos. Para outra conta de WhatsApp, use "Separado".</div>
    </div>
    <div class="campo">
      <label for="f-notif">Notificações</label>
      <select id="f-notif">
        <option value="normal">Normais (com quem mandou e o texto)</option>
        <option value="discreta">Sem conteúdo (só "Nova mensagem")</option>
        <option value="desligada">Desligadas (o contador no ícone continua)</option>
      </select>
    </div>
    <div class="campo"><label class="marcar"><input id="f-hib" type="checkbox">
      <span>Hibernar quando ficar sem uso<br><span class="ajuda">Economiza memória, mas enquanto hiberna não chegam notificações.</span></span></label></div>
    <div class="erro" id="f-erro"></div>
    <div class="acoes">
      <button type="button" class="btn-sec" data-acao="cancelar">Cancelar</button>
      <button type="submit" class="btn-pri">${novo ? 'Adicionar' : 'Salvar'}</button>
    </div>`);

  const nome = form.querySelector('#f-nome');
  const url = form.querySelector('#f-url');
  const perfil = form.querySelector('#f-perfil');
  const hib = form.querySelector('#f-hib');
  const notif = form.querySelector('#f-notif');
  let tipoAtalho = null;
  // A calculadora não tem endereço nem login: só dá para mudar o nome
  const ajustarInterno = (interno) => {
    form.querySelector('#campo-url').hidden = interno;
    url.required = !interno;
    for (const sel of ['#f-perfil', '#f-notif']) form.querySelector(sel).closest('.campo').hidden = interno;
  };

  nome.value = s?.nome ?? '';
  url.value = s?.url ?? '';
  perfil.value = s && PERFIS_COMPARTILHADOS.includes(s.perfil) ? s.perfil : 'proprio';
  hib.checked = s ? !!s.hibernar : true;
  notif.value = s?.notificacoes || 'normal';
  ajustarInterno(ehInterno(s));

  form.querySelectorAll('.atalhos button').forEach((b) => {
    const a = ATALHOS[+b.dataset.i];
    b.textContent = a.nome;
    b.addEventListener('click', () => {
      nome.value = a.nome;
      url.value = a.url;
      perfil.value = a.perfil;
      hib.checked = a.hibernar;
      tipoAtalho = a.tipo ?? null;
      ajustarInterno(tipoAtalho === 'calculadora');
    });
  });

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const erro = form.querySelector('#f-erro');
    const interno = (s ? s.tipo : tipoAtalho) === 'calculadora';
    let endereco = interno ? 'https://calculadora.invalid/' : url.value.trim();
    if (!/^https?:\/\//i.test(endereco)) endereco = 'https://' + endereco;
    let u;
    try { u = new URL(endereco); } catch { erro.textContent = 'Endereço inválido.'; return; }
    if (!nome.value.trim()) { erro.textContent = 'Dê um nome ao serviço.'; return; }

    const id = s?.id ?? 's' + Date.now().toString(36);
    const perfilFinal = perfil.value !== 'proprio'
      ? perfil.value
      : (s && !PERFIS_COMPARTILHADOS.includes(s.perfil) ? s.perfil : id);
    const tipo = s?.tipo?.startsWith('whatsapp') || interno ? (s?.tipo ?? tipoAtalho)
      : tipoAtalho ?? (u.hostname === 'web.whatsapp.com' ? 'whatsapp' : 'site');
    const dados = {
      id, nome: nome.value.trim(), url: interno ? URL_CALCULADORA : u.href, tipo,
      perfil: interno ? 'calculadora' : perfilFinal, hibernar: hib.checked, notificacoes: notif.value,
    };
    await invoke('definir_notificacoes_servico', { id, modo: notif.value });

    if (novo) {
      config.servicos.push(dados);
    } else {
      const mudouCarregamento = s.url !== dados.url || s.perfil !== dados.perfil;
      Object.assign(s, dados);
      if (mudouCarregamento && est(id).carregado) await hibernar(id);
    }
    await salvar();
    render();
    await selecionar(id);
  };
}

function dialogoRemover(s) {
  const compartilhado = config.servicos.some((o) => o.id !== s.id && o.perfil === s.perfil);
  const form = abrirDialogo(`
    <h2>Remover serviço</h2>
    <p>Remover <strong id="r-nome"></strong> da barra?</p>
    ${compartilhado
      ? '<p class="ajuda">O login deste serviço é compartilhado com outros, então ele continua salvo.</p>'
      : '<label class="marcar"><input id="r-apagar" type="checkbox" checked> Apagar também o login e os dados salvos</label>'}
    <div class="acoes">
      <button type="button" class="btn-sec" data-acao="cancelar">Cancelar</button>
      <button type="submit" class="btn-perigo">Remover</button>
    </div>`);
  form.querySelector('#r-nome').textContent = s.nome;

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const apagarDados = !compartilhado && form.querySelector('#r-apagar').checked;
    await invoke('remover_servico', { id: s.id, perfil: s.perfil, apagarDados });
    config.servicos = config.servicos.filter((o) => o.id !== s.id);
    delete estado[s.id];
    await salvar();
    if (ativo === s.id) ativo = null;
    render();
    atualizarTotal();
    const proximo = config.servicos[0];
    if (proximo) await selecionar(proximo.id);
    else recolher();
  };
}

const OPCOES_BLOQUEIO = [0, 1, 5, 10, 15, 30, 60];

function dialogoConfig() {
  const form = abrirDialogo(`
    <h2>Configurações</h2>
    <div class="campo">
      <label for="c-min">Hibernar serviços sem uso depois de (minutos)</label>
      <input id="c-min" type="number" min="1" max="480" required>
      <div class="ajuda">Vale só para os serviços marcados para hibernar. Os WhatsApps ficam sempre ativos para receber mensagens.</div>
    </div>

    <div class="secao">
      <h3>Bloqueio com PIN</h3>
      <div id="c-pin-campos"></div>
      <div class="campo">
        <label for="c-bloq">Bloquear depois de</label>
        <select id="c-bloq">${OPCOES_BLOQUEIO.map((m) => `<option value="${m}">${m === 0 ? 'Nunca (só nas outras situações)' : `${m} min sem usar o app`}</option>`).join('')}</select>
        <div class="ajuda">Com PIN, o app também bloqueia ao abrir, quando o computador volta da suspensão e quando o Windows é bloqueado (Win+L). Bloqueado, os WhatsApps continuam conectados e as notificações chegam só como "Nova mensagem".</div>
      </div>
    </div>

    <div class="secao">
      <h3>Aparência</h3>
      <div class="campo">
        <label for="c-tema">Tema</label>
        <select id="c-tema">
          <option value="claro">Claro (azul Ethos)</option>
          <option value="escuro">Escuro</option>
          <option value="sistema">Igual ao Windows</option>
        </select>
        <div class="ajuda">Vale para a barra, as janelas do app, a calculadora e o bloco de notas. O tema do WhatsApp se escolhe nas configurações dele.</div>
      </div>
    </div>

    <div class="secao">
      <h3>Manutenção</h3>
      <div class="botao-linha">
        <div><strong>Espaço</strong><div class="ajuda" id="c-espaco">Calculando…</div></div>
        <button type="button" class="btn-sec" id="c-liberar" disabled>Liberar espaço</button>
      </div>
      <div class="botao-linha">
        <div><strong>Diagnóstico</strong><div class="ajuda" id="c-diag">Copia as informações para mandar ao suporte quando algo der errado.</div></div>
        <button type="button" class="btn-sec" id="c-diagnostico">Copiar diagnóstico</button>
      </div>
      <div class="botao-linha">
        <div><strong>Backup</strong><div class="ajuda" id="c-backup">Serviços, configurações, lembretes e notas. Os logins e o PIN não vão junto.</div></div>
        <span style="display:flex;gap:6px">
          <button type="button" class="btn-sec" id="c-exportar">Exportar</button>
          <button type="button" class="btn-sec" id="c-importar">Importar</button>
        </span>
      </div>
      <input type="file" id="c-arquivo" accept=".json,application/json" hidden>
    </div>

    <p class="ajuda">Clique com o botão direito num ícone para recarregar, abrir no navegador, editar ou remover. Ctrl+1 a Ctrl+9 pulam direto para cada serviço.</p>
    <p class="ajuda" id="c-versao">Ethos Connect · Ethos Digital</p>
    <div class="acoes">
      <button type="button" class="btn-sec" data-acao="cancelar">Cancelar</button>
      <button type="submit" class="btn-pri">Salvar</button>
    </div>`);
  form.classList.add('dialogo-rolavel');

  const min = form.querySelector('#c-min');
  const bloq = form.querySelector('#c-bloq');
  min.value = config.minutosHibernacao || 15;
  bloq.value = String(config.bloqueioMinutos);
  window.__TAURI__.app.getVersion().then((v) => {
    form.querySelector('#c-versao').textContent = `Ethos Connect ${v} · Ethos Digital · atualiza sozinho`;
  }).catch(() => {});
  montarCamposPin(form);

  // O tema muda na hora, sem precisar do "Salvar"
  const tema = form.querySelector('#c-tema');
  tema.value = config.tema || 'claro';
  tema.addEventListener('change', async () => {
    config.tema = tema.value;
    aplicarTema();
    await salvar();
  });

  montarManutencao(form);

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    config.minutosHibernacao = Math.min(480, Math.max(1, Math.round(+min.value || 15)));
    config.bloqueioMinutos = +bloq.value;
    await invoke('definir_bloqueio', { minutos: config.bloqueioMinutos });
    await salvar();
    recolher();
  };
}

// Campos de criar, trocar ou remover o PIN (as ações valem na hora, sem o "Salvar")
function montarCamposPin(form) {
  const area = form.querySelector('#c-pin-campos');
  const campoSenha = (id, rotulo) => `<div class="campo"><label for="${id}">${rotulo}</label>
    <input id="${id}" type="password" inputmode="numeric" maxlength="8" autocomplete="off"></div>`;
  area.innerHTML = pinDefinido
    ? `${campoSenha('p-atual', 'PIN atual')}
       <div class="linha">${campoSenha('p-novo', 'Novo PIN')}${campoSenha('p-conf', 'Repita o novo PIN')}</div>
       <div class="linha" style="justify-content: space-between; align-items: center">
         <button type="button" class="btn-sec" id="p-trocar" style="border:0;border-radius:9px;padding:9px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer">Trocar PIN</button>
         <button type="button" class="btn-texto" id="p-remover">Remover PIN</button>
       </div>`
    : `<div class="linha">${campoSenha('p-novo', 'Crie um PIN (4 a 8 números)')}${campoSenha('p-conf', 'Repita o PIN')}</div>
       <button type="button" class="btn-sec" id="p-criar" style="border:0;border-radius:9px;padding:9px 14px;font:inherit;font-size:13px;font-weight:700;cursor:pointer">Criar PIN</button>`;
  area.insertAdjacentHTML('beforeend', '<div class="erro" id="p-erro"></div><div class="ok" id="p-ok"></div>');

  const valor = (id) => area.querySelector(`#${id}`)?.value.trim() ?? '';
  const erro = (msg) => { area.querySelector('#p-erro').textContent = msg; area.querySelector('#p-ok').textContent = ''; };
  const ok = (msg) => { area.querySelector('#p-ok').textContent = msg; area.querySelector('#p-erro').textContent = ''; };
  area.querySelectorAll('input').forEach((i) => i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, ''); }));

  const mensagemFalha = (r) => (r.esperaSegundos > 0
    ? `PIN atual incorreto. Aguarde ${formatarTempo(r.esperaSegundos)} para tentar de novo.`
    : 'PIN atual incorreto.');

  const novoValido = () => {
    const novo = valor('p-novo');
    if (!/^\d{4,8}$/.test(novo)) { erro('O PIN precisa ter de 4 a 8 números.'); return null; }
    if (novo !== valor('p-conf')) { erro('Os dois PINs não são iguais.'); return null; }
    return novo;
  };

  const definir = async (atual) => {
    const novo = novoValido();
    if (!novo) return;
    try {
      const r = await invoke('definir_pin', { atual, novo });
      if (!r.ok) { erro(mensagemFalha(r)); return; }
      const primeiraVez = !pinDefinido;
      pinDefinido = true;
      $('#btn-cadeado').hidden = false;
      if (primeiraVez && config.bloqueioMinutos === 0) {
        config.bloqueioMinutos = 10;
        form.querySelector('#c-bloq').value = '10';
        await invoke('definir_bloqueio', { minutos: 10 });
        await salvar();
      }
      montarCamposPin(form);
      form.querySelector('#p-ok').textContent = primeiraVez ? 'PIN criado. O app já bloqueia nas situações abaixo.' : 'PIN trocado.';
    } catch (e) { erro(String(e)); }
  };

  area.querySelector('#p-criar')?.addEventListener('click', () => definir(null));
  area.querySelector('#p-trocar')?.addEventListener('click', () => definir(valor('p-atual')));
  area.querySelector('#p-remover')?.addEventListener('click', async () => {
    if (!valor('p-atual')) { erro('Digite o PIN atual para remover.'); return; }
    try {
      const r = await invoke('remover_pin', { atual: valor('p-atual') });
      if (!r.ok) { erro(mensagemFalha(r)); return; }
      pinDefinido = false;
      $('#btn-cadeado').hidden = true;
      montarCamposPin(form);
      ok('PIN removido. O app não bloqueia mais.');
    } catch (e) { erro(String(e)); }
  });
}

// ---------- Aviso simples ----------
function dialogoAviso(titulo, texto, { botao = 'Ok', extra = null } = {}) {
  const form = abrirDialogo(`
    <h2>${escapar(titulo)}</h2>
    <p>${escapar(texto)}</p>
    <div class="acoes">
      ${extra ? `<button type="button" class="btn-sec" id="av-extra">${escapar(extra.texto)}</button>` : ''}
      <button type="submit" class="btn-pri">${escapar(botao)}</button>
    </div>`);
  if (extra) form.querySelector('#av-extra').addEventListener('click', () => extra.acao());
  form.onsubmit = (ev) => { ev.preventDefault(); recolher(); };
  return form;
}

// ---------- Tema ----------
const escuroDoWindows = window.matchMedia('(prefers-color-scheme: dark)');

function aplicarTema() {
  const escolha = config?.tema || 'claro';
  const escuro = escolha === 'escuro' || (escolha === 'sistema' && escuroDoWindows.matches);
  document.documentElement.dataset.tema = escuro ? 'escuro' : 'claro';
  // A calculadora e o bloco de notas acompanham
  emit('tema', escolha).catch(() => {});
}
escuroDoWindows.addEventListener('change', () => aplicarTema());

// ---------- Manutenção: espaço, diagnóstico, backup ----------
const emMB = (b) => `${Math.round((b || 0) / 1_048_576).toLocaleString('pt-BR')} MB`;

async function copiarTexto(texto) {
  try {
    // Se a área de transferência não responder logo, vai para o plano B
    await Promise.race([
      navigator.clipboard.writeText(texto),
      new Promise((_, falha) => setTimeout(() => falha(new Error('sem resposta')), 1500)),
    ]);
    return true;
  } catch {
    // Plano B: o jeito antigo, que funciona mesmo sem permissão da área de transferência
    const t = document.createElement('textarea');
    t.value = texto;
    t.style.position = 'fixed';
    t.style.opacity = '0';
    document.body.append(t);
    t.select();
    const ok = document.execCommand('copy');
    t.remove();
    return ok;
  }
}

function montarManutencao(form) {
  const espaco = form.querySelector('#c-espaco');
  const liberar = form.querySelector('#c-liberar');
  invoke('info_espaco').then((e) => {
    espaco.textContent = `As contas ocupam ${emMB(e.total)}; ${emMB(e.cache)} são cache, que dá para apagar sem desconectar nada.`;
    liberar.disabled = e.cache < 5 * 1_048_576;
    if (liberar.disabled) liberar.title = 'O cache já está pequeno';
  }).catch(() => { espaco.textContent = 'Não consegui medir agora.'; });

  liberar.addEventListener('click', () => {
    const f = abrirDialogo(`
      <h2>Liberar espaço</h2>
      <p>O Ethos Connect vai <strong>fechar e abrir de novo</strong> sozinho e apagar só o cache (cópias de imagens e arquivos do site, que voltam quando precisar).</p>
      <p>Os WhatsApps e as outras contas <strong>continuam conectados</strong>, com as conversas.</p>
      <div class="acoes">
        <button type="button" class="btn-sec" data-acao="cancelar">Agora não</button>
        <button type="submit" class="btn-pri">Liberar e reabrir</button>
      </div>`);
    f.onsubmit = async (ev) => {
      ev.preventDefault();
      f.querySelector('.btn-pri').disabled = true;
      f.querySelector('.btn-pri').textContent = 'Fechando…';
      await invoke('liberar_espaco').catch((e) => dialogoAviso('Não deu certo', String(e)));
    };
  });

  form.querySelector('#c-diagnostico').addEventListener('click', async (ev) => {
    const botao = ev.currentTarget;
    const aviso = form.querySelector('#c-diag');
    botao.disabled = true;
    try {
      const r = await invoke('diagnostico_texto');
      const copiou = await copiarTexto(r.texto);
      aviso.textContent = (copiou ? 'Copiado! Cole na conversa com o suporte (Ctrl+V).' : 'Não consegui copiar.')
        + (r.arquivo ? ` O arquivo também está nos Downloads: ${r.arquivo.nome}` : '');
      aviso.style.color = copiou ? '' : 'var(--vermelho)';
    } catch (e) {
      aviso.textContent = String(e);
    } finally {
      botao.disabled = false;
    }
  });

  form.querySelector('#c-exportar').addEventListener('click', async () => {
    const aviso = form.querySelector('#c-backup');
    try {
      let notas = null;
      try { notas = JSON.parse((await invoke('carregar_notas')) || 'null'); } catch {}
      const backup = {
        tipo: 'ethos-connect-backup',
        versao: 1,
        criadoEm: new Date().toISOString(),
        versaoApp: await window.__TAURI__.app.getVersion().catch(() => ''),
        config,
        notas,
      };
      const d = await invoke('exportar_backup', { conteudo: JSON.stringify(backup, null, 2) });
      aviso.textContent = `Salvo nos Downloads: ${d.nome}. Guarde num lugar seguro (pendrive, Drive…).`;
      invoke('mostrar_download', { id: d.id }).catch(() => {});
    } catch (e) {
      aviso.textContent = `Não consegui exportar: ${e}`;
    }
  });

  const arquivo = form.querySelector('#c-arquivo');
  form.querySelector('#c-importar').addEventListener('click', () => arquivo.click());
  arquivo.addEventListener('change', async () => {
    const f = arquivo.files?.[0];
    if (!f) return;
    let backup;
    try {
      backup = JSON.parse(await f.text());
      if (backup?.tipo !== 'ethos-connect-backup' || !Array.isArray(backup.config?.servicos)) throw new Error();
    } catch {
      form.querySelector('#c-backup').textContent = 'Esse arquivo não é um backup do Ethos Connect.';
      return;
    }
    confirmarImportacao(backup, f.name);
  });
}

function confirmarImportacao(backup, nomeArquivo) {
  const qtd = backup.config.servicos.length;
  const notas = backup.notas?.notas?.length ?? 0;
  const quando = backup.criadoEm ? new Date(backup.criadoEm).toLocaleString('pt-BR') : 'data desconhecida';
  const form = abrirDialogo(`
    <h2>Restaurar backup</h2>
    <p><strong>${escapar(nomeArquivo)}</strong><br>
      Feito em ${escapar(quando)} · ${qtd} ${qtd === 1 ? 'serviço' : 'serviços'} · ${notas} ${notas === 1 ? 'nota' : 'notas'}</p>
    <p>Isso <strong>troca</strong> os serviços, as configurações, os lembretes e as notas deste computador pelos do backup. O app reabre sozinho.</p>
    <p class="ajuda">Os logins não vão no backup: cada WhatsApp e conta Google precisa ser conectado neste computador (um QR code por WhatsApp).</p>
    <div class="acoes">
      <button type="button" class="btn-sec" data-acao="cancelar">Cancelar</button>
      <button type="submit" class="btn-pri">Restaurar e reabrir</button>
    </div>`);
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    form.querySelector('.btn-pri').disabled = true;
    try {
      const novo = { ...structuredClone(CONFIG_PADRAO), ...backup.config, calculadoraAdicionada: true };
      await invoke('salvar_config', { conteudo: JSON.stringify(novo, null, 2) });
      if (backup.notas && Array.isArray(backup.notas.notas)) {
        await invoke('salvar_notas', { conteudo: JSON.stringify(backup.notas) });
      }
      await invoke('reiniciar_app');
    } catch (e) {
      dialogoAviso('Não deu certo', String(e));
    }
  };
}

// ---------- Abrir conversa por número ----------
// Aceita "(11) 98765-4321", "+1 555 123 4567", "011 98765-4321", "0 41 11 98765-4321"
// e links wa.me. Sem código do país, entende como Brasil (+55).
function normalizarNumero(bruto) {
  let t = String(bruto ?? '').trim();
  const link = t.match(/(?:wa\.me\/|phone=)(\+?[\d\s-]+)/i);
  if (link) t = link[1];
  const comPais = t.startsWith('+') || t.startsWith('00');
  let d = t.replace(/\D/g, '');
  if (t.startsWith('00')) d = d.slice(2);
  if (!comPais) {
    const tinhaZero = d.startsWith('0');
    d = d.replace(/^0+/, '');
    // "0 + operadora + DDD + número" (ex.: 0 41 11 987654321): tira a operadora
    if (tinhaZero && (d.length === 12 || d.length === 13) && !d.startsWith('55')) d = d.slice(2);
    if (d.length === 10 || d.length === 11) d = '55' + d;
  }
  return d.length >= 8 && d.length <= 15 ? d : null;
}

function formatarNumero(n) {
  const m = n.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : `+${n}`;
}

function whatsApps() {
  return config.servicos.filter(ehWhatsApp);
}

function dialogoConversa() {
  const lista = whatsApps();
  if (!lista.length) {
    dialogoAviso('Abrir conversa por número', 'Adicione um WhatsApp primeiro (botão + na barra).');
    return;
  }
  const padrao = ehWhatsApp(servico(ativo)) ? ativo : lista[0].id;
  const recentes = (config.numerosRecentes || []).slice(0, 8);
  const form = abrirDialogo(`
    <h2>Abrir conversa por número</h2>
    <div class="campo">
      <label for="cv-num">Número do WhatsApp</label>
      <input id="cv-num" type="tel" placeholder="(11) 98765-4321" autocomplete="off" required>
      <div class="previa-numero" id="cv-previa"></div>
      <div class="ajuda">Com DDD; não precisa salvar o contato. Para outro país, comece com + e o código (ex.: +1). Também aceita link wa.me.</div>
    </div>
    ${lista.length > 1 ? `<div class="campo"><label for="cv-servico">Abrir no</label><select id="cv-servico">${
      lista.map((s) => `<option value="${escapar(s.id)}">${escapar(s.nome)}</option>`).join('')}</select></div>` : ''}
    <div class="campo">
      <label for="cv-texto">Mensagem (opcional)</label>
      <textarea id="cv-texto" maxlength="1500" placeholder="Já deixa a mensagem escrita; você revisa e envia."></textarea>
    </div>
    ${recentes.length ? `<div class="campo"><label>Recentes</label><div class="chips" id="cv-recentes"></div></div>` : ''}
    <div class="erro" id="cv-erro"></div>
    <div class="acoes">
      <button type="button" class="btn-sec" data-acao="cancelar">Cancelar</button>
      <button type="submit" class="btn-pri">Abrir conversa</button>
    </div>`);

  const num = form.querySelector('#cv-num');
  const previa = form.querySelector('#cv-previa');
  const sel = form.querySelector('#cv-servico');
  if (sel) sel.value = padrao;
  const atualizar = () => {
    const n = normalizarNumero(num.value);
    previa.textContent = num.value.trim() ? (n ? `Vai abrir: ${formatarNumero(n)}` : '') : '';
  };
  num.addEventListener('input', atualizar);
  num.addEventListener('paste', () => setTimeout(atualizar, 0));

  const chips = form.querySelector('#cv-recentes');
  for (const r of recentes) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = r.nome ? `${r.nome} · ${formatarNumero(r.numero)}` : formatarNumero(r.numero);
    b.addEventListener('click', () => { num.value = formatarNumero(r.numero); atualizar(); num.focus(); });
    chips?.append(b);
  }

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const erro = form.querySelector('#cv-erro');
    const n = normalizarNumero(num.value);
    if (!n) { erro.textContent = 'Confira o número: com DDD, tipo (11) 98765-4321.'; return; }
    const id = sel ? sel.value : lista[0].id;
    const texto = form.querySelector('#cv-texto').value;
    form.querySelector('.btn-pri').disabled = true;
    try {
      await selecionar(id);
      await invoke('abrir_conversa', { id, numero: n, texto });
      config.numerosRecentes = [{ numero: n }, ...(config.numerosRecentes || []).filter((r) => r.numero !== n)].slice(0, 8);
      await salvar();
    } catch (e) {
      form.querySelector('.btn-pri').disabled = false;
      erro.textContent = String(e);
    }
  };
}

// ---------- Lembretes ("me lembra disso") ----------
const MINUTO = 60_000;
let temporizadorLembretes = null;

function proximaHora(hora, diasAFrente = 0) {
  const d = new Date();
  d.setDate(d.getDate() + diasAFrente);
  d.setHours(hora, 0, 0, 0);
  return d.getTime();
}

function opcoesDeHorario() {
  const agora = Date.now();
  const op = [
    ['Em 30 min', agora + 30 * MINUTO],
    ['Em 1 hora', agora + 60 * MINUTO],
    ['Em 2 horas', agora + 120 * MINUTO],
  ];
  if (new Date().getHours() < 17) op.push(['Hoje 18h', proximaHora(18)]);
  op.push(['Amanhã 9h', proximaHora(9, 1)]);
  return op;
}

function quandoLembrete(ms) {
  const diff = ms - Date.now();
  if (diff <= 0) {
    const min = Math.round(-diff / MINUTO);
    return min < 1 ? 'agora' : min < 60 ? `venceu há ${min} min` : `venceu ${formatarQuando(ms)}`;
  }
  if (diff < 60 * MINUTO) return `em ${Math.max(1, Math.round(diff / MINUTO))} min`;
  return formatarQuando(ms);
}

const lembretesVencidos = () => (config.lembretes || []).filter((l) => l.quando <= Date.now());

function atualizarSeloLembretes() {
  const n = lembretesVencidos().length;
  const selo = $('#selo-lembretes');
  selo.hidden = n === 0;
  selo.textContent = n > 9 ? '9+' : String(n);
  $('#btn-lembretes').classList.toggle('vencido', n > 0);
  const total = (config.lembretes || []).length;
  $('#btn-lembretes').title = n ? `Lembretes: ${n} para agora` : total ? `Lembretes (${total} marcados)` : 'Lembretes: me lembra de responder';
}

async function verificarLembretes() {
  let mudou = false;
  for (const l of config.lembretes || []) {
    if (l.quando <= Date.now() && !l.avisado) {
      l.avisado = true;
      mudou = true;
      const s = servico(l.servico);
      invoke('notificar_lembrete', {
        titulo: `Lembrete: ${l.conversa || s?.nome || 'Ethos Connect'}`,
        corpo: l.nota || (s ? `Hora de responder no ${s.nome}.` : 'Hora de responder.'),
      }).catch(console.error);
    }
  }
  if (mudou) await salvar();
  atualizarSeloLembretes();
  if (dialogoLembretesAberto && !$('#dialogo').hidden) desenharLembretes();
}

let dialogoLembretesAberto = false;

function dialogoLembretes() {
  const s = servico(ativo);
  const conversa = ehWhatsApp(s) ? est(ativo).conversa : '';
  const form = abrirDialogo(`
    <h2>Lembretes</h2>
    <div class="campo">
      <label for="lb-conversa">Me lembra de</label>
      <input id="lb-conversa" type="text" maxlength="120" placeholder="Responder o cliente, mandar o orçamento…">
    </div>
    <div class="linha">
      <div class="campo"><label for="lb-servico">Onde</label><select id="lb-servico">${
        config.servicos.map((o) => `<option value="${escapar(o.id)}">${escapar(o.nome)}</option>`).join('')}</select></div>
    </div>
    <div class="campo">
      <label>Quando</label>
      <div class="chips" id="lb-quando"></div>
      <input id="lb-data" type="datetime-local" style="margin-top:8px" hidden>
    </div>
    <div class="campo"><label for="lb-nota">Observação (opcional)</label>
      <textarea id="lb-nota" maxlength="500" placeholder="Ex.: mandar a proposta revisada"></textarea></div>
    <div class="erro" id="lb-erro"></div>
    <div class="acoes" style="margin-top:6px">
      <button type="button" class="btn-sec" data-acao="cancelar">Fechar</button>
      <button type="submit" class="btn-pri">Criar lembrete</button>
    </div>
    <div class="titulo-lista"><span>Marcados</span></div>
    <div class="lb-lista" id="lb-lista"></div>`);
  form.classList.add('dialogo-largo', 'dialogo-rolavel');
  dialogoLembretesAberto = true;

  const campoConversa = form.querySelector('#lb-conversa');
  if (conversa) campoConversa.value = `Responder ${conversa}`;
  form.querySelector('#lb-servico').value = s ? s.id : config.servicos[0]?.id ?? '';
  const data = form.querySelector('#lb-data');
  let escolhido = null;
  const chips = form.querySelector('#lb-quando');
  const marcar = (b) => chips.querySelectorAll('button').forEach((o) => o.classList.toggle('escolhido', o === b));
  for (const [rotulo, ms] of opcoesDeHorario()) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = rotulo;
    b.addEventListener('click', () => { escolhido = ms; data.hidden = true; marcar(b); });
    chips.append(b);
  }
  const outro = document.createElement('button');
  outro.type = 'button';
  outro.textContent = 'Escolher dia e hora…';
  outro.addEventListener('click', () => {
    escolhido = null;
    data.hidden = false;
    const d = new Date(Date.now() + 60 * MINUTO);
    d.setMinutes(0, 0, 0);
    data.value = new Date(d.getTime() - d.getTimezoneOffset() * MINUTO).toISOString().slice(0, 16);
    marcar(outro);
    data.focus();
  });
  chips.append(outro);
  setTimeout(() => campoConversa.focus(), 60);

  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const erro = form.querySelector('#lb-erro');
    const quando = !data.hidden && data.value ? new Date(data.value).getTime() : escolhido;
    if (!quando) { erro.textContent = 'Escolha quando avisar.'; return; }
    if (quando < Date.now() - MINUTO) { erro.textContent = 'Esse horário já passou.'; return; }
    const texto = campoConversa.value.trim();
    if (!texto) { erro.textContent = 'Escreva do que lembrar.'; campoConversa.focus(); return; }
    const servicoId = form.querySelector('#lb-servico').value;
    config.lembretes = [...(config.lembretes || []), {
      id: 'l' + Date.now().toString(36),
      servico: servicoId,
      conversa: texto,
      // Para tentar abrir a conversa certa depois
      nomeConversa: servicoId === ativo ? conversa : '',
      nota: form.querySelector('#lb-nota').value.trim(),
      quando,
      avisado: false,
    }];
    await salvar();
    erro.textContent = '';
    campoConversa.value = '';
    form.querySelector('#lb-nota').value = '';
    escolhido = null;
    data.hidden = true;
    marcar(null);
    atualizarSeloLembretes();
    desenharLembretes();
  };
  desenharLembretes();
}

function desenharLembretes() {
  const lista = document.querySelector('#lb-lista');
  if (!lista) return;
  lista.replaceChildren();
  const itens = [...(config.lembretes || [])].sort((a, b) => a.quando - b.quando);
  if (!itens.length) {
    const v = document.createElement('div');
    v.className = 'lb-vazio';
    v.textContent = 'Nenhum lembrete marcado.';
    lista.append(v);
    return;
  }
  for (const l of itens) {
    const s = servico(l.servico);
    const item = document.createElement('div');
    item.className = 'lb-item';
    item.classList.toggle('vencido', l.quando <= Date.now());
    const info = document.createElement('div');
    info.className = 'lb-info';
    const t = document.createElement('div');
    t.className = 'lb-titulo';
    t.textContent = l.conversa;
    const d = document.createElement('div');
    d.className = 'lb-detalhe';
    d.textContent = [quandoLembrete(l.quando), s?.nome].filter(Boolean).join(' · ');
    info.append(t, d);
    if (l.nota) {
      const n = document.createElement('div');
      n.className = 'lb-nota';
      n.textContent = l.nota;
      info.append(n);
    }
    const botoes = document.createElement('div');
    botoes.className = 'dl-botoes';
    const botao = (texto, titulo, acao, classe = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = texto;
      b.title = titulo;
      if (classe) b.className = classe;
      b.addEventListener('click', () => acao().catch(console.error));
      botoes.append(b);
    };
    if (s) botao('Abrir', `Abrir o ${s.nome}`, () => abrirLembrete(l));
    botao('+15 min', 'Lembrar de novo daqui a 15 minutos', async () => {
      l.quando = Math.max(Date.now(), l.quando) + 15 * MINUTO;
      l.avisado = false;
      await salvar();
      atualizarSeloLembretes();
      desenharLembretes();
    });
    botao('Feito', 'Concluído: tirar da lista', async () => {
      config.lembretes = config.lembretes.filter((o) => o.id !== l.id);
      await salvar();
      atualizarSeloLembretes();
      desenharLembretes();
    });
    item.append(info, botoes);
    lista.append(item);
  }
}

async function abrirLembrete(l) {
  const s = servico(l.servico);
  if (!s) return;
  await selecionar(s.id);
  if (ehWhatsApp(s) && l.nomeConversa) invoke('focar_conversa', { id: s.id, nome: l.nomeConversa }).catch(() => {});
}

// ---------- Print da tela ----------
async function tirarPrint() {
  if (bloqueado) return;
  if (!$('#dialogo').hidden) await recolher();
  const s = servico(ativo);
  const colar = ehWhatsApp(s) && est(ativo).carregado;
  const botao = $('#btn-print');
  botao.classList.add('esperando');
  setTimeout(() => botao.classList.remove('esperando'), 4000);
  try {
    await invoke('capturar_tela', { colar });
  } catch (e) {
    botao.classList.remove('esperando');
    dialogoAviso('Print da tela', String(e));
  }
}

// ---------- Bloco de notas ----------
function contextoNotas() {
  const s = ativo ? servico(ativo) : null;
  return {
    servico: s?.id ?? null,
    nomeServico: s?.nome ?? '',
    conversa: ehWhatsApp(s) ? est(s.id).conversa || '' : '',
  };
}

let notasCriadas = false;
function enviarContextoNotas() {
  if (notasCriadas) emitTo('notas', 'notas-contexto', contextoNotas()).catch(() => {});
}

async function alternarNotas(abrir = !config.notasAbertas) {
  config.notasAbertas = abrir;
  $('#btn-notas').classList.toggle('ligado', abrir);
  $('#btn-notas').title = abrir ? 'Fechar o bloco de notas' : 'Bloco de notas ao lado da conversa';
  try {
    await invoke('painel_notas', { abrir });
    if (abrir) { notasCriadas = true; enviarContextoNotas(); }
  } catch (e) {
    console.error(e);
  }
  salvar().catch(console.error);
}

listen('notas-pronto', () => { notasCriadas = true; enviarContextoNotas(); });
listen('notas-fechar', () => alternarNotas(false));

listen('servico-conversa', ({ payload }) => {
  est(payload.id).conversa = payload.nome || '';
  if (payload.id === ativo) enviarContextoNotas();
});

// ---------- Novidades da versão ----------
const NOVIDADES = [
  {
    versao: '0.4.0',
    itens: [
      ['<path d="M21 11.5a8.4 8.4 0 0 1-12.3 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z"/><path d="M12 8v7M8.5 11.5h7"/>',
        'Conversa por número', 'Abra uma conversa no WhatsApp só com o número, sem salvar o contato.'],
      ['<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/>',
        'Me lembra disso', 'Marque um lembrete para responder um cliente mais tarde. O app avisa na hora certa.'],
      ['<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
        'Print direto na conversa', 'Recorte um pedaço da tela e ele já entra na conversa aberta, pronto para enviar.'],
      ['<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8"/>',
        'Bloco de notas', 'Anotações ao lado do WhatsApp, separadas por conversa.'],
      ['<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
        'Tema escuro e mais', 'Tema escuro, prévia dos downloads, Ctrl+1 a Ctrl+9 para trocar de serviço, backup e liberar espaço.'],
      ['<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
        'Mais estável', 'O app não abre duas vezes por engano, o que derrubava a sessão do WhatsApp.'],
    ],
  },
];

function compararVersao(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

function dialogoNovidades(desde) {
  const versoes = NOVIDADES.filter((n) => !desde || compararVersao(n.versao, desde) > 0);
  if (!versoes.length) return false;
  const itens = versoes.flatMap((v) => v.itens);
  const form = abrirDialogo(`
    <h2>Novidades do Ethos Connect ${escapar(versoes[0].versao)}</h2>
    <ul class="novidades">${itens.map(([icone, titulo, texto]) => `
      <li><span class="n-icone"><svg viewBox="0 0 24 24">${icone}</svg></span>
        <span><strong>${escapar(titulo)}</strong>${escapar(texto)}</span></li>`).join('')}
    </ul>
    <div class="acoes"><button type="submit" class="btn-pri">Entendi</button></div>`);
  form.classList.add('dialogo-rolavel');
  form.onsubmit = (ev) => { ev.preventDefault(); recolher(); };
  return true;
}

// Recados que aparecem uma vez ao abrir: espaço liberado e novidades da versão
let recadosMostrados = false;
let configExistia = true;
async function mostrarRecadosIniciais() {
  if (recadosMostrados || bloqueado) return;
  recadosMostrados = true;
  const aviso = await invoke('aviso_inicial').catch(() => null);
  if (aviso) { dialogoAviso('Espaço liberado', aviso); return; }
  const versao = await window.__TAURI__.app.getVersion().catch(() => null);
  if (!versao || config.versaoVista === versao) return;
  const anterior = config.versaoVista;
  config.versaoVista = versao;
  await salvar();
  // Instalação nova não precisa da lista de novidades
  if (configExistia) dialogoNovidades(anterior);
}

// ---------- Downloads ----------
// O que os serviços baixam aparece aqui: abrir, mostrar na pasta ou arrastar para fora.
let downloads = [];
let novosDownloads = 0;
let dialogoDownloadsAberto = false;

const TIPOS_ARQUIVO = [
  [/\.(jpe?g|png|gif|webp|bmp|heic|svg)$/i, '#3A9BDC', 'IMG'],
  [/\.(mp4|mov|avi|mkv|webm|3gp)$/i, '#8E5BD8', 'VÍD'],
  [/\.(mp3|ogg|opus|wav|m4a|aac)$/i, '#E07A2E', 'ÁUD'],
  [/\.pdf$/i, '#E5484D', 'PDF'],
  [/\.(docx?|odt|rtf)$/i, '#2B6CD8', 'DOC'],
  [/\.(xlsx?|ods|csv)$/i, '#1B8A4A', 'XLS'],
  [/\.(pptx?|odp)$/i, '#D2562E', 'PPT'],
  [/\.(zip|rar|7z|tar|gz)$/i, '#7A6A55', 'ZIP'],
];

function iconeArquivo(nome) {
  const tipo = TIPOS_ARQUIVO.find(([re]) => re.test(nome));
  const el = document.createElement('span');
  el.className = 'dl-icone';
  el.style.background = tipo ? tipo[1] : '#5B6B82';
  el.textContent = tipo ? tipo[2] : (nome.includes('.') ? nome.split('.').pop().slice(0, 3).toUpperCase() : '?');
  return el;
}

function formatarTamanho(b) {
  if (!b) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toLocaleString('pt-BR', { maximumFractionDigits: i ? 1 : 0 })} ${u[i]}`;
}

function formatarQuando(ms) {
  const d = new Date(ms);
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return `hoje, ${hora}`;
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return `ontem, ${hora}`;
  return `${d.toLocaleDateString('pt-BR')}, ${hora}`;
}

const telaDownloadsVisivel = () => dialogoDownloadsAberto && !$('#dialogo').hidden;

function atualizarSeloDownloads() {
  const selo = $('#selo-downloads');
  selo.hidden = novosDownloads === 0;
  selo.textContent = novosDownloads > 9 ? '9+' : String(novosDownloads);
  const baixando = downloads.some((d) => d.estado === 'baixando');
  $('#btn-downloads').classList.toggle('baixando', baixando);
  $('#btn-downloads').title = baixando ? 'Downloads (baixando…)' : 'Downloads';
}

function dialogoDownloads() {
  novosDownloads = 0;
  atualizarSeloDownloads();
  const form = abrirDialogo(`
    <h2>Downloads</h2>
    <p class="ajuda dl-dica">Arraste um arquivo daqui para a Área de Trabalho, uma pasta ou outro programa.
      Para mandar um arquivo no WhatsApp, arraste do computador direto para a conversa.</p>
    <div id="dl-lista" class="dl-lista"></div>
    <div class="acoes dl-acoes">
      <button type="button" class="btn-texto" id="dl-limpar" title="Tira os itens da lista; os arquivos continuam no computador">Limpar lista</button>
      <span class="espaco"></span>
      <button type="button" class="btn-sec" id="dl-pasta">Abrir pasta Downloads</button>
      <button type="button" class="btn-pri" data-acao="cancelar">Fechar</button>
    </div>`);
  form.classList.add('dialogo-largo');
  dialogoDownloadsAberto = true;
  form.querySelector('#dl-pasta').addEventListener('click', () => invoke('abrir_download', { id: null }).catch(console.error));
  form.querySelector('#dl-limpar').addEventListener('click', () => invoke('limpar_downloads').catch(console.error));
  desenharDownloads();
  invoke('listar_downloads').then((l) => { downloads = l; desenharDownloads(); }).catch(console.error);
}

// Prévia: imagem, PDF, vídeo e áudio abrem aqui mesmo, sem sair do app
const TIPOS_PREVIA = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp',
  pdf: 'application/pdf',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/mp4',
  mp3: 'audio/mpeg', ogg: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', aac: 'audio/aac',
};
const extensao = (nome) => (nome.includes('.') ? nome.split('.').pop().toLowerCase() : '');
const tipoPrevia = (nome) => TIPOS_PREVIA[extensao(nome)] || null;
const LIMITE_MINIATURA = 15 * 1_048_576;
const miniaturas = new Map(); // id -> URL da imagem (fica guardada enquanto o app está aberto)
let urlPrevia = null;

async function urlDoArquivo(d) {
  const bytes = await invoke('ler_download', { id: d.id });
  return URL.createObjectURL(new Blob([bytes], { type: tipoPrevia(d.nome) || 'application/octet-stream' }));
}

const observadorMiniaturas = new IntersectionObserver((entradas) => {
  for (const e of entradas) {
    if (!e.isIntersecting) continue;
    observadorMiniaturas.unobserve(e.target);
    const img = e.target;
    const d = downloads.find((x) => x.id === +img.dataset.id);
    if (!d) continue;
    urlDoArquivo(d).then((url) => {
      miniaturas.set(d.id, url);
      img.src = url;
    }).catch(() => img.replaceWith(iconeArquivo(d.nome)));
  }
}, { rootMargin: '120px' });

function miniatura(d) {
  const ehImagem = (tipoPrevia(d.nome) || '').startsWith('image/');
  if (!ehImagem || d.estado !== 'concluido' || (d.tamanho && d.tamanho > LIMITE_MINIATURA)) return iconeArquivo(d.nome);
  const img = document.createElement('img');
  img.className = 'dl-mini';
  img.alt = '';
  img.draggable = false;
  img.dataset.id = d.id;
  if (miniaturas.has(d.id)) img.src = miniaturas.get(d.id);
  else observadorMiniaturas.observe(img);
  return img;
}

function fecharPrevia() {
  const p = document.querySelector('#dl-previa');
  if (p) p.remove();
  if (urlPrevia && ![...miniaturas.values()].includes(urlPrevia)) URL.revokeObjectURL(urlPrevia);
  urlPrevia = null;
}

async function abrirPrevia(d) {
  fecharPrevia();
  const p = document.createElement('div');
  p.id = 'dl-previa';
  p.className = 'dl-previa';
  p.innerHTML = `<div class="dl-previa-topo"><span class="t"></span>
      <button type="button" data-a="abrir">Abrir</button>
      <button type="button" data-a="pasta">Mostrar na pasta</button>
      <button type="button" data-a="fechar">Voltar (Esc)</button></div>
    <div class="dl-previa-corpo"><span class="msg">Carregando…</span></div>`;
  p.querySelector('.t').textContent = d.nome;
  p.querySelector('[data-a=abrir]').addEventListener('click', () => invoke('abrir_download', { id: d.id }).catch(avisarErro));
  p.querySelector('[data-a=pasta]').addEventListener('click', () => invoke('mostrar_download', { id: d.id }).catch(avisarErro));
  p.querySelector('[data-a=fechar]').addEventListener('click', fecharPrevia);
  document.body.append(p);

  const corpo = p.querySelector('.dl-previa-corpo');
  try {
    const url = miniaturas.get(d.id) || await urlDoArquivo(d);
    if (!p.isConnected) return;
    urlPrevia = url;
    const tipo = tipoPrevia(d.nome) || '';
    let el;
    if (tipo.startsWith('image/')) { el = document.createElement('img'); el.alt = d.nome; }
    else if (tipo.startsWith('video/')) { el = document.createElement('video'); el.controls = true; el.autoplay = true; }
    else if (tipo.startsWith('audio/')) { el = document.createElement('audio'); el.controls = true; el.autoplay = true; }
    else { el = document.createElement('iframe'); el.title = d.nome; }
    el.src = url;
    corpo.replaceChildren(el);
  } catch (e) {
    const msg = corpo.querySelector('.msg');
    if (msg) msg.textContent = String(e);
  }
}

function avisarErro(e) {
  const lista = document.querySelector('#dl-lista');
  if (!lista) return;
  let aviso = lista.parentElement.querySelector('.erro.dl-erro');
  if (!aviso) {
    aviso = document.createElement('div');
    aviso.className = 'erro dl-erro';
    lista.after(aviso);
  }
  aviso.textContent = String(e);
}

// Arrastar para fora: começa o arraste do Windows quando o mouse anda alguns pixels
function permitirArrastar(item, id) {
  item.addEventListener('mousedown', (ev) => {
    if (ev.button !== 0 || ev.target.closest('button')) return;
    ev.preventDefault();
    const x0 = ev.clientX;
    const y0 = ev.clientY;
    const parar = () => {
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', parar);
    };
    const mover = (m) => {
      if (Math.abs(m.clientX - x0) + Math.abs(m.clientY - y0) < 5) return;
      parar();
      item.classList.add('arrastando');
      invoke('arrastar_download', { id })
        .catch(avisarErro)
        .finally(() => item.classList.remove('arrastando'));
    };
    window.addEventListener('mousemove', mover);
    window.addEventListener('mouseup', parar);
  });
}

function desenharDownloads() {
  const lista = document.querySelector('#dl-lista');
  if (!lista) return;
  lista.replaceChildren();
  if (!downloads.length) {
    const vazio = document.createElement('p');
    vazio.className = 'dl-vazio';
    vazio.textContent = 'Nada baixado ainda. O que você baixar no WhatsApp, no Gmail e nos outros serviços aparece aqui.';
    lista.append(vazio);
    return;
  }
  const SITUACAO = { baixando: 'Baixando…', falhou: 'Não terminou', sumiu: 'Apagado ou movido da pasta' };
  for (const d of downloads) {
    const item = document.createElement('div');
    item.className = `dl-item dl-${d.estado}`;
    item.title = d.caminho;

    const info = document.createElement('div');
    info.className = 'dl-info';
    const nome = document.createElement('div');
    nome.className = 'dl-nome';
    nome.textContent = d.nome;
    const detalhe = document.createElement('div');
    detalhe.className = 'dl-detalhe';
    detalhe.textContent = [SITUACAO[d.estado], formatarTamanho(d.tamanho), formatarQuando(d.quando), servico(d.servico)?.nome]
      .filter(Boolean).join(' · ');
    info.append(nome, detalhe);

    const botoes = document.createElement('div');
    botoes.className = 'dl-botoes';
    const botao = (texto, titulo, acao, classe = '') => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = texto;
      b.title = titulo;
      if (classe) b.className = classe;
      b.addEventListener('click', () => acao().catch(avisarErro));
      botoes.append(b);
    };
    const concluido = d.estado === 'concluido';
    if (concluido && tipoPrevia(d.nome)) botao('Ver', 'Ver aqui mesmo, sem abrir outro programa', async () => abrirPrevia(d));
    if (concluido) botao('Abrir', 'Abrir o arquivo', () => invoke('abrir_download', { id: d.id }));
    if (d.estado !== 'baixando') {
      botao('Pasta', 'Mostrar na pasta', () => invoke('mostrar_download', { id: d.id }));
      botao('×', 'Tirar da lista (o arquivo continua no computador)', () => invoke('remover_download', { id: d.id }), 'dl-x');
    }

    const icone = miniatura(d);
    if (concluido && tipoPrevia(d.nome)) {
      icone.style.cursor = 'zoom-in';
      icone.title = 'Ver';
      icone.addEventListener('click', () => abrirPrevia(d));
    }
    item.append(icone, info, botoes);
    if (concluido) {
      item.classList.add('arrastavel');
      item.addEventListener('dblclick', (ev) => {
        if (!ev.target.closest('button')) invoke('abrir_download', { id: d.id }).catch(avisarErro);
      });
      permitirArrastar(item, d.id);
    }
    lista.append(item);
  }
}

listen('downloads', ({ payload }) => {
  downloads = payload;
  atualizarSeloDownloads();
  if (telaDownloadsVisivel()) desenharDownloads();
});

listen('download-concluido', () => {
  if (!telaDownloadsVisivel()) novosDownloads += 1;
  atualizarSeloDownloads();
});


// ---------- Bloqueio com PIN ----------
function formatarTempo(segundos) {
  if (segundos < 60) return `${segundos} s`;
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return s ? `${m} min ${s} s` : `${m} min`;
}

let contagem = null;

function mostrarBloqueio() {
  bloqueado = true;
  document.body.classList.add('bloqueado', 'expandida');
  document.body.classList.remove('com-dialogo');
  $('#dialogo').hidden = true;
  $('#form-pin').hidden = false;
  $('#painel-esqueci').hidden = true;
  $('#campo-pin').value = '';
  if (!contagem) $('#pin-erro').textContent = '';
  setTimeout(() => $('#campo-pin').focus(), 50);
}

async function aposDesbloquear() {
  bloqueado = false;
  document.body.classList.remove('bloqueado');
  const id = ativo && servico(ativo) ? ativo : servicoInicial ?? config.servicos[0]?.id;
  if (id) await selecionar(id);
  else mostrarAbertura('Clique em + para adicionar um serviço.');
  mostrarRecadosIniciais().catch(console.error);
}

function aguardar(segundos) {
  const campo = $('#campo-pin');
  const botao = $('#form-pin .btn-pin');
  campo.disabled = botao.disabled = true;
  clearInterval(contagem);
  let resta = segundos;
  const passo = () => {
    if (resta <= 0) {
      clearInterval(contagem);
      contagem = null;
      campo.disabled = botao.disabled = false;
      $('#pin-erro').textContent = 'Pode tentar de novo.';
      campo.focus();
      return;
    }
    $('#pin-erro').textContent = `Muitas tentativas erradas. Aguarde ${formatarTempo(resta)}.`;
    resta -= 1;
  };
  passo();
  contagem = setInterval(passo, 1000);
}

$('#campo-pin').addEventListener('input', (ev) => {
  ev.target.value = ev.target.value.replace(/\D/g, '');
});

$('#form-pin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const campo = $('#campo-pin');
  const botao = $('#form-pin .btn-pin');
  const pin = campo.value.trim();
  if (!pin || campo.disabled) return;
  botao.disabled = true;
  try {
    const r = await invoke('desbloquear', { pin });
    campo.value = '';
    if (r.ok) {
      $('#pin-erro').textContent = '';
      await aposDesbloquear();
    } else if (r.esperaSegundos > 0) {
      aguardar(r.esperaSegundos);
    } else {
      $('#pin-erro').textContent = r.restantes > 0
        ? `PIN incorreto. Mais ${r.restantes} ${r.restantes === 1 ? 'tentativa' : 'tentativas'} antes de ter que esperar.`
        : 'PIN incorreto.';
      campo.focus();
    }
  } catch (e) {
    $('#pin-erro').textContent = String(e);
  } finally {
    if (!campo.disabled) botao.disabled = false;
  }
});

$('#btn-esqueci').addEventListener('click', () => {
  $('#form-pin').hidden = true;
  $('#painel-esqueci').hidden = false;
});
$('#btn-voltar-pin').addEventListener('click', () => mostrarBloqueio());
$('#btn-apagar-tudo').addEventListener('click', () => {
  $('#btn-apagar-tudo').disabled = true;
  invoke('esqueci_pin').catch((e) => { $('#btn-apagar-tudo').disabled = false; console.error(e); });
});
$('#btn-cadeado').addEventListener('click', () => invoke('bloquear_agora'));

listen('bloqueado', () => mostrarBloqueio());

// Uso da barra conta como atividade (os sites avisam pelo script deles)
let ultimoUsoBarra = 0;
for (const tipo of ['pointerdown', 'keydown', 'wheel', 'mousemove']) {
  window.addEventListener(tipo, () => {
    const agora = Date.now();
    if (!bloqueado && agora - ultimoUsoBarra > 20000) {
      ultimoUsoBarra = agora;
      invoke('registrar_atividade').catch(() => {});
    }
  }, { capture: true, passive: true });
}

// ---------- Eventos ----------
listen('servico-titulo', ({ payload }) => {
  const m = String(payload.titulo ?? '').match(/\((\d+)\)/);
  est(payload.id).naoLidas = m ? +m[1] : 0;
  atualizarSelo(payload.id);
  atualizarTotal();
});

listen('menu-servico', async ({ payload: { acao, id } }) => {
  const s = servico(id);
  if (!s) return;
  if (acao === 'recarregar') {
    if (est(id).carregado) await invoke('recarregar_servico', { id });
    else await selecionar(id);
  } else if (acao === 'navegador') {
    await invoke('abrir_externo', { url: s.url });
  } else if (acao === 'hibernar') {
    if (est(id).carregado) await hibernar(id);
  } else if (acao.startsWith('notif-')) {
    await mudarNotificacoesServico(s, acao.slice(6));
  } else if (acao.startsWith('zoom-')) {
    await mudarZoom(id, acao.slice(5));
  } else if (acao === 'editar') {
    dialogoServico(s);
  } else if (acao === 'remover') {
    dialogoRemover(s);
  }
});

listen('zoom', ({ payload }) => mudarZoom(payload.id, payload.acao));

// Ctrl+1…9: pula para o 1º…9º serviço da barra
function irParaServico(n) {
  const s = config.servicos[n - 1];
  if (s && !bloqueado) selecionar(s.id).catch(console.error);
}

listen('atalho', ({ payload }) => {
  if (payload.acao === 'barra') ocultarBarra(!config.barraOculta);
  else if (payload.acao === 'servico') irParaServico(payload.n);
});

$('#btn-adicionar').addEventListener('click', () => dialogoServico());
$('#btn-downloads').addEventListener('click', () => dialogoDownloads());
$('#btn-conversa').addEventListener('click', () => dialogoConversa());
$('#btn-lembretes').addEventListener('click', () => dialogoLembretes());
$('#btn-print').addEventListener('click', () => tirarPrint());
$('#btn-notas').addEventListener('click', () => alternarNotas());
$('#btn-config').addEventListener('click', () => dialogoConfig());
$('#btn-ocultar').addEventListener('click', () => ocultarBarra(true));
$('#btn-zoom-mais').addEventListener('click', () => ativo && mudarZoom(ativo, 'mais'));
$('#btn-zoom-menos').addEventListener('click', () => ativo && mudarZoom(ativo, 'menos'));
$('#zoom-nivel').addEventListener('click', () => ativo && mudarZoom(ativo, 'normal'));
$('#faixa').addEventListener('click', () => ocultarBarra(false));
$('#btn-notif').addEventListener('click', () => alterarNotificacoes({ ativas: !config.notificacoes.ativas }));
$('#btn-discreto').addEventListener('click', () => alterarNotificacoes({ discretas: !config.notificacoes.discretas }));
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (document.querySelector('#dl-previa')) fecharPrevia();
    else if (!$('#dialogo').hidden) recolher();
  }
  if (ev.ctrlKey && ev.altKey && !ev.shiftKey && ev.code === 'KeyB') {
    ev.preventDefault();
    ocultarBarra(!config.barraOculta);
  }
  if (ev.ctrlKey && !ev.altKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code) && !bloqueado) {
    ev.preventDefault();
    irParaServico(+ev.code.slice(5));
  }
});
document.addEventListener('contextmenu', (ev) => {
  if (!ev.target.closest('input, textarea')) ev.preventDefault();
});

// ---------- Início ----------
async function iniciar() {
  try {
    const texto = await invoke('carregar_config');
    config = texto ? JSON.parse(texto) : null;
  } catch (e) {
    console.error('config inválida, usando padrão', e);
    config = null;
  }
  if (!config || !Array.isArray(config.servicos)) {
    configExistia = false;
    config = structuredClone(CONFIG_PADRAO);
    await salvar();
  }
  config.tema = ['claro', 'escuro', 'sistema'].includes(config.tema) ? config.tema : 'claro';
  config.lembretes = Array.isArray(config.lembretes) ? config.lembretes : [];
  config.numerosRecentes = Array.isArray(config.numerosRecentes) ? config.numerosRecentes : [];
  aplicarTema();
  // Configs salvas por versões anteriores não têm esses campos
  config.notificacoes = { ...CONFIG_PADRAO.notificacoes, ...config.notificacoes };
  config.barraOculta = !!config.barraOculta;
  config.bloqueioMinutos = OPCOES_BLOQUEIO.includes(config.bloqueioMinutos) ? config.bloqueioMinutos : 0;
  // A calculadora entra uma vez como app padrão; se a pessoa remover, não volta sozinha
  if (!config.calculadoraAdicionada) {
    if (!config.servicos.some(ehInterno)) config.servicos.push(structuredClone(SERVICO_CALCULADORA));
    config.calculadoraAdicionada = true;
    await salvar();
  }
  aplicarNotificacoes();
  if (config.barraOculta) await ocultarBarra(true);
  render();

  // Com PIN, o app já abre bloqueado (a parte nativa decide); os serviços carregam
  // por trás para as mensagens continuarem chegando
  const estadoBloqueio = await invoke('estado_bloqueio');
  pinDefinido = estadoBloqueio.pinDefinido;
  $('#btn-cadeado').hidden = !pinDefinido;
  await invoke('definir_bloqueio', { minutos: config.bloqueioMinutos });
  if (estadoBloqueio.bloqueado) mostrarBloqueio();

  // Os que não hibernam já abrem em segundo plano, para receber mensagens
  for (const s of config.servicos.filter((s) => !s.hibernar)) {
    await carregar(s, false).catch(console.error);
  }
  render();

  let inicial = null;
  try { inicial = localStorage.getItem('ethos-ativo'); } catch {}
  if (!servico(inicial)) inicial = config.servicos[0]?.id;
  servicoInicial = inicial;

  await new Promise((r) => setTimeout(r, 900));
  if (bloqueado) {
    // Fica na tela de PIN; o serviço inicial abre depois de desbloquear
  } else if (inicial) await selecionar(inicial);
  else mostrarAbertura('Clique em + para adicionar um serviço.');

  // O bloco de notas volta aberto se estava aberto
  if (config.notasAbertas) await alternarNotas(true);
  setInterval(verificarHibernacao, 30_000);
  verificarLembretes();
  temporizadorLembretes = setInterval(verificarLembretes, 15_000);
  invoke('listar_downloads').then((l) => { downloads = l; atualizarSeloDownloads(); }).catch(console.error);
  mostrarRecadosIniciais().catch(console.error);
}

iniciar();
