/**
 * ==========================================================================
 * HOLOC Eventos v2.1.0 — Aplicação Real (Firebase + Cloudinary + QR + PDF)
 * Design System & Animações integrados | Zero dados falsos
 * Arquivo: js/app.js
 * ==========================================================================
 */

import { APP_VERSION } from './config/firebase-config.js';
import { otimizarUrlCloudinary } from './config/cloudinary-config.js';
import { uploadImagemCloudinary } from './services/cloudinary-service.js';
import {
  observarSessao,
  loginComGoogle,
  sairDaConta,
  obterPapelUsuario,
  sincronizarPerfilUsuario,
  salvarDadosPerfil,
  carregarEventosTodos,
  carregarMeusEventosInscritos,
  criarNovoEvento,
  atualizarInfoEvento,
  atualizarTipoCertificado,
  excluirEvento,
  inscreverNoEvento,
  cadastrarNaPortaria,
  registrarCheckin,
  registrarCoffeeBreak,
  carregarPesquisaEvento,
  salvarPesquisaEvento,
  carregarRespostasPesquisa,
  enviarRespostaPesquisa,
  registrarPagamento,
  cancelarMinhaInscricao,
  alterarPapelCertificadoInscrito,
  emitirCertificadosEvento,
  validarCertificadoPublico,
  salvarSorteio,
  carregarUsuariosAdmin,
  definirPapelUsuario,
  observarInscricoesPortaria,
  definirAcessoEquipeEvento,
  limparSorteiosEvento,
  excluirMinhaContaCompleta
} from './services/firebase-service.js';
import {
  CATEGORIAS,
  PLACEHOLDERS_CERT,
  PAPEIS_CERT,
  TEXTO_CERT_PADRAO,
  escapeHtml,
  formatarHoraCurta,
  formatarDataEventoCurta,
  formatarDataExtenso,
  sortearIndiceSeguro,
  calcularSha256,
  preencherTextoCertificado,
  baixarArquivoTexto,
  exportarInscritosCSV,
  gerarPdfListaPresenca,
  gerarPdfCertificado
} from './utils/helpers.js';

const $ = (sel, root = document) => root.querySelector(sel);
const ic = (id, cls = 'ic') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${id}"/></svg>`;

const state = {
  user: null,
  perfil: null,
  papel: 'participante',
  tab: 'eventos',
  cat: 'Todos',
  q: '',
  eventos: [],
  meusInscritos: [],
  usuariosAdmin: [],
  orgEventoId: '',
  orgSub: 'cfg',
  orgInscritos: [],
  orgUnsub: null,
  pesqLoadedFor: null,
  pesqDraft: [],
  pesqAnonimaDraft: false,
  pesqRespostas: [],
  pesqMode: 'editor',
  portariaMode: 'Entrada',
  portariaBusca: '',
  certPapel: 'participante',
  scannerInstance: null,
  countdownTimer: null,
  adminOwnerFilter: 'todos',
  adminStatusFilter: 'todos',
  adminBusca: '',
  coffeeBusca: '',
  equipeBusca: '',
  pagamentoBusca: '',
  pagamentoFiltro: 'todos',
  sorteioApenasPresentes: true,
  sorteioSemRepetir: true,
  sorteioPremioAtual: '',
  sorteioRodando: false,
  sorteioUltimoVencedor: null,
  userMenuOpen: false,
  ingFiltro: 'ativos',
  adminSort: 'recentes',
  adminEvLimit: 10,
  adminUserLimit: 10
};

const OFFLINE_QUEUE_KEY = 'holoc_eventos_v2_pending_sync';
const OFFLINE_CACHE_KEY = 'holoc_eventos_v2_inscritos_cache_';

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = String(msg);
  $('#toasts')?.append(el);
  setTimeout(() => el.classList.add('out'), 3000);
  setTimeout(() => el.remove(), 3350);
}

function flash(kind, texto) {
  const map = { g: ['ok', 'check'], y: ['warn', 'cal'], r: ['bad', 'x'] };
  const [cls, iconId] = map[kind] || ['ok', 'check'];
  const el = document.createElement('div');
  el.className = `flash ${cls} on`;
  el.innerHTML = `${ic(iconId, 'ic xxl')}<div>${escapeHtml(texto)}</div>`;
  document.body.append(el);
  setTimeout(() => el.remove(), 1200);
}

function dispararConfete() {
  const cores = ['#14b8a6', '#10b981', '#f59e0b', '#38bdf8', '#f8fafc'];
  for (let i = 0; i < 36; i++) {
    const c = document.createElement('i');
    c.className = 'conf';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = cores[i % cores.length];
    c.style.setProperty('--dx', `${(Math.random() - 0.5) * 180}px`);
    c.style.animationDelay = `${Math.random() * 0.4}s`;
    document.body.append(c);
    setTimeout(() => c.remove(), 2700);
  }
}

function getPendingQueue() {
  try { return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]'); } catch { return []; }
}
function savePendingQueue(list) {
  localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(list));
}

async function sincronizarFilaOffline() {
  const queue = getPendingQueue();
  if (!queue.length || !navigator.onLine) return;
  const restantes = [];
  for (const item of queue) {
    try {
      if (item.tipo === 'entrada') await registrarCheckin(item.eventoId, item.uid, true);
      else if (item.tipo === 'coffee') await registrarCoffeeBreak(item.eventoId, item.uid, true);
    } catch { restantes.push(item); }
  }
  savePendingQueue(restantes);
  if (restantes.length < queue.length) {
    toast(`${queue.length - restantes.length} registro(s) offline sincronizado(s)!`);
  }
}
window.addEventListener('online', () => sincronizarFilaOffline());

function pararScanner() {
  if (state.scannerInstance) {
    state.scannerInstance.stop().catch(() => {});
    state.scannerInstance = null;
  }
}
function pararListenerPortaria() {
  if (typeof state.orgUnsub === 'function') { state.orgUnsub(); state.orgUnsub = null; }
}
function pararCountdown() {
  if (state.countdownTimer) { clearInterval(state.countdownTimer); state.countdownTimer = null; }
}

function eventosPublicados() {
  return state.eventos.filter((e) => e.status === 'publicado' && !e.arquivado);
}
function eventosPendentes() {
  return state.eventos.filter((e) => e.status === 'pendente_aprovacao');
}
function ehDonoOuAdmin(ev) {
  if (!state.user || !ev) return false;
  return state.papel === 'super_admin' || ev.ownerUid === state.user.uid;
}
function eventosGerenciaveis() {
  if (state.papel === 'super_admin') return state.eventos;
  if (!state.user) return [];
  return state.eventos.filter((e) => !e.arquivado && (e.ownerUid === state.user.uid || e.equipe?.[state.user.uid] === true));
}
function getEventoPorId(id) {
  return state.eventos.find((e) => e.id === id) || null;
}

function contarEventosDoMes() {
  const now = new Date();
  return state.eventos.filter((e) => {
    if (!e.criadoEm) return false;
    const dt = new Date(e.criadoEm);
    return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
  }).length;
}

function classificarStatusEvento(ev) {
  if (ev.certificadosLiberados || ev.arquivado) return 'encerrado';
  if (!ev.dataInicio) return 'aberto';
  const dt = new Date(ev.dataInicio);
  if (Number.isNaN(dt.getTime())) return 'aberto';
  const diffDias = (dt.getTime() - Date.now()) / 86400000;
  if (diffDias < -1) return 'encerrado';
  if (diffDias > 14) return 'breve';
  return 'aberto';
}

function combinarFiltro(ev) {
  const catOk =
    state.cat === 'Todos' ||
    ev.categoria === state.cat ||
    (state.cat === 'Com Coffee Break' && ev.temCoffeeBreak);
  const termo = state.q.trim().toLowerCase();
  const txtOk =
    !termo ||
    `${ev.titulo || ''} ${ev.local || ''} ${ev.categoria || ''}`.toLowerCase().includes(termo);
  return catOk && txtOk;
}

function bgGradient(ev) {
  const hue = Math.abs([...String(ev.titulo || 'H')].reduce((a, c) => a + c.charCodeAt(0), 0)) % 360;
  return `linear-gradient(135deg,hsl(${hue} 60% 26%),hsl(${(hue + 50) % 360} 65% 14%))`;
}

function bgStyle(ev) {
  if (ev.bannerUrl) {
    const url = escapeHtml(otimizarUrlCloudinary(ev.bannerUrl, 1200));
    return `background-image:url('${url}');background-size:cover;background-position:center;`;
  }
  return `background:${bgGradient(ev)};`;
}

function obterUrlEmbedMapa(ev) {
  const url = String(ev.mapsUrl || '').trim();
  const mCoord = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (mCoord) return `https://www.google.com/maps?q=${mCoord[1]},${mCoord[2]}&output=embed`;
  const mQ = url.match(/[?&]q=([^&]+)/);
  if (mQ) return `https://www.google.com/maps?q=${mQ[1]}&output=embed`;
  const loc = String(ev.local || '').trim();
  if (loc) return `https://www.google.com/maps?q=${encodeURIComponent(loc)}&output=embed`;
  return '';
}

function parseValorNumerico(val) {
  const s = String(val ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return 0;
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(norm);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function formatarValorBrl(val) {
  const n = parseValorNumerico(val);
  if (n <= 0) return 'Pago';
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function isPagamentoPendente(ev, ins) {
  return Boolean(ev?.isPago && ins?.pagamentoStatus === 'pendente');
}

function getProximoPremioSorteio(ev) {
  const lista = Array.isArray(ev?.premiosSorteio) ? ev.premiosSorteio.map((x) => String(x || '').trim()).filter(Boolean) : [];
  const manual = String(state.sorteioPremioAtual || '').trim();
  if (manual) {
    return { nome: manual, index: 0, total: lista.length || 1, restantes: 1, concluido: false, manual: true };
  }
  if (!lista.length) {
    return { nome: '', index: 0, total: 0, restantes: 0, concluido: false, manual: false };
  }
  const usados = {};
  (ev?.sorteios || []).forEach((s) => {
    const k = String(s?.premio || '').trim();
    if (k) usados[k] = (usados[k] || 0) + 1;
  });
  let idxRest = -1;
  let restantes = 0;
  for (let i = 0; i < lista.length; i += 1) {
    const nome = lista[i];
    if (usados[nome] > 0) {
      usados[nome] -= 1;
    } else {
      if (idxRest === -1) idxRest = i;
      restantes += 1;
    }
  }
  if (idxRest === -1) {
    return { nome: '', index: lista.length, total: lista.length, restantes: 0, concluido: true, manual: false };
  }
  return { nome: lista[idxRest], index: idxRest + 1, total: lista.length, restantes, concluido: false, manual: false };
}

const GENEROS_OPCOES = ['Feminino', 'Masculino', 'Não binário', 'Outro', 'Prefiro não informar'];

function calcularFaixaEtaria(dataNascimento) {
  if (!dataNascimento) return 'Prefiro não informar';
  const nasc = new Date(`${dataNascimento}T00:00:00`);
  if (Number.isNaN(nasc.getTime())) return 'Prefiro não informar';
  const hoje = new Date();
  let idade = hoje.getFullYear() - nasc.getFullYear();
  const m = hoje.getMonth() - nasc.getMonth();
  if (m < 0 || (m === 0 && hoje.getDate() < nasc.getDate())) idade--;
  if (idade < 0 || idade > 120) return 'Prefiro não informar';
  if (idade <= 17) return 'Até 17';
  if (idade <= 24) return '18–24';
  if (idade <= 34) return '25–34';
  if (idade <= 44) return '35–44';
  return '45+';
}

function renderBadgeStatus(ev) {
  if (ev.arquivado) return ['c-warn', 'Arquivado'];
  if (!ev.inscricoesAbertas) return ['c-bad', 'Inscrições encerradas'];
  if (ev.certificadosLiberados) return ['b-info', 'Certificados liberados'];
  if (ev.isPago) {
    const preco = formatarValorBrl(ev.valorInscricao);
    return [ev.temCoffeeBreak ? 'c-warn is-coffee-mythic' : 'c-warn', ev.temCoffeeBreak ? `${preco} · Coffee Break` : `${preco} · Certificado`];
  }
  if (ev.temCoffeeBreak) return ['c-ok is-coffee-mythic', 'Gratuito · Coffee Break'];
  return ['b-teal', 'Gratuito · Certificado'];
}

function formatarContagemRegressiva(alvoIso) {
  if (!alvoIso) return { ended: false, text: '', urgent: false };
  const alvo = new Date(alvoIso).getTime();
  if (Number.isNaN(alvo)) return { ended: false, text: '', urgent: false };
  const diff = alvo - Date.now();
  if (diff <= 0) return { ended: true, text: 'Encerrado', urgent: false };
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    ended: false,
    urgent: diff < 86400000,
    text: `${d > 0 ? `${d}d ` : ''}${pad(h)}h ${pad(m)}m ${pad(s)}s`
  };
}

async function recarregarDados() {
  try {
    state.eventos = await carregarEventosTodos();
    if (state.user) {
      state.meusInscritos = await carregarMeusEventosInscritos(state.user.uid, state.eventos, state.user.email || '');
      if (state.papel === 'super_admin') {
        state.usuariosAdmin = await carregarUsuariosAdmin().catch(() => []);
      }
    } else {
      state.meusInscritos = [];
      state.usuariosAdmin = [];
    }
    const ger = eventosGerenciaveis();
    if (ger.length && !ger.some((e) => e.id === state.orgEventoId)) {
      state.orgEventoId = ger[0].id;
    }
    render();
  } catch (err) {
    console.error('[HOLOC v2.0.3]', err);
    toast('Erro ao carregar dados do Firebase.');
  }
}

function assinarPortariaSeNecessario() {
  pararListenerPortaria();
  if (state.tab !== 'org' || !state.orgEventoId) return;
  const ev = getEventoPorId(state.orgEventoId);
  if (!ev || !state.user) return;
  try {
    const cached = localStorage.getItem(OFFLINE_CACHE_KEY + ev.id);
    if (cached) state.orgInscritos = JSON.parse(cached);
  } catch {}
  state.orgUnsub = observarInscricoesPortaria(
    ev.id,
    (lista) => {
      state.orgInscritos = lista;
      try { localStorage.setItem(OFFLINE_CACHE_KEY + ev.id, JSON.stringify(lista)); } catch {}
      if (state.tab === 'org' && ['por', 'cof', 'equ', 'sor'].includes(state.orgSub)) renderViewOnly();
    },
    () => toast('Sem permissão ou conexão instável ao observar inscritos.')
  );
}

/* --------------------------------------------------------------------------
   Views
   -------------------------------------------------------------------------- */
function vEventos() {
  const pubs = eventosPublicados().filter(combinarFiltro);
  const hero = pubs.find((e) => e.destaque) || pubs[0] || null;

  const renderCard = (ev, i) => {
    const [cls, lbl] = renderBadgeStatus(ev);
    return `
      <article class="ev" data-cat="${escapeHtml(ev.categoria || '')}" style="--i:${i}" data-a="open" data-id="${escapeHtml(ev.id)}">
        <div class="ev-img">
          <i style="${bgStyle(ev)}"></i>
          <span class="chip ${cls}">${escapeHtml(lbl)}</span>
        </div>
        <div class="ev-b">
          <h4>${escapeHtml(ev.titulo)}</h4>
          <p class="meta">
            <span>${ic('cal')}${escapeHtml(formatarDataEventoCurta(ev.dataInicio))}</span>
            <span>${ic('pin')}${escapeHtml(ev.local || 'UFMA')}</span>
          </p>
        </div>
      </article>
    `;
  };

  if (!pubs.length && !state.q && state.cat === 'Todos') {
    return `
      <div class="empty">
        ${ic('cal')}
        <h3 style="margin:12px 0 6px;color:var(--t)">Nenhum evento publicado ainda</h3>
        <p class="soft" style="margin-bottom:18px">Entre com sua conta Google e clique em <b>Criar evento</b> para cadastrar o primeiro evento oficial do HOLOC.</p>
        <button class="btn btn-p" type="button" data-a="create">${ic('plus')}Criar primeiro evento</button>
      </div>
    `;
  }

  // Quando há mais de 1 evento e sem busca ativa, exibe o destaque compacto no topo sem duplicá-lo na grade
  const usarHero = Boolean(hero && pubs.length > 1 && !state.q && state.cat === 'Todos');
  const listaBase = usarHero ? pubs.filter((e) => e.id !== hero.id) : pubs;

  const secao = (titulo, st) => {
    const lista = listaBase.filter((e) => classificarStatusEvento(e) === st);
    if (!lista.length) return '';
    const gridCls = lista.length === 1 ? 'grid grid-1' : lista.length === 2 ? 'grid grid-2' : 'grid';
    return `
      <div class="sec">
        <h2>${escapeHtml(titulo)}</h2>
        ${lista.length > 3 ? '<a href="#" data-a="all">Ver todos</a>' : `<span class="sec-count">${lista.length} ${lista.length === 1 ? 'evento' : 'eventos'}</span>`}
      </div>
      <div class="${gridCls}">${lista.map((ev, i) => {
        if (lista.length === 1) {
          const [cls, lbl] = renderBadgeStatus(ev);
          const resumo = String(ev.descricao || '').trim();
          return `
            <article class="ev ev-wide" data-cat="${escapeHtml(ev.categoria || '')}" style="--i:${i}" data-a="open" data-id="${escapeHtml(ev.id)}">
              <div class="ev-img">
                <i style="${bgStyle(ev)}"></i>
                <span class="chip ${cls}">${escapeHtml(lbl)}</span>
              </div>
              <div class="ev-b">
                <span class="ev-eyebrow">${ev.destaque ? 'Em destaque' : escapeHtml(ev.categoria || 'Evento')}</span>
                <h4>${escapeHtml(ev.titulo)}</h4>
                ${resumo ? `<p class="ev-desc">${escapeHtml(resumo)}</p>` : ''}
                <p class="meta">
                  <span>${ic('cal')}${escapeHtml(formatarDataEventoCurta(ev.dataInicio))}</span>
                  <span>${ic('pin')}${escapeHtml(ev.local || 'UFMA')}</span>
                </p>
                <div class="ev-cta">
                  <button class="btn btn-p" type="button" data-a="open" data-id="${escapeHtml(ev.id)}">Ver detalhes e inscrever-se</button>
                </div>
              </div>
            </article>
          `;
        }
        return renderCard(ev, i);
      }).join('')}</div>
    `;
  };

  const corpo =
    secao('Inscrições abertas', 'aberto') +
    secao('Em breve', 'breve') +
    secao('Encerrados (Certificados)', 'encerrado');

  const heroStatus = hero ? renderBadgeStatus(hero) : null;

  return `
    ${usarHero ? `
      <article class="hero hero-split" data-cat="${escapeHtml(hero.categoria || '')}" data-a="open" data-id="${escapeHtml(hero.id)}">
        <div class="hero-c">
          <div class="hero-tags">
            <span class="badge b-teal">${hero.destaque ? 'Em destaque' : escapeHtml(hero.categoria || 'Evento')}</span>
            ${heroStatus ? `<span class="chip ${heroStatus[0]}">${escapeHtml(heroStatus[1])}</span>` : ''}
          </div>
          <h1>${escapeHtml(hero.titulo)}</h1>
          <p class="meta">
            <span>${ic('cal')}${escapeHtml(formatarDataEventoCurta(hero.dataInicio))}</span>
            <span>${ic('pin')}${escapeHtml(hero.local || 'UFMA')}</span>
          </p>
          <button class="btn btn-p" type="button" data-a="open" data-id="${escapeHtml(hero.id)}">Ver detalhes e inscrever-se</button>
        </div>
        <div class="hero-media">
          <i style="${bgStyle(hero)}"></i>
        </div>
      </article>
    ` : ''}
    <div class="toolbar-cat">
      <div class="pills">
        ${CATEGORIAS.map((c) => `<button type="button" class="pill ${c === state.cat ? 'on' : ''}" data-a="cat" data-c="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}
      </div>
      <span class="cat-total">${pubs.length} ${pubs.length === 1 ? 'evento' : 'eventos'}</span>
    </div>
    ${corpo || '<div class="empty"><p>Nenhum evento encontrado para esse filtro.</p></div>'}
  `;
}

function vPerfil() {
  if (!state.user) {
    return `
      <div class="empty">
        ${ic('ticket')}
        <h3 style="margin:12px 0 6px;color:var(--t)">Entre com sua conta Google</h3>
        <p class="soft" style="margin-bottom:18px">Acesse seus ingressos, códigos QR, pagamentos e certificados digitais em um só lugar.</p>
        <button class="btn btn-p" type="button" data-a="login">Entrar com Google</button>
      </div>
    `;
  }

  const classificarIng = ({ evento, inscricao }) => {
    if (inscricao.cancelado) return 'cancelados';
    if (evento.arquivado || classificarStatusEvento(evento) === 'encerrado') return 'encerrados';
    if (isPagamentoPendente(evento, inscricao)) return 'pendentes';
    return 'ativos';
  };

  const todos = state.meusInscritos.map((item) => ({ ...item, grupo: classificarIng(item) }));
  const counts = {
    ativos: todos.filter((x) => x.grupo === 'ativos').length,
    pendentes: todos.filter((x) => x.grupo === 'pendentes').length,
    cancelados: todos.filter((x) => x.grupo === 'cancelados').length,
    encerrados: todos.filter((x) => x.grupo === 'encerrados').length
  };
  const filtro = state.ingFiltro || 'ativos';
  const filtrados = todos.filter((x) => x.grupo === filtro);

  const pills = [
    ['ativos', 'Ativos'],
    ['pendentes', 'Pendentes'],
    ['cancelados', 'Cancelados'],
    ['encerrados', 'Encerrados']
  ];

  const vazioTxt = {
    ativos: 'Você não tem ingressos ativos no momento.',
    pendentes: 'Nenhum pagamento pendente.',
    cancelados: 'Nenhuma inscrição cancelada.',
    encerrados: 'Nenhum evento encerrado ainda.'
  }[filtro] || 'Nenhum ingresso encontrado.';

  const renderIngCard = ({ evento, inscricao, grupo }) => {
    const pagPendente = isPagamentoPendente(evento, inscricao);
    const temCert = Boolean(evento.certificadosLiberados && inscricao.presente && !inscricao.cancelado);
    const cbLiberado = evento.temCoffeeBreak && evento.coffeeBreakLiberado && !pagPendente && !inscricao.cancelado;
    const linkMapa = evento.mapsUrl || (evento.local ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(evento.local)}` : '');

    let chipCls = 'c-ok';
    let chipLbl = 'Confirmado';
    if (grupo === 'cancelados') { chipCls = 'c-bad'; chipLbl = 'Cancelado'; }
    else if (grupo === 'pendentes') { chipCls = 'c-warn'; chipLbl = 'Pagamento pendente'; }
    else if (grupo === 'encerrados') { chipCls = temCert ? 'b-info' : ''; chipLbl = temCert ? 'Certificado liberado' : 'Encerrado'; }
    else if (inscricao.presente) { chipCls = 'c-ok'; chipLbl = 'Presente'; }

    const ctaHtml =
      grupo === 'ativos'
        ? `<button class="btn btn-p full" type="button" data-a="open-qr-modal" data-ev="${escapeHtml(evento.id)}">${ic('qr')}Abrir QR Code</button>`
        : grupo === 'pendentes'
        ? `<button class="btn btn-w full" type="button" data-a="open-pix-modal" data-ev="${escapeHtml(evento.id)}">Ver Pix / pagamento</button>`
        : grupo === 'encerrados' && temCert
        ? `<button class="btn btn-ok full" type="button" data-a="dl-cert" data-ev="${escapeHtml(evento.id)}">${ic('dl')}Baixar certificado</button>`
        : '';

    return `
      <article class="tk-card ${grupo === 'pendentes' ? 'is-pend' : grupo === 'cancelados' ? 'is-canc' : inscricao.presente ? 'is-ok' : ''}">
        <div class="ev-img" data-a="open" data-id="${escapeHtml(evento.id)}" style="cursor:pointer">
          <i style="${bgStyle(evento)}"></i>
          <span class="chip ${chipCls}">${escapeHtml(chipLbl)}</span>
        </div>
        <div class="tk-card-body">
          <h4>${escapeHtml(evento.titulo)}</h4>
          <div class="tk-meta">
            <span>${ic('cal')}${escapeHtml(formatarDataEventoCurta(evento.dataInicio))}</span>
            <div class="tk-loc">
              <span>${ic('pin')}${escapeHtml(evento.local || 'UFMA')}</span>
              ${linkMapa ? `<a href="${escapeHtml(linkMapa)}" target="_blank" rel="noopener noreferrer">Ver mapa</a>` : ''}
            </div>
          </div>

          <div class="tk-actions">
            ${!inscricao.cancelado ? `
              <button class="tk-act" type="button" data-a="open-qr-modal" data-ev="${escapeHtml(evento.id)}">${ic('qr')}<span>${pagPendente ? 'Ver código (aguardando pagamento)' : 'Ver ingresso (QR Code)'}</span></button>
            ` : ''}
            ${pagPendente ? `
              <button class="tk-act is-warn" type="button" data-a="open-pix-modal" data-ev="${escapeHtml(evento.id)}">${ic('ticket')}<span>Pix / instruções de pagamento</span></button>
            ` : ''}
            ${evento.temCoffeeBreak && !inscricao.cancelado ? (() => {
              const pesqPendente = Boolean(evento.exigirPesquisaCoffee) && !inscricao.pesquisaRespondida && !inscricao.coffeeRetirado;
              return `
              <div class="tk-act tk-act-static ${inscricao.coffeeRetirado ? 'is-ok' : pesqPendente ? 'is-warn' : ''}">
                ${ic('coffee')}
                <span class="grow">${
                  inscricao.coffeeRetirado
                    ? `Coffee Break retirado (${formatarHoraCurta(inscricao.coffeeRetiradoEm)})`
                    : pesqPendente
                    ? 'Pesquisa pendente p/ Coffee Break'
                    : cbLiberado
                    ? (inscricao.presente ? 'Coffee Break liberado' : 'Coffee Break (confirme entrada)')
                    : 'Coffee Break (aguardando liberação)'
                }</span>
                ${pesqPendente ? `<button class="btn btn-w btn-sm" type="button" data-a="open-pesq" data-ev="${escapeHtml(evento.id)}">Responder</button>` : ''}
                ${!pesqPendente && cbLiberado && inscricao.presente && !inscricao.coffeeRetirado ? `<button class="btn btn-ok btn-sm" type="button" data-a="cb-self" data-ev="${escapeHtml(evento.id)}">Confirmar</button>` : ''}
              </div>`;
            })() : ''}
            ${temCert ? `
              <button class="tk-act is-ok" type="button" data-a="dl-cert" data-ev="${escapeHtml(evento.id)}">${ic('award')}<span>Baixar certificado (PDF)</span></button>
            ` : ''}
            ${(grupo === 'ativos' || grupo === 'pendentes') && !inscricao.presente ? `
              <button class="tk-act is-danger" type="button" data-a="cancel-ins" data-ev="${escapeHtml(evento.id)}">${ic('x')}<span>Cancelar inscrição</span></button>
            ` : ''}
          </div>
          ${ctaHtml ? `<div class="tk-cta">${ctaHtml}</div>` : ''}
        </div>
      </article>
    `;
  };

  return `
    <div class="ing-head">
      <div>
        <h2>Meus ingressos</h2>
        <p class="soft">Acompanhe inscrições, QR Codes de entrada, pagamentos e certificados liberados.</p>
      </div>
      <button class="btn btn-g" type="button" data-a="refresh">Atualizar</button>
    </div>

    <div class="ing-pills">
      ${pills.map(([k, lbl]) => `
        <button type="button" class="pill ${filtro === k ? 'on' : ''} ${k === 'pendentes' && counts.pendentes > 0 ? 'has-warn' : ''}" data-a="ing-filtro" data-f="${k}">
          ${lbl} <span class="pill-cnt">${counts[k]}</span>
        </button>
      `).join('')}
    </div>

    ${filtrados.length
      ? `<div class="tk-grid">${filtrados.map(renderIngCard).join('')}</div>`
      : `<div class="empty">${ic('ticket')}<p style="margin-top:10px">${escapeHtml(vazioTxt)}</p></div>`}
  `;
}

function vOrg() {
  const ger = eventosGerenciaveis();
  const meusPendentes = state.user ? state.eventos.filter((e) => e.ownerUid === state.user.uid && e.status !== 'publicado') : [];
  const avisoPend = meusPendentes.length ? `
    <div class="card org-pend-box">
      <div class="cfg-sec-head" style="margin-bottom:8px">
        <h3>Seus envios em análise</h3>
        <p class="soft">Eventos enviados para aprovação do HOLOC.</p>
      </div>
      ${meusPendentes.map((p) => `
        <div class="li">
          <div class="grow">
            <b>${escapeHtml(p.titulo)}</b>
            ${p.motivoAjuste ? `<p class="soft" style="color:#fca5a5">Recado da equipe: ${escapeHtml(p.motivoAjuste)}</p>` : ''}
          </div>
          <span class="chip ${p.status === 'ajustes_solicitados' ? 'c-bad' : 'c-warn'}">${p.status === 'ajustes_solicitados' ? 'Ajustes solicitados' : 'Aguardando aprovação'}</span>
        </div>
      `).join('')}
    </div>
  ` : '';
  if (!ger.length) {
    if (avisoPend) return avisoPend;
    return `
      <div class="empty">
        ${ic('gear')}
        <p style="margin:12px 0 18px">Você não possui eventos ativos para organizar no momento.</p>
        <button class="btn btn-p" type="button" data-a="create">${ic('plus')}Criar evento</button>
      </div>
    `;
  }
  const ev = getEventoPorId(state.orgEventoId) || ger[0];
  state.orgEventoId = ev.id;
  const ins = state.orgInscritos || [];
  const presentes = ins.filter((p) => p.presente).length;
  const pct = ev.vagasMaximas > 0 ? Math.min(100, Math.round((ins.length / ev.vagasMaximas) * 100)) : 0;
  const pendentesOffline = getPendingQueue().length;

  if (state.orgSub === 'pag' && !ev.isPago) state.orgSub = 'cfg';
  if (state.orgSub === 'cof' && !ev.temCoffeeBreak) state.orgSub = 'cfg';
  const subBtn = (k, label) => `<button type="button" class="${state.orgSub === k ? 'on' : ''}" data-a="org-sub" data-k="${k}">${label}</button>`;

  let corpo = '';
  if (state.orgSub === 'cfg') {
    corpo = `
      <form id="form-org-cfg" class="sub on cfg-stack">
        <div class="card">
          <div class="cfg-sec-head">
            <h3>Controles do evento</h3>
            <p class="soft">Ative ou desative os recursos que aparecem para os participantes e para a equipe.</p>
          </div>
          <div class="cfg-toggles">
            <label class="cfg-tg">
              <div class="grow">
                <b>Inscrições abertas</b>
                <p class="soft">Permite novas inscrições na vitrine. Desative para encerrar manualmente antes do prazo ou antes de lotar.</p>
              </div>
              <span class="tg"><input name="inscricoesAbertas" type="checkbox" ${ev.inscricoesAbertas !== false ? 'checked' : ''}><i></i></span>
            </label>
            <label class="cfg-tg">
              <div class="grow">
                <b>Tem Coffee Break</b>
                <p class="soft">Ativa a aba Coffee Break e exibe o cartão animado do café no ingresso dos participantes.</p>
              </div>
              <span class="tg"><input name="temCoffeeBreak" id="org-tem-cb" type="checkbox" ${ev.temCoffeeBreak ? 'checked' : ''}><i></i></span>
            </label>
            <label class="cfg-tg ${ev.temCoffeeBreak ? '' : 'is-disabled'}" id="org-cb-release-card">
              <div class="grow">
                <b>Liberar retirada agora</b>
                <p class="soft">Libera o botão de confirmação e o registro no balcão do Coffee Break para quem já entrou.</p>
              </div>
              <span class="tg"><input name="coffeeBreakLiberado" id="org-cb-release" type="checkbox" ${ev.coffeeBreakLiberado ? 'checked' : ''} ${ev.temCoffeeBreak ? '' : 'disabled'}><i></i></span>
            </label>
            <label class="cfg-tg ${ev.temCoffeeBreak ? '' : 'is-disabled'}" id="org-pesq-card">
              <div class="grow">
                <b>Exigir pesquisa antes do Coffee Break</b>
                <p class="soft">Trava a retirada do Coffee Break até o participante responder a pesquisa na aba <b>Pesquisa</b>.</p>
              </div>
              <span class="tg"><input name="exigirPesquisaCoffee" id="org-exigir-pesq" type="checkbox" ${ev.exigirPesquisaCoffee ? 'checked' : ''} ${ev.temCoffeeBreak ? '' : 'disabled'}><i></i></span>
            </label>
            <label class="cfg-tg">
              <div class="grow">
                <b>Evento pago (Pix / link externo)</b>
                <p class="soft">Ativa a aba Pagamentos e mostra o Pix no ingresso até você confirmar a baixa manualmente.</p>
              </div>
              <span class="tg"><input name="isPago" id="org-is-pago" type="checkbox" ${ev.isPago ? 'checked' : ''}><i></i></span>
            </label>
          </div>

          <div id="org-pago-fields" class="pago-fields" style="display:${ev.isPago ? 'block' : 'none'}">
            <div class="form">
              <label class="f">Valor da inscrição (R$)<input class="inp" name="valorInscricao" value="${escapeHtml(ev.valorInscricao || '')}" placeholder="Ex.: 20,00"></label>
              <label class="f">Chave Pix (opcional)<input class="inp" name="pixChave" value="${escapeHtml(ev.pixChave || '')}" placeholder="CPF, CNPJ, e-mail, celular ou aleatória"></label>
              <label class="f full">Link externo de pagamento (opcional)<input class="inp" name="pagamentoLink" type="url" value="${escapeHtml(ev.pagamentoLink || '')}" placeholder="https://..."></label>
              <label class="f full">Instruções / prazo do comprovante (opcional)<textarea class="inp" name="pagamentoInstrucoes" rows="2" placeholder="Ex.: Envie o comprovante no WhatsApp (98) 9xxxx-xxxx até 24h antes.">${escapeHtml(ev.pagamentoInstrucoes || '')}</textarea></label>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="cfg-sec-head">
            <h3>Informações básicas</h3>
            <p class="soft">Título e descrição exibidos na vitrine e na página do evento.</p>
          </div>
          <div class="form">
            <label class="f full">Título<input class="inp" name="titulo" required value="${escapeHtml(ev.titulo)}"></label>
            <label class="f full">Descrição<textarea class="inp" name="descricao" rows="4">${escapeHtml(ev.descricao || '')}</textarea></label>
          </div>
        </div>

        <div class="card">
          <div class="cfg-sec-head">
            <h3>Data, local e vagas</h3>
            <p class="soft">O sistema fecha automaticamente quando o prazo acaba ou quando as vagas lotam.</p>
          </div>
          <div class="form">
            <label class="f">Data e hora do evento<input class="inp" name="dataInicio" type="datetime-local" value="${escapeHtml(ev.dataInicio || '')}"></label>
            <label class="f">Encerramento das inscrições (opcional)<input class="inp" name="inscricoesEncerramEm" type="datetime-local" value="${escapeHtml(ev.inscricoesEncerramEm || '')}"></label>
            <label class="f">Local<input class="inp" name="local" value="${escapeHtml(ev.local || '')}"></label>
            <label class="f">Vagas máximas (0 = ilimitado)<input class="inp" name="vagasMaximas" type="number" min="0" value="${Number(ev.vagasMaximas) || 0}"></label>
            <label class="f full">Link do Google Maps (opcional)<input class="inp" name="mapsUrl" type="url" value="${escapeHtml(ev.mapsUrl || '')}" placeholder="https://maps.app.goo.gl/... ou URL completa"></label>
          </div>
        </div>

        <div class="card">
          <div class="cfg-sec-head">
            <h3>Banner de divulgação</h3>
            <p class="soft">Imagem horizontal 16:9 exibida na vitrine e no card de ingresso.</p>
          </div>
          <label class="drop drop-banner">
            <div class="prev ${ev.bannerUrl ? 'on' : ''}" id="org-banner-thumb" style="${ev.bannerUrl ? `background-image:url('${escapeHtml(otimizarUrlCloudinary(ev.bannerUrl, 600))}')` : ''}"></div>
            <div class="drop-info">
              ${ic('up', 'ic')}
              <b>Clique para enviar ou trocar o banner</b>
              <small>Recomendado: 1280 × 720 px (16:9) · JPG, PNG ou WebP · Máx. 5 MB</small>
              <span id="org-banner-info" class="upload-info"></span>
            </div>
            <input id="org-banner-file" class="img-check" data-target="org-banner-info" data-thumb="org-banner-thumb" data-maxmb="5" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
          </label>
        </div>

        <div class="cfg-savebar">
          <button class="btn btn-p lg" type="submit">Salvar alterações</button>
        </div>

        ${ehDonoOuAdmin(ev) ? `
        <div class="zone">
          <h4>Zona de encerramento</h4>
          <div class="zone-b">
            <div>
              <b>${ev.arquivado ? 'Desarquivar evento' : 'Arquivar evento'}</b>
              <p class="soft">Tira o evento da vitrine e encerra seu acesso ativo. Os certificados continuam disponíveis para os participantes.</p>
            </div>
            <button class="btn btn-w" type="button" data-a="toggle-arch" data-id="${escapeHtml(ev.id)}">${ic('box')}${ev.arquivado ? 'Desarquivar' : 'Arquivar evento'}</button>
          </div>
          <div class="zone-b">
            <div>
              <b>Excluir evento</b>
              <p class="soft">Remove permanentemente o evento e suas inscrições. Os códigos de certificado já emitidos continuam validando publicamente.</p>
            </div>
            <button class="btn btn-d" type="button" data-a="del-ev" data-id="${escapeHtml(ev.id)}">${ic('trash')}Excluir evento</button>
          </div>
        </div>` : ''}
      </form>
    `;
  } else if (state.orgSub === 'por') {
    const busca = state.portariaBusca.trim().toLowerCase();
    const filtrados = ins.filter((p) => !busca || `${p.nome || ''} ${p.email || ''} ${p.documento || ''} ${p.tokenQr || ''}`.toLowerCase().includes(busca));
    corpo = `
      <div class="card sub on">
        <div class="row-h wrap">
          <b>${ins.length}${ev.vagasMaximas > 0 ? ` / ${ev.vagasMaximas} vagas ocupadas` : ' inscrito(s)'} · ${presentes} presente(s)</b>
          <span class="chip ${pendentesOffline ? 'c-warn' : 'c-ok'}">Offline · ${pendentesOffline} pendente(s)</span>
        </div>
        ${ev.vagasMaximas > 0 ? `<div class="bar occ"><i style="--w:${pct}%"></i></div>` : ''}

        <div class="row-h wrap">
          <div class="acts">
            <button class="btn btn-ok" type="button" data-a="open-qr" data-mode="Entrada">${ic('cam')}Ler QR (Entrada)</button>
            <button class="btn btn-g" type="button" data-a="walkin">${ic('plus')}Cadastro na hora</button>
          </div>
          <form id="form-quick-entrada" class="acts" style="flex:1;min-width:240px">
            <input id="quick-entrada-code" class="inp" style="flex:1" placeholder="Digitar código QR, CPF ou matrícula…">
            <button class="btn btn-p" type="submit">Validar Entrada</button>
          </form>
        </div>

        <div id="qr-reader"></div>

        <div class="note">
          <b>Como definir Monitores, Palestrantes e Organização:</b> use o seletor ao lado do nome abaixo. Para liberar o acesso à aba Organização para a equipe, abra a aba <b>Equipe</b>.
        </div>

        <input id="portaria-busca" class="inp" style="margin-bottom:10px" placeholder="Filtrar lista por nome, e-mail, CPF/matrícula ou código QR…" value="${escapeHtml(state.portariaBusca)}">

        ${filtrados.map((p) => {
          const ok = p.presente;
          return `
            <div class="li">
              <div class="grow">
                <b>${escapeHtml(p.nome)}</b>
                <p class="soft">${escapeHtml(p.documento || p.email || '')} · ${escapeHtml(PAPEIS_CERT[p.papelCertificado]?.label || 'Participante')}${isPagamentoPendente(ev, p) ? ' · <span class="chip c-warn" style="padding:2px 8px;font-size:.72rem">Pagamento pendente</span>' : ''}</p>
              </div>
              <div class="acts">
                <select class="inp inp-sm sel-papel-cert" data-uid="${escapeHtml(p.uid || p.id)}">
                  ${Object.entries(PAPEIS_CERT).map(([k, v]) => `<option value="${k}" ${(p.papelCertificado || 'participante') === k ? 'selected' : ''}>${v.label}</option>`).join('')}
                </select>
                <button type="button" class="btn ${ok ? 'btn-g' : 'btn-p'}" data-a="validar-uid" data-uid="${escapeHtml(p.uid || p.id)}" data-mode="Entrada">
                  ${ok ? `${ic('check')}Presente` : 'Confirmar Entrada'}
                </button>
              </div>
            </div>
          `;
        }).join('') || '<p class="soft" style="padding:16px 0">Nenhum inscrito encontrado.</p>'}
      </div>
    `;
  } else if (state.orgSub === 'pag') {
    const valorNum = parseValorNumerico(ev.valorInscricao);
    const pagosCount = ins.filter((p) => p.pagamentoStatus !== 'pendente').length;
    const pendentesCount = ins.length - pagosCount;
    const arrecadado = pagosCount * valorNum;
    const buscaPag = state.pagamentoBusca.trim().toLowerCase();
    const listPag = ins.filter((p) => {
      const pend = p.pagamentoStatus === 'pendente';
      const stOk = state.pagamentoFiltro === 'todos' || (state.pagamentoFiltro === 'pendente' ? pend : !pend);
      const txtOk = !buscaPag || `${p.nome || ''} ${p.email || ''} ${p.documento || ''} ${p.tokenQr || ''}`.toLowerCase().includes(buscaPag);
      return stOk && txtOk;
    });
    corpo = `
      <div class="card sub on">
        <div class="row-h wrap">
          <b>Pagamentos · ${escapeHtml(formatarValorBrl(ev.valorInscricao))}</b>
          <span class="chip c-ok">${pagosCount} pago(s)${valorNum > 0 ? ` · ${escapeHtml(arrecadado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }))}` : ''}</span>
        </div>
        <div class="kpis" style="margin:12px 0">
          <div class="kpi"><b>${pagosCount}</b><span>Confirmados</span></div>
          <div class="kpi"><b>${pendentesCount}</b><span>Pendentes</span></div>
          <div class="kpi"><b>${ins.length}</b><span>Total inscritos</span></div>
        </div>
        <div class="filtro-pills">
          <button type="button" class="btn ${state.pagamentoFiltro === 'todos' ? 'btn-p' : 'btn-g'}" data-a="pag-filtro" data-f="todos">Todos (${ins.length})</button>
          <button type="button" class="btn ${state.pagamentoFiltro === 'pendente' ? 'btn-w' : 'btn-g'}" data-a="pag-filtro" data-f="pendente">Pendentes (${pendentesCount})</button>
          <button type="button" class="btn ${state.pagamentoFiltro === 'pago' ? 'btn-ok' : 'btn-g'}" data-a="pag-filtro" data-f="pago">Pagos (${pagosCount})</button>
        </div>
        <input id="pagamento-busca" class="inp" style="margin-bottom:10px" placeholder="Filtrar por nome, e-mail, CPF/matrícula ou código QR…" value="${escapeHtml(state.pagamentoBusca)}">
        ${listPag.map((p) => {
          const pend = p.pagamentoStatus === 'pendente';
          return `
            <div class="li">
              <div class="grow">
                <b>${escapeHtml(p.nome)}</b>
                <p class="soft">${escapeHtml(p.documento || p.email || '')} · ${pend ? 'Aguardando confirmação' : `Pago${p.pagoEm ? ` em ${escapeHtml(formatarHoraCurta(p.pagoEm))}` : ''}`}</p>
              </div>
              <div class="acts">
                <span class="chip ${pend ? 'c-warn' : 'c-ok'}">${pend ? 'Pendente' : 'Pago'}</span>
                <button type="button" class="btn ${pend ? 'btn-ok' : 'btn-g'}" data-a="toggle-pagamento" data-uid="${escapeHtml(p.uid || p.id)}" data-pago="${pend ? '1' : '0'}">
                  ${pend ? 'Confirmar pagamento' : 'Marcar pendente'}
                </button>
              </div>
            </div>
          `;
        }).join('') || '<p class="soft" style="padding:16px 0">Nenhum registro encontrado.</p>'}
      </div>
    `;
  } else if (state.orgSub === 'cof') {
    const retirados = ins.filter((p) => p.coffeeRetirado).length;
    const basePresentes = presentes;
    const pctCof = basePresentes > 0 ? Math.min(100, Math.round((retirados / basePresentes) * 100)) : 0;
    const buscaCof = state.coffeeBusca.trim().toLowerCase();
    const listCof = ins.filter((p) => !buscaCof || `${p.nome || ''} ${p.email || ''} ${p.documento || ''} ${p.tokenQr || ''}`.toLowerCase().includes(buscaCof));
    corpo = `
      <div class="card sub on">
        <div class="row-h wrap">
          <b>${ic('coffee')} Coffee Break: ${retirados} / ${basePresentes} presente(s) retiraram</b>
          <button class="btn ${ev.coffeeBreakLiberado ? 'btn-w' : 'btn-ok'}" type="button" data-a="toggle-cb-release" data-id="${escapeHtml(ev.id)}">
            ${ev.coffeeBreakLiberado ? 'Travar retirada' : 'Liberar retirada agora'}
          </button>
        </div>
        <div class="bar occ"><i style="--w:${pctCof}%"></i></div>
        <div class="row-h wrap">
          <button class="btn btn-ok" type="button" data-a="open-qr" data-mode="Coffee Break">${ic('cam')}Ler QR (Coffee)</button>
          <form id="form-quick-coffee" class="acts" style="flex:1;min-width:240px">
            <input id="quick-coffee-code" class="inp" style="flex:1" placeholder="Digitar código QR, CPF ou matrícula…">
            <button class="btn btn-p" type="submit">Liberar Coffee</button>
          </form>
        </div>
        <div id="qr-reader"></div>
        <input id="coffee-busca" class="inp" style="margin:10px 0" placeholder="Filtrar por nome, CPF, matrícula ou código QR…" value="${escapeHtml(state.coffeeBusca)}">
        ${listCof.map((p) => `
          <div class="li">
            <div class="grow">
              <b>${escapeHtml(p.nome)}</b>
              <p class="soft">${escapeHtml(p.documento || p.email || '')} · ${p.presente ? 'Presente' : 'Ainda não entrou'}${ev.exigirPesquisaCoffee ? ` · ${p.pesquisaRespondida ? '<span class="t-ok">Pesquisa OK</span>' : '<span class="t-warn">Pesquisa pendente</span>'}` : ''}</p>
            </div>
            <button type="button" class="btn ${p.coffeeRetirado ? 'btn-g' : 'btn-ok'}" data-a="validar-uid" data-uid="${escapeHtml(p.uid || p.id)}" data-mode="Coffee Break">
              ${p.coffeeRetirado ? `${ic('check')}Retirado` : 'Liberar Coffee'}
            </button>
          </div>
        `).join('') || '<p class="soft">Nenhum inscrito encontrado.</p>'}
      </div>
    `;
  } else if (state.orgSub === 'pesq') {
    const qs = Array.isArray(state.pesqDraft) ? state.pesqDraft : [];
    const resp = Array.isArray(state.pesqRespostas) ? state.pesqRespostas : [];
    const countMap = (fn) => {
      const m = {};
      resp.forEach((r) => { const k = fn(r) || 'Prefiro não informar'; m[k] = (m[k] || 0) + 1; });
      return Object.entries(m).sort((a, b) => b[1] - a[1]);
    };
    const renderBars = (entries) => {
      if (!entries.length) return '<p class="soft">Sem dados ainda.</p>';
      const total = Math.max(1, resp.length);
      return `<div class="pesq-bars">${entries.map(([lbl, n]) => {
        const pct = Math.round((n / total) * 100);
        return `<div class="pesq-bar-row"><span>${escapeHtml(lbl)}</span><div class="pesq-bar-track"><i style="width:${pct}%"></i></div><b>${n} (${pct}%)</b></div>`;
      }).join('')}</div>`;
    };
    const genBars = renderBars(countMap((r) => r.genero));
    const ageBars = renderBars(countMap((r) => r.faixaEtaria));

    corpo = `
      <div class="card sub on">
        <div class="row-h wrap">
          <div>
            <h3>Pesquisa do evento</h3>
            <p class="soft">Até <b>30 perguntas</b> por evento. ${ev.exigirPesquisaCoffee ? 'Ativa como trava obrigatória do Coffee Break.' : 'Ative em Configurações caso queira exigir antes do Coffee Break.'}</p>
          </div>
          <div class="acts">
            <div class="seg">
              <button type="button" class="${state.pesqMode === 'editor' ? 'on' : ''}" data-a="pesq-mode" data-m="editor">Perguntas (${qs.length}/30)</button>
              <button type="button" class="${state.pesqMode === 'res' ? 'on' : ''}" data-a="pesq-mode" data-m="res">Respostas (${resp.length})</button>
            </div>
            <button type="button" class="btn btn-g" data-a="pesq-csv">${ic('dl')}Exportar CSV</button>
          </div>
        </div>

        ${state.pesqMode === 'editor' ? `
          <div class="pesq-editor">
            <label class="cfg-tg" style="margin-bottom:14px">
              <div class="grow">
                <b>Pesquisa anônima</b>
                <p class="soft">Separa as respostas da identificação (nome/e-mail) — o sistema continua sabendo quem respondeu só para liberar o Coffee Break.</p>
              </div>
              <span class="tg"><input id="pesq-anonima" type="checkbox" ${state.pesqAnonimaDraft ? 'checked' : ''}><i></i></span>
            </label>
            <div class="pesq-q-list" id="pesq-q-list">
              ${qs.map((q, idx) => `
                <div class="pesq-q-card" data-qi="${idx}">
                  <div class="pesq-q-head">
                    <b>Pergunta ${idx + 1}</b>
                    <button type="button" class="btn btn-d btn-sm" data-a="pesq-del-q" data-i="${idx}">${ic('trash')}Remover</button>
                  </div>
                  <div class="form">
                    <label class="f full">Enunciado<input class="inp pesq-q-titulo" data-i="${idx}" maxlength="220" value="${escapeHtml(q.titulo || '')}" placeholder="Ex.: Como você avalia o evento?"></label>
                    <label class="f">Tipo de resposta
                      <select class="inp pesq-q-tipo" data-i="${idx}">
                        <option value="nota" ${q.tipo === 'nota' ? 'selected' : ''}>Nota (1 a 5 estrelas)</option>
                        <option value="unica" ${q.tipo === 'unica' ? 'selected' : ''}>Escolha única</option>
                        <option value="multipla" ${q.tipo === 'multipla' ? 'selected' : ''}>Múltipla escolha</option>
                        <option value="texto" ${q.tipo === 'texto' ? 'selected' : ''}>Texto curto (até 400 car.)</option>
                      </select>
                    </label>
                    <label class="cfg-tg" style="padding:10px 12px">
                      <div class="grow"><b>Obrigatória</b></div>
                      <span class="tg"><input class="pesq-q-obrig" data-i="${idx}" type="checkbox" ${q.obrigatoria ? 'checked' : ''}><i></i></span>
                    </label>
                    ${(q.tipo === 'unica' || q.tipo === 'multipla') ? `
                      <label class="f full">Opções (uma por linha, até 12)
                        <textarea class="inp pesq-q-opcoes" data-i="${idx}" rows="3" placeholder="Ótimo&#10;Bom&#10;Regular">${escapeHtml((q.opcoes || []).join('\n'))}</textarea>
                      </label>
                    ` : ''}
                  </div>
                </div>
              `).join('') || '<p class="soft" style="padding:14px 0">Nenhuma pergunta adicionada ainda. Clique em <b>Adicionar pergunta</b> abaixo.</p>'}
            </div>
            <div class="acts wrap" style="margin-top:16px">
              <button type="button" class="btn btn-g" data-a="pesq-add-q" ${qs.length >= 30 ? 'disabled' : ''}>${ic('plus')}Adicionar pergunta</button>
              <button type="button" class="btn btn-p" data-a="pesq-save">Salvar pesquisa</button>
            </div>
          </div>
        ` : `
          <div class="pesq-results">
            <div class="pesq-demo-grid">
              <div class="pesq-res-card">
                <h4>Público por gênero</h4>
                ${genBars}
              </div>
              <div class="pesq-res-card">
                <h4>Público por faixa etária</h4>
                ${ageBars}
              </div>
            </div>
            ${qs.map((q, idx) => {
              const vals = resp.map((r) => r.respostas?.[q.id]).filter((v) => v !== undefined && v !== null && v !== '');
              if (q.tipo === 'nota') {
                const nums = vals.map(Number).filter((n) => n >= 1 && n <= 5);
                const avg = nums.length ? (nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(1) : '—';
                return `<div class="pesq-res-card"><h4>${idx + 1}. ${escapeHtml(q.titulo)}</h4><p class="pesq-avg">Média: <b>${avg}</b> / 5 <small class="soft">(${nums.length} resposta(s))</small></p></div>`;
              }
              if (q.tipo === 'unica' || q.tipo === 'multipla') {
                const m = {};
                vals.forEach((v) => {
                  const arr = Array.isArray(v) ? v : [v];
                  arr.forEach((x) => { const k = String(x || ''); if (k) m[k] = (m[k] || 0) + 1; });
                });
                const entries = Object.entries(m).sort((a, b) => b[1] - a[1]);
                return `<div class="pesq-res-card"><h4>${idx + 1}. ${escapeHtml(q.titulo)}</h4>${renderBars(entries)}</div>`;
              }
              return `<div class="pesq-res-card"><h4>${idx + 1}. ${escapeHtml(q.titulo)}</h4><div class="pesq-text-list">${vals.slice(0, 12).map((t) => `<p>"${escapeHtml(String(t))}"</p>`).join('') || '<p class="soft">Sem respostas abertas ainda.</p>'}</div></div>`;
            }).join('') || '<p class="soft">Configure as perguntas primeiro para ver o resumo.</p>'}
          </div>
        `}
      </div>
    `;
  } else if (state.orgSub === 'equ') {
    const cntPapel = (k) => ins.filter((p) => (p.papelCertificado || 'participante') === k).length;
    const membros = ins.filter((p) => (p.papelCertificado || 'participante') !== 'participante' || ev.equipe?.[p.uid || p.id] === true);
    const buscaEq = state.equipeBusca.trim().toLowerCase();
    const filtradosEq = membros.filter((p) => !buscaEq || `${p.nome || ''} ${p.email || ''} ${p.documento || ''}`.toLowerCase().includes(buscaEq));
    const podeGerirEquipe = ehDonoOuAdmin(ev);
    corpo = `
      <div class="card sub on">
        <div class="kpi-row">
          <div class="kpi"><b>${cntPapel('organizacao')}</b><small>Organização</small></div>
          <div class="kpi"><b>${cntPapel('palestrante')}</b><small>Palestrantes</small></div>
          <div class="kpi"><b>${cntPapel('monitor')}</b><small>Monitores</small></div>
          <div class="kpi"><b>${cntPapel('participante')}</b><small>Participantes</small></div>
        </div>
        <div class="note">
          Ative <b>Permitir gerenciar</b> para que alguém da equipe veja a aba <b>Organização</b> deste evento (ajudando na portaria, Coffee Break e sorteio sem precisar da conta da dona).
        </div>
        <input id="equipe-busca" class="inp" style="margin-bottom:10px" placeholder="Buscar membro da equipe…" value="${escapeHtml(state.equipeBusca)}">
        ${filtradosEq.map((p) => {
          const uid = p.uid || p.id;
          const temAcesso = ev.equipe?.[uid] === true;
          const isWalkin = String(uid).startsWith('walkin_');
          return `
            <div class="li">
              <div class="grow">
                <b>${escapeHtml(p.nome)}</b> ${temAcesso ? '<span class="badge b-teal">Gerencia</span>' : ''}
                <p class="soft">${escapeHtml(p.email || p.documento || '')} · ${p.presente ? 'Presente' : 'Aguardando entrada'}</p>
              </div>
              <div class="acts">
                <select class="inp inp-sm sel-papel-cert" data-uid="${escapeHtml(uid)}">
                  ${Object.entries(PAPEIS_CERT).map(([k, v]) => `<option value="${k}" ${(p.papelCertificado || 'participante') === k ? 'selected' : ''}>${v.label}</option>`).join('')}
                </select>
                ${podeGerirEquipe && !isWalkin ? `
                  <label class="tg" style="margin:0"><input type="checkbox" class="tog-equipe-acesso" data-uid="${escapeHtml(uid)}" ${temAcesso ? 'checked' : ''}><i></i>Permitir gerenciar</label>
                ` : ''}
              </div>
            </div>
          `;
        }).join('') || '<p class="soft" style="padding:14px 0">Nenhum monitor, palestrante ou organizador marcado ainda. Defina as funções em <b>Inscritos &amp; Portaria</b>.</p>'}
      </div>
    `;
  } else if (state.orgSub === 'sor') {
    const prox = getProximoPremioSorteio(ev);
    const hist = Array.isArray(ev.sorteios) ? ev.sorteios.slice().reverse() : [];
    const jaSorteados = new Set((ev.sorteios || []).map((s) => s.vencedorUid));
    const elegiveis = ins.filter((p) => {
      if (state.sorteioApenasPresentes && !p.presente) return false;
      if (state.sorteioSemRepetir && jaSorteados.has(p.uid || p.id)) return false;
      return true;
    }).length;
    const ult = state.sorteioUltimoVencedor && state.sorteioUltimoVencedor.eventoId === ev.id ? state.sorteioUltimoVencedor : null;
    const stageClass = state.sorteioRodando ? 'is-rolling' : ult ? 'is-win' : '';
    const prizeEyebrow = prox.manual
      ? 'PRÊMIO EM DISPUTA'
      : prox.concluido
      ? 'TODOS OS PRÊMIOS DA LISTA FORAM SORTEADOS'
      : prox.total > 0
      ? `PRÊMIO ${prox.index} DE ${prox.total}`
      : 'SORTEIO LIVRE';
    const prizeTitle = ult
      ? (ult.premio ? `Prêmio entregue: ${ult.premio}` : 'Vencedor confirmado')
      : prox.concluido
      ? 'Ciclo concluído'
      : (prox.nome || 'Participação geral');
    const btnLabel = state.sorteioRodando
      ? 'Sorteando…'
      : ult && !prox.concluido
      ? 'Sortear próximo prêmio'
      : prox.concluido
      ? 'Sortear extra'
      : 'Iniciar sorteio';

    corpo = `
      <div class="sub on">
        <div class="live-stage ${stageClass}" id="live-stage">
          <div class="live-aura" aria-hidden="true"></div>
          <div class="live-aura a2" aria-hidden="true"></div>
          <button class="stage-gear" type="button" data-a="open-sorteio-cfg" title="Configurações do sorteio" aria-label="Configurações do sorteio">${ic('gear')}</button>

          <div class="live-eyebrow">
            <span class="live-dot" aria-hidden="true"></span>
            <span>SORTEIO AO VIVO · ${elegiveis} ${elegiveis === 1 ? 'ELEGÍVEL' : 'ELEGÍVEIS'}</span>
          </div>

          <div class="live-prize">
            <small id="live-prize-eyebrow">${escapeHtml(prizeEyebrow)}</small>
            <div class="live-prize-name" id="live-prize-name">${escapeHtml(prizeTitle)}</div>
          </div>

          <div class="live-reel-wrap">
            <div class="live-reel ${ult ? 'win' : ''}" id="stage">${ult ? escapeHtml(ult.nome) : 'Aguardando revelação'}</div>
            <div class="live-sub" id="live-sub">${ult ? 'Parabéns! Resultado registrado com hash SHA-256.' : prox.concluido ? 'Adicione novos prêmios na engrenagem ou realize um sorteio extra.' : 'Pressione o botão abaixo para iniciar o suspense.'}</div>
          </div>

          <div class="live-actions">
            <button class="btn live-btn" id="btn-draw" type="button" data-a="draw" ${state.sorteioRodando ? 'disabled' : ''}>
              ${ic('dice')}<span>${escapeHtml(btnLabel)}</span>
            </button>
            ${ult && !prox.concluido && prox.nome ? `<span class="live-next-hint">A seguir: ${escapeHtml(prox.nome)}</span>` : ''}
          </div>
        </div>

        <div class="live-hist-wrap">
          <div class="row-h" style="margin:24px 0 12px">
            <h3 class="h3" style="margin:0">${ic('award')}Histórico de sorteados (${hist.length})</h3>
          </div>
          <div class="live-hist">
            ${hist.map((s, i) => `
              <div class="live-winner">
                <span class="live-rank">${String(hist.length - i).padStart(2, '0')}</span>
                <div class="grow">
                  <b>${escapeHtml(s.vencedorNome || '')}</b>
                  ${s.premio ? `<p class="soft">${escapeHtml(s.premio)}</p>` : '<p class="soft">Sorteio geral</p>'}
                </div>
                <small class="soft">${s.ts ? escapeHtml(formatarHoraCurta(s.ts)) : ''}</small>
              </div>
            `).join('') || '<div class="card"><p class="soft">Nenhum sorteio realizado ainda.</p></div>'}
          </div>
        </div>
      </div>
    `;
  } else if (state.orgSub === 'cer') {
    const tipo = ev.tiposCertificado?.[state.certPapel] || { horas: PAPEIS_CERT[state.certPapel].horas, texto: TEXTO_CERT_PADRAO };
    const texto = tipo.texto || TEXTO_CERT_PADRAO;
    const previa = preencherTextoCertificado(texto, {
      nome: 'Maria Silva', documento: '12345678900', evento: ev.titulo, horas: tipo.horas,
      data: formatarDataExtenso(ev.dataInicio), local: ev.local || 'UFMA — São Luís, MA',
      funcao: PAPEIS_CERT[state.certPapel].label, atividade: 'Palestra Principal'
    });
    const faltando = ['nome', 'documento'].filter((p) => !texto.includes(`{${p}}`));
    const presentesQtd = ins.filter((p) => p.presente).length;

    corpo = `
      <div class="cer-grid sub on">
        <div class="cer-editor">
          <div class="card">
            <div class="cfg-sec-head">
              <h3>1. Modelo por função</h3>
              <p class="soft">Personalize o texto e a carga horária para cada papel do evento.</p>
            </div>
            <div class="form">
              <label class="f">Função do certificado
                <select class="inp" id="cert-papel">
                  ${Object.entries(PAPEIS_CERT).map(([k, v]) => {
                    const qtd = ins.filter((p) => (p.papelCertificado || 'participante') === k).length;
                    return `<option value="${k}" ${k === state.certPapel ? 'selected' : ''}>${v.label} (${qtd})</option>`;
                  }).join('')}
                </select>
              </label>
              <label class="f">Carga horária (h)
                <input class="inp" id="cert-horas" type="number" min="1" value="${Number(tipo.horas) || 4}">
              </label>
            </div>
            <label class="lbl">Texto do certificado</label>
            <textarea class="inp" id="cert-texto" rows="4" maxlength="450">${escapeHtml(texto)}</textarea>
            <small class="soft" id="cert-cnt">${texto.length} / 450 caracteres</small>
            <div class="phs">
              ${PLACEHOLDERS_CERT.map((p) => `<button type="button" data-a="ph" data-p="${p}">{${p}}</button>`).join('')}
            </div>
            <div id="cert-warn">${faltando.map((p) => `<span class="chip c-warn">Falta {${p}}</span>`).join(' ')}</div>
          </div>

          <div class="card">
            <div class="cfg-sec-head">
              <h3>2. Logos e assinatura</h3>
              <p class="soft">As áreas tracejadas na prévia ao lado mostram exatamente onde cada imagem entra.</p>
            </div>
            <div class="form">
              <label class="drop-slot">
                <div class="prev ${ev.logoEsqUrl ? 'on' : ''}" id="cert-logoe-thumb" style="${ev.logoEsqUrl ? `background-image:url('${escapeHtml(ev.logoEsqUrl)}')` : ''}"></div>
                <span class="drop-slot-txt"><b>Logo esquerda</b><small>Ex.: UFMA · 400×200 · máx. 1 MB</small></span>
                <input id="cert-logoe-file" class="img-check" data-target="cert-logoe-info" data-thumb="cert-logoe-thumb" data-maxmb="1" type="file" accept="image/png,image/jpeg,image/webp">
                <span id="cert-logoe-info" class="upload-info"></span>
              </label>
              <label class="drop-slot">
                <div class="prev ${ev.logoDirUrl ? 'on' : ''}" id="cert-logod-thumb" style="${ev.logoDirUrl ? `background-image:url('${escapeHtml(ev.logoDirUrl)}')` : ''}"></div>
                <span class="drop-slot-txt"><b>Logo direita</b><small>Ex.: Evento/HOLOC · 400×200 · máx. 1 MB</small></span>
                <input id="cert-logod-file" class="img-check" data-target="cert-logod-info" data-thumb="cert-logod-thumb" data-maxmb="1" type="file" accept="image/png,image/jpeg,image/webp">
                <span id="cert-logod-info" class="upload-info"></span>
              </label>
            </div>
            <label class="drop-slot" style="margin-top:12px">
              <div class="prev ${ev.assinaturaUrl ? 'on' : ''}" id="cert-sig-thumb" style="${ev.assinaturaUrl ? `background-image:url('${escapeHtml(ev.assinaturaUrl)}')` : ''}"></div>
              <span class="drop-slot-txt"><b>Assinatura PNG transparente</b><small>Recomendado: 600 × 200 px · máx. 1 MB</small></span>
              <input id="cert-sig-file" class="img-check" data-target="cert-sig-info" data-thumb="cert-sig-thumb" data-maxmb="1" type="file" accept="image/png">
              <span id="cert-sig-info" class="upload-info"></span>
            </label>
          </div>

          <div class="card">
            <div class="cfg-sec-head">
              <h3>3. Signatário e emissão</h3>
              <p class="soft">${presentesQtd} presente(s) elegíveis para receber o certificado neste evento.</p>
            </div>
            <div class="form">
              <label class="f">Nome de quem assina<input class="inp" id="cert-sig-nome" value="${escapeHtml(ev.signatarioNome || '')}"></label>
              <label class="f">Cargo<input class="inp" id="cert-sig-cargo" value="${escapeHtml(ev.signatarioCargo || '')}"></label>
            </div>
            <div class="acts" style="margin-top:14px">
              <button class="btn btn-g" type="button" data-a="save-cert">Salvar modelo</button>
              <button class="btn btn-g" type="button" data-a="test-pdf">${ic('dl')}PDF de Teste</button>
              <button class="btn btn-ok" type="button" data-a="emit-certs">${ic('award')}Liberar Certificados</button>
            </div>
          </div>
        </div>

        <div class="card cer-preview-sticky">
          <div class="row-h" style="margin-bottom:12px">
            <h3 class="h3" style="margin:0">${ic('award')}Prévia A4 paisagem</h3>
            <span class="soft" style="font-size:.76rem">Guias não saem no PDF</span>
          </div>
          <div class="a4">
            <div class="a4-logos">
              ${ev.logoEsqUrl
                ? `<div class="a4-logo-box"><img src="${escapeHtml(ev.logoEsqUrl)}" alt="Logo esquerda"></div>`
                : `<div class="a4-slot"><span>Logo esquerda<small>opcional</small></span></div>`}
              ${ev.logoDirUrl
                ? `<div class="a4-logo-box"><img src="${escapeHtml(ev.logoDirUrl)}" alt="Logo direita"></div>`
                : `<div class="a4-slot"><span>Logo direita<small>opcional</small></span></div>`}
            </div>
            <b>CERTIFICADO</b>
            <div class="a4-body" id="cert-prev">${escapeHtml(previa)}</div>
            <div class="a4-sig-wrap">
              ${ev.assinaturaUrl
                ? `<img class="a4-sig-img" src="${escapeHtml(ev.assinaturaUrl)}" alt="Assinatura">`
                : `<div class="a4-slot a4-slot-sig"><span>Assinatura PNG (opcional)</span></div>`}
              <div class="a4-sig">${escapeHtml(ev.signatarioNome || 'Coordenação HOLOC')}<small>${escapeHtml(ev.signatarioCargo || 'HOLOC / UFMA')}</small></div>
            </div>
            <div class="seal">${ic('award')}</div>
          </div>
        </div>
      </div>
    `;
  } else {
    corpo = `
      <div class="grid3 sub on">
        <button class="card exp" type="button" data-a="exp-csv">${ic('dl', 'ic xl')}<b>CSV</b><span class="soft">Planilha de inscritos e presença</span></button>
        <button class="card exp" type="button" data-a="exp-json">${ic('dl', 'ic xl')}<b>JSON</b><span class="soft">Backup completo do evento</span></button>
        <button class="card exp" type="button" data-a="exp-pdf">${ic('dl', 'ic xl')}<b>PDF / A4</b><span class="soft">Lista de presença para assinatura</span></button>
      </div>
    `;
  }

  return `
    ${avisoPend}
    <div class="row-h">
      <select id="evsel" class="inp" aria-label="Selecionar evento">
        ${ger.map((x) => `<option value="${escapeHtml(x.id)}" ${x.id === ev.id ? 'selected' : ''}>${escapeHtml(x.titulo)}</option>`).join('')}
      </select>
    </div>
    <div class="subtabs">
      ${subBtn('cfg', 'Configurações')}
      ${subBtn('por', 'Inscritos & Portaria')}
      ${ev.isPago ? subBtn('pag', 'Pagamentos') : ''}
      ${ev.temCoffeeBreak ? subBtn('cof', 'Coffee Break') : ''}
      ${subBtn('pesq', 'Pesquisa')}
      ${subBtn('equ', 'Equipe')}
      ${subBtn('sor', 'Sorteio')}
      ${subBtn('cer', 'Certificados')}
      ${subBtn('exp', 'Exportar')}
    </div>
    ${corpo}
  `;
}

function vAdmin() {
  if (state.papel !== 'super_admin') {
    return '<div class="empty"><p>Acesso restrito ao time HOLOC (super_admin).</p></div>';
  }
  const m = contarEventosDoMes();
  const pend = eventosPendentes();
  const publicadosQtd = state.eventos.filter((e) => !e.arquivado && e.status === 'publicado').length;
  const arquivadosQtd = state.eventos.filter((e) => Boolean(e.arquivado)).length;
  const totalInsGeral = state.eventos.reduce((acc, e) => acc + (Number(e.totalInscritos) || 0), 0);
  const pctSaude = Math.min(100, m * 2);
  const corSaude = m > 50 ? 'linear-gradient(90deg,#f59e0b,#ef4444)' : m > 39 ? 'linear-gradient(90deg,#14b8a6,#f59e0b)' : 'linear-gradient(90deg,#14b8a6,#10b981)';

  const hoje = new Date();
  const proxReset = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1);
  const diasReset = Math.max(1, Math.ceil((proxReset.getTime() - new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime()) / 86400000));
  const dataResetFmt = proxReset.toLocaleDateString('pt-BR');

  const termo = state.adminBusca.trim().toLowerCase();
  const filtrados = state.eventos.filter((ev) => {
    const ownerOk = state.adminOwnerFilter === 'todos' || ev.ownerUid === state.adminOwnerFilter;
    const stOk = state.adminStatusFilter === 'todos' || (state.adminStatusFilter === 'arquivado' ? Boolean(ev.arquivado) : (!ev.arquivado && ev.status === state.adminStatusFilter));
    const txtOk = !termo || `${ev.titulo || ''} ${ev.ownerEmail || ''}`.toLowerCase().includes(termo);
    return ownerOk && stOk && txtOk;
  });

  if (state.adminSort === 'inscritos') {
    filtrados.sort((a, b) => (Number(b.totalInscritos) || 0) - (Number(a.totalInscritos) || 0));
  } else if (state.adminSort === 'data') {
    filtrados.sort((a, b) => String(a.dataInicio || '9999').localeCompare(String(b.dataInicio || '9999')));
  } else {
    filtrados.sort((a, b) => String(b.criadoEm || '').localeCompare(String(a.criadoEm || '')));
  }

  const visEv = filtrados.slice(0, state.adminEvLimit);
  const visUsers = state.usuariosAdmin.slice(0, state.adminUserLimit);

  return `
    <div class="card adm-meter">
      <div class="row-h wrap">
        <div>
          <h3 style="margin:0">Medidor mensal de saúde</h3>
          <p class="soft" style="margin:4px 0 0">${m > 50 ? 'Acima de 50/mês — acompanhe o consumo gratuito.' : 'Saudável dentro da cota gratuita (recomendado até 50/mês).'}</p>
        </div>
        <div class="adm-meter-r">
          <b>${m} / 50 eventos neste mês</b>
          <span class="chip b-info">Reseta em ${escapeHtml(dataResetFmt)} · ${diasReset === 1 ? 'falta 1 dia' : `faltam ${diasReset} dias`}</span>
        </div>
      </div>
      <div class="bar big" style="margin-top:14px"><i style="--w:${pctSaude}%;background:${corSaude}"></i></div>
      <div class="kpis adm-kpis">
        <div class="kpi"><b>${publicadosQtd}</b><span>Publicados</span></div>
        <div class="kpi"><b>${pend.length}</b><span>Pendentes</span></div>
        <div class="kpi"><b>${arquivadosQtd}</b><span>Arquivados</span></div>
        <div class="kpi"><b>${totalInsGeral}</b><span>Inscritos no total</span></div>
      </div>
    </div>

    <h3 class="h3">${ic('check')}Fila de aprovação ${pend.length ? `<span class="chip c-warn">${pend.length}</span>` : ''}</h3>
    <div class="card">
      ${pend.map((ev) => `
        <div class="li">
          <div class="grow"><b>${escapeHtml(ev.titulo)}</b><p class="soft">${escapeHtml(ev.ownerEmail || '')}</p></div>
          <div class="acts">
            <button class="btn btn-g" type="button" data-a="open" data-id="${escapeHtml(ev.id)}">Prévia</button>
            <button class="btn btn-ok" type="button" data-a="approve" data-id="${escapeHtml(ev.id)}">Aprovar</button>
            <input class="inp inp-sm" placeholder="Motivo do ajuste" style="width:160px" id="mt-${escapeHtml(ev.id)}">
            <button class="btn btn-w" type="button" data-a="adjust" data-id="${escapeHtml(ev.id)}">Pedir ajuste</button>
          </div>
        </div>
      `).join('') || '<p class="soft">Nenhum evento pendente de aprovação.</p>'}
    </div>

    <h3 class="h3" id="admin-eventos-panel">${ic('cal')}Todos os eventos (${filtrados.length})</h3>
    <div class="card">
      <div class="filt adm-filt">
        <input id="admin-busca" class="inp" placeholder="Buscar por título ou e-mail…" value="${escapeHtml(state.adminBusca)}">
        <select id="admin-owner-filter" class="inp">
          <option value="todos">Todas as contas</option>
          ${[...new Map(state.eventos.filter((e) => e.ownerUid).map((e) => [e.ownerUid, e.ownerEmail || e.ownerUid])).entries()]
            .map(([uid, email]) => `<option value="${escapeHtml(uid)}" ${state.adminOwnerFilter === uid ? 'selected' : ''}>${escapeHtml(email)}</option>`).join('')}
        </select>
        <select id="admin-status-filter" class="inp">
          <option value="todos" ${state.adminStatusFilter === 'todos' ? 'selected' : ''}>Todos os status</option>
          <option value="publicado" ${state.adminStatusFilter === 'publicado' ? 'selected' : ''}>Publicados</option>
          <option value="pendente_aprovacao" ${state.adminStatusFilter === 'pendente_aprovacao' ? 'selected' : ''}>Pendentes</option>
          <option value="arquivado" ${state.adminStatusFilter === 'arquivado' ? 'selected' : ''}>Arquivados</option>
        </select>
        <select id="admin-sort" class="inp">
          <option value="recentes" ${state.adminSort === 'recentes' ? 'selected' : ''}>Mais recentes</option>
          <option value="data" ${state.adminSort === 'data' ? 'selected' : ''}>Próxima data</option>
          <option value="inscritos" ${state.adminSort === 'inscritos' ? 'selected' : ''}>Mais inscritos</option>
        </select>
      </div>
      <div class="adm-table">
        <div class="adm-tr adm-th">
          <span>Evento / Criadora</span>
          <span>Data</span>
          <span>Inscritos</span>
          <span>Status</span>
          <span style="text-align:right">Ações</span>
        </div>
        ${visEv.map((ev) => {
          const stLbl = ev.arquivado ? 'Arquivado' : ev.status === 'pendente_aprovacao' ? 'Pendente' : ev.status === 'ajustes_solicitados' ? 'Ajuste' : 'Publicado';
          const stCls = ev.arquivado ? '' : ev.status === 'publicado' ? 'c-ok' : ev.status === 'pendente_aprovacao' ? 'c-warn' : 'c-bad';
          return `
            <div class="adm-tr">
              <div class="adm-td-main">
                <b>${escapeHtml(ev.titulo)}</b>
                <small class="soft">${escapeHtml(ev.ownerEmail || 'sem conta')}</small>
              </div>
              <span class="adm-td soft">${escapeHtml(ev.dataInicio ? formatarDataEventoCurta(ev.dataInicio) : '—')}</span>
              <span class="adm-td"><b>${Number(ev.totalInscritos) || 0}</b>${ev.vagasMaximas > 0 ? `<small class="soft">/${ev.vagasMaximas}</small>` : ''}</span>
              <span class="adm-td"><span class="chip ${stCls}">${stLbl}</span></span>
              <div class="adm-td acts">
                <button class="btn btn-g btn-sm" type="button" data-a="toggle-dest" data-id="${escapeHtml(ev.id)}">${ev.destaque ? 'Em destaque' : 'Destacar'}</button>
                <button class="btn btn-w btn-sm" type="button" data-a="toggle-arch" data-id="${escapeHtml(ev.id)}">${ic('box')}${ev.arquivado ? 'Reativar' : 'Arquivar'}</button>
                <button class="btn btn-d btn-sm" type="button" data-a="del-ev" data-id="${escapeHtml(ev.id)}">${ic('trash')}Excluir</button>
              </div>
            </div>
          `;
        }).join('') || '<p class="soft" style="padding:14px 0">Nenhum evento encontrado para este filtro.</p>'}
      </div>
      ${filtrados.length > visEv.length ? `
        <div class="adm-more">
          <span class="soft">Mostrando ${visEv.length} de ${filtrados.length}</span>
          <button class="btn btn-g" type="button" data-a="admin-more-ev">Mostrar mais</button>
        </div>
      ` : ''}
    </div>

    <h3 class="h3">${ic('users')}Usuários e Papéis (${state.usuariosAdmin.length})</h3>
    <div class="card">
      ${visUsers.map((u) => {
        const qtdCriados = state.eventos.filter((e) => e.ownerUid === u.uid).length;
        return `
          <div class="li">
            <div class="grow">
              <b>${escapeHtml(u.nome)}</b>
              <p class="soft">${escapeHtml(u.email)} · ${qtdCriados} evento(s) criado(s)</p>
            </div>
            <div class="acts">
              ${qtdCriados > 0 ? `<button class="btn btn-g btn-sm" type="button" data-a="filter-owner" data-uid="${escapeHtml(u.uid)}">Ver eventos</button>` : ''}
              <select class="inp inp-sm sel-user-role" data-uid="${escapeHtml(u.uid)}">
                ${['participante', 'organizer', 'super_admin'].map((r) => `<option value="${r}" ${u.papel === r ? 'selected' : ''}>${r}</option>`).join('')}
              </select>
            </div>
          </div>
        `;
      }).join('') || '<p class="soft">Nenhum usuário listado.</p>'}
      ${state.usuariosAdmin.length > visUsers.length ? `
        <div class="adm-more">
          <span class="soft">Mostrando ${visUsers.length} de ${state.usuariosAdmin.length}</span>
          <button class="btn btn-g" type="button" data-a="admin-more-users">Mostrar mais</button>
        </div>
      ` : ''}
    </div>
  `;
}

function pintarQrCodes() {
  document.querySelectorAll('[data-qr]').forEach((box) => {
    const code = (box.dataset.qr || '').trim();
    if (!code || box.dataset.rendered === '1') return;
    box.dataset.rendered = '1';
    box.innerHTML = '';
    try {
      if (typeof window.QRCode === 'function') {
        const qSz = box.closest('.qr-big-box') ? 210 : 140;
        new window.QRCode(box, { text: code, width: qSz, height: qSz, colorDark: '#0f172a', colorLight: '#ffffff', correctLevel: window.QRCode.CorrectLevel?.M ?? 0 });
        return;
      }
      if (window.QRCode?.toCanvas) {
        const canvas = document.createElement('canvas');
        window.QRCode.toCanvas(canvas, code, { width: 140, margin: 1 }, (err) => {
          if (!err) box.appendChild(canvas);
        });
        return;
      }
    } catch {}
    // Fallback garantido caso o CDN esteja bloqueado/lento
    const img = document.createElement('img');
    img.alt = `QR Code ${code}`;
    img.width = 140;
    img.height = 140;
    img.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&margin=4&data=${encodeURIComponent(code)}`;
    box.appendChild(img);
  });
}

function renderViewOnly() {
  const html = { eventos: vEventos, perfil: vPerfil, org: vOrg, admin: vAdmin }[state.tab]();
  $('#view').innerHTML = `<section class="view on">${html}</section>`;
}

function render() {
  const pendCount = eventosPendentes().length;
  const temMeusEventos = Boolean(state.user && (state.papel === 'super_admin' || eventosGerenciaveis().length > 0 || state.eventos.some((e) => e.ownerUid === state.user.uid)));

  const tabs = [['eventos', 'Eventos']];
  if (state.user) tabs.push(['perfil', 'Meus ingressos']);
  if (state.user && state.papel === 'super_admin') tabs.push(['admin', 'Gerenciamento']);

  const tabValida = tabs.some(([k]) => k === state.tab) || (state.tab === 'org' && temMeusEventos);
  if (!tabValida) state.tab = 'eventos';

  $('#tabs').innerHTML =
    tabs.map(([k, lbl]) => `<button type="button" class="${k === state.tab ? 'on' : ''}" data-a="tab" data-t="${k}">${lbl}${k === 'admin' && pendCount ? ` <span class="chip c-warn">${pendCount}</span>` : ''}</button>`).join('') +
    '<i class="ind"></i>';

  const active = $('#tabs .on');
  const ind = $('#tabs .ind');
  if (active && ind) {
    ind.style.width = `${active.offsetWidth}px`;
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }

  document.querySelectorAll('.bnav button[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === state.tab));

  if (!state.user) {
    $('#auth').innerHTML = '<button class="btn btn-g" type="button" data-a="login">Entrar com Google</button>';
  } else {
    const u = state.perfil || {};
    const nome = u.nome || state.user.displayName || 'Participante';
    const email = state.user.email || '';
    const foto = state.user.photoURL
      ? `<img src="${escapeHtml(state.user.photoURL)}" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%">`
      : escapeHtml(nome[0].toUpperCase());
    $('#auth').innerHTML = `
      <div class="user-dd">
        <button class="avatar" type="button" data-a="toggle-user-menu" aria-expanded="${state.userMenuOpen ? 'true' : 'false'}" aria-label="Menu de ${escapeHtml(nome)}">${foto}</button>
        ${state.userMenuOpen ? `
          <div class="user-menu" role="menu">
            <div class="user-menu-head">
              <div class="avatar sm">${foto}</div>
              <div class="grow" style="min-width:0">
                <b>${escapeHtml(nome)}</b>
                <small class="soft">${escapeHtml(email)}</small>
              </div>
            </div>
            <div class="user-menu-list">
              <button type="button" data-a="edit-perfil">${ic('user')}<span>Minha conta</span></button>
              <button type="button" data-a="tab" data-t="perfil">${ic('ticket')}<span>Meus ingressos</span></button>
              ${temMeusEventos ? `<button type="button" data-a="tab" data-t="org">${ic('cal')}<span>Meus eventos</span></button>` : ''}
            </div>
            <div class="user-menu-foot">
              <button type="button" class="is-danger" data-a="logout">${ic('x')}<span>Sair</span></button>
            </div>
          </div>
        ` : ''}
      </div>
    `;
  }

  $('#fcats').innerHTML = CATEGORIAS.slice(1)
    .map((c) => `<a href="#" data-a="ftr-cat" data-c="${escapeHtml(c)}">${escapeHtml(c)}</a>`)
    .join('');
  $('#app-version').textContent = APP_VERSION;
  renderViewOnly();
}

/* --------------------------------------------------------------------------
   Modais
   -------------------------------------------------------------------------- */
const closeBtnHtml = `<button type="button" class="x" data-a="close-btn" aria-label="Fechar">${ic('x')}</button>`;
const openModal = (html) => { $('#modal').innerHTML = html; $('#modal').classList.add('on'); };
const closeModal = () => { pararCountdown(); $('#modal').classList.remove('on'); };

function openEventoModal(id) {
  const ev = getEventoPorId(id);
  if (!ev) return;
  pararCountdown();

  const jaInscrito = state.meusInscritos.some((x) => x.evento.id === ev.id);
  const totalIns = Number(ev.totalInscritos) || 0;
  const maxVagas = Number(ev.vagasMaximas) || 0;
  const vagasRestantes = maxVagas > 0 ? Math.max(0, maxVagas - totalIns) : null;
  const esgotado = maxVagas > 0 && vagasRestantes <= 0;

  const alvoCountdown = ev.inscricoesEncerramEm || ev.dataInicio || '';
  const cntInit = formatarContagemRegressiva(alvoCountdown);
  const fechado = ev.inscricoesAbertas === false || cntInit.ended;
  const [bCls, bLbl] = renderBadgeStatus(ev);

  openModal(`
    <div class="sheet wide">
      ${closeBtnHtml}
      <div class="m-ban ${ev.bannerUrl ? 'has-img' : ''}" style="${bgStyle(ev)}">
        <span class="chip ${bCls}">${escapeHtml(bLbl)}</span>
        <h2>${escapeHtml(ev.titulo)}</h2>
      </div>
      <div class="m-body">
        <div class="m-desc">
          <h4>Sobre o evento</h4>
          <p>${escapeHtml(ev.descricao || 'Sem descrição adicional.')}</p>
          ${(() => {
            const embed = obterUrlEmbedMapa(ev);
            const linkExterno = ev.mapsUrl || (ev.local ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ev.local)}` : '');
            if (!embed && !linkExterno) return '';
            return `
              <div class="map-card">
                ${embed ? `<iframe src="${escapeHtml(embed)}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" title="Mapa do local"></iframe>` : ''}
                <div class="map-card-foot">
                  <span class="soft">${ic('pin')} ${escapeHtml(ev.local || 'Ver no mapa')}</span>
                  ${linkExterno ? `<a class="btn btn-g" href="${escapeHtml(linkExterno)}" target="_blank" rel="noopener noreferrer">${ic('map')}Abrir no Google Maps</a>` : ''}
                </div>
              </div>
            `;
          })()}
        </div>
        <aside class="m-side">
          <div class="meta col">
            <span>${ic('cal')}<b>${escapeHtml(formatarDataEventoCurta(ev.dataInicio))}</b></span>
            <span>${ic('pin')}${escapeHtml(ev.local || 'UFMA — São Luís, MA')}</span>
          </div>
          ${maxVagas > 0
            ? `<span class="chip ${esgotado ? 'c-bad' : vagasRestantes <= 5 ? 'c-warn' : 'c-ok'}">${esgotado ? 'Vagas esgotadas' : `${vagasRestantes} de ${maxVagas} vaga(s) restante(s)`}</span>`
            : `<span class="chip c-ok">Vagas ilimitadas${totalIns > 0 ? ` · ${totalIns} inscrito(s)` : ''}</span>`}
          ${alvoCountdown && cntInit.text ? `
            <div class="clock ${cntInit.ended ? 'end' : cntInit.urgent ? 'urgent' : ''}" id="ev-countdown">
              <small>${ev.inscricoesEncerramEm ? 'Inscrições encerram em' : 'Início em'}</small>
              <b id="ev-countdown-val">${escapeHtml(cntInit.text)}</b>
            </div>
          ` : ''}
          ${ev.isPago ? `<div class="note" style="margin:0"><b>Valor: ${escapeHtml(formatarValorBrl(ev.valorInscricao))}</b><br>Após se inscrever, acesse <b>Meu Perfil</b> para ver a chave Pix / link de pagamento.</div>` : ''}
          <button class="btn btn-p lg full" type="button" ${jaInscrito || fechado || esgotado ? 'disabled' : ''} data-a="inscrever" data-id="${escapeHtml(ev.id)}">
            ${jaInscrito ? 'Já inscrito' : esgotado ? 'Vagas esgotadas' : fechado ? 'Inscrições encerradas' : 'Inscrever-se'}
          </button>
        </aside>
      </div>
    </div>
  `);

  if (alvoCountdown && !cntInit.ended) {
    state.countdownTimer = setInterval(() => {
      const valEl = $('#ev-countdown-val');
      const boxEl = $('#ev-countdown');
      if (!valEl || !$('#modal').classList.contains('on')) return pararCountdown();
      const c = formatarContagemRegressiva(alvoCountdown);
      valEl.textContent = c.text;
      if (boxEl) {
        boxEl.classList.toggle('end', c.ended);
        boxEl.classList.toggle('urgent', c.urgent);
      }
      if (c.ended) pararCountdown();
    }, 1000);
  }
}

function openCriarEventoModal() {
  openModal(`
    <form id="form-criar-ev" class="sheet">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Criar evento</h2>
        <div class="form">
          <label class="f full">Título do evento<input class="inp" name="titulo" required placeholder="Ex.: Semana de Hospitalidade"></label>
          <label class="f">Categoria<select class="inp" name="categoria">${CATEGORIAS.slice(1, 6).map((c) => `<option>${c}</option>`).join('')}</select></label>
          <label class="f">Vagas máximas (0 = ilimitado)<input class="inp" name="vagasMaximas" type="number" min="0" value="0"></label>
          <label class="f">Data e hora do evento<input class="inp" name="dataInicio" type="datetime-local" required></label>
          <label class="f">Encerramento das inscrições (opcional)<input class="inp" name="inscricoesEncerramEm" type="datetime-local"></label>
          <label class="f full">Local<input class="inp" name="local" required placeholder="Ex.: Auditório Central · UFMA"></label>
          <label class="f full">Link do Google Maps (opcional)<input class="inp" name="mapsUrl" type="url" placeholder="https://maps.app.goo.gl/... ou google.com/maps/..."></label>
          <label class="f full">Descrição<textarea class="inp" name="descricao" rows="3" placeholder="Conte sobre o evento, programação e público-alvo"></textarea></label>
        </div>

        <label class="drop">
          <div class="prev" id="novo-banner-thumb"></div>
          ${ic('up', 'ic xl')}
          <span>Banner 16:9 (opcional — enviado ao Cloudinary)</span>
          <small>Recomendado: <b>1280 × 720 px</b> (16:9) · JPG, PNG ou WebP · Máx. <b>5 MB</b></small>
          <input id="novo-banner-file" class="img-check" data-target="novo-banner-info" data-thumb="novo-banner-thumb" data-maxmb="5" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
          <span id="novo-banner-info" class="upload-info"></span>
        </label>

        <div style="margin:12px 0">
          <label class="tg"><input name="temCoffeeBreak" type="checkbox"><i></i>Este evento terá Coffee Break</label>
          <label class="tg"><input name="isPago" id="novo-is-pago" type="checkbox"><i></i>Evento pago (Pix / link externo)</label>
        </div>

        <div id="novo-pago-fields" class="pago-fields" style="display:none">
          <div class="form">
            <label class="f">Valor da inscrição (R$)<input class="inp" name="valorInscricao" placeholder="Ex.: 20,00"></label>
            <label class="f">Chave Pix (opcional)<input class="inp" name="pixChave" placeholder="CPF, CNPJ, e-mail, celular ou aleatória"></label>
            <label class="f full">Link externo de pagamento (opcional)<input class="inp" name="pagamentoLink" type="url" placeholder="https://..."></label>
            <label class="f full">Instruções / prazo do comprovante (opcional)<textarea class="inp" name="pagamentoInstrucoes" rows="2" placeholder="Ex.: Envie o comprovante no WhatsApp (98) 9xxxx-xxxx até 24h antes."></textarea></label>
          </div>
        </div>

        <button class="btn btn-p lg full" type="submit">${state.papel === 'super_admin' ? 'Publicar agora' : 'Enviar para aprovação do HOLOC'}</button>
      </div>
    </form>
  `);
}

function openEditarPerfilModal() {
  const u = state.perfil || {};
  openModal(`
    <form id="form-edit-perfil" class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Meus dados</h2>
        <div class="stack-sm">
          <label class="f">Nome completo (sai no certificado)<input class="inp" name="nome" required value="${escapeHtml(u.nome || state.user?.displayName || '')}"></label>
          <label class="f">CPF ou matrícula<input class="inp" name="documento" required value="${escapeHtml(u.documento || '')}" placeholder="000.000.000-00 ou matrícula"></label>
          <label class="f">Vínculo / curso<input class="inp" name="vinculo" value="${escapeHtml(u.vinculo || '')}" placeholder="Ex.: UFMA - Hotelaria"></label>
          <div class="form">
            <label class="f">Gênero (opcional)
              <select class="inp" name="genero">
                <option value="">Prefiro não informar</option>
                ${GENEROS_OPCOES.filter((g) => g !== 'Prefiro não informar').map((g) => `<option value="${g}" ${u.genero === g ? 'selected' : ''}>${g}</option>`).join('')}
              </select>
            </label>
            <label class="f">Data de nascimento (opcional)<input class="inp" type="date" name="dataNascimento" value="${escapeHtml(u.dataNascimento || '')}"></label>
          </div>
          <p class="soft" style="font-size:.78rem">Gênero e data de nascimento são opcionais (LGPD) e usados apenas de forma agregada nas pesquisas de público.</p>
          <button class="btn btn-p full" type="submit">Salvar dados</button>
          <div class="account-sep"></div>
          <button class="btn btn-d full" type="button" data-a="del-account">${ic('trash')}Excluir minha conta (LGPD)</button>
        </div>
      </div>
    </form>
  `);
}

async function carregarPesquisaSeNecessario(eventoId) {
  if (!eventoId) return;
  try {
    const data = await carregarPesquisaEvento(eventoId);
    state.pesqLoadedFor = eventoId;
    state.pesqAnonimaDraft = Boolean(data.anonima);
    state.pesqDraft = Array.isArray(data.perguntas) ? data.perguntas : [];
    state.pesqRespostas = await carregarRespostasPesquisa(eventoId, Boolean(data.anonima));
    renderViewOnly();
  } catch {
    toast('Não foi possível carregar a pesquisa deste evento.');
  }
}

function syncPesqDraftFromDom() {
  const list = $('#pesq-q-list');
  if (!list) return;
  const anon = $('#pesq-anonima');
  if (anon) state.pesqAnonimaDraft = anon.checked;
  list.querySelectorAll('.pesq-q-card').forEach((card) => {
    const i = Number(card.dataset.qi);
    if (!state.pesqDraft[i]) return;
    const t = card.querySelector('.pesq-q-titulo');
    const tp = card.querySelector('.pesq-q-tipo');
    const ob = card.querySelector('.pesq-q-obrig');
    const op = card.querySelector('.pesq-q-opcoes');
    if (t) state.pesqDraft[i].titulo = t.value;
    if (tp) state.pesqDraft[i].tipo = tp.value;
    if (ob) state.pesqDraft[i].obrigatoria = ob.checked;
    if (op) state.pesqDraft[i].opcoes = op.value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 12);
  });
}

async function openPesquisaModal(eventoId) {
  const item = state.meusInscritos.find((x) => x.evento.id === eventoId);
  if (!item) return;
  const { evento } = item;
  let data;
  try {
    data = await carregarPesquisaEvento(eventoId);
  } catch {
    return toast('Não foi possível carregar as perguntas da pesquisa.');
  }
  const qs = data.perguntas || [];
  if (!qs.length) return toast('A organização ainda não cadastrou perguntas para este evento.');
  openModal(`
    <form id="form-responder-pesq" class="sheet" data-ev="${escapeHtml(eventoId)}" data-anon="${data.anonima ? '1' : '0'}">
      ${closeBtnHtml}
      <div class="m-pad">
        <span class="badge b-teal">${data.anonima ? 'Pesquisa anônima' : 'Pesquisa do evento'}</span>
        <h2 style="margin:10px 0 4px">${escapeHtml(evento.titulo)}</h2>
        <p class="soft" style="margin-bottom:18px">Ao enviar, seu Coffee Break será liberado automaticamente para validação na fila.</p>
        <div class="stack-sm">
          ${qs.map((q, idx) => `
            <div class="pesq-modal-q">
              <label class="f"><b>${idx + 1}. ${escapeHtml(q.titulo)}${q.obrigatoria ? ' <span class="t-warn">*</span>' : ''}</b></label>
              ${q.tipo === 'nota' ? `
                <div class="pesq-stars">
                  ${[1, 2, 3, 4, 5].map((n) => `
                    <label class="pesq-star-opt">
                      <input type="radio" name="q_${escapeHtml(q.id)}" value="${n}" ${q.obrigatoria ? 'required' : ''}>
                      <span>${n}</span>
                    </label>
                  `).join('')}
                </div>
              ` : q.tipo === 'unica' ? `
                <div class="pesq-opts">
                  ${(q.opcoes || []).map((o) => `
                    <label class="pesq-opt"><input type="radio" name="q_${escapeHtml(q.id)}" value="${escapeHtml(o)}" ${q.obrigatoria ? 'required' : ''}><span>${escapeHtml(o)}</span></label>
                  `).join('')}
                </div>
              ` : q.tipo === 'multipla' ? `
                <div class="pesq-opts">
                  ${(q.opcoes || []).map((o) => `
                    <label class="pesq-opt"><input type="checkbox" name="q_${escapeHtml(q.id)}" value="${escapeHtml(o)}"><span>${escapeHtml(o)}</span></label>
                  `).join('')}
                </div>
              ` : `
                <textarea class="inp" name="q_${escapeHtml(q.id)}" rows="2" maxlength="400" ${q.obrigatoria ? 'required' : ''} placeholder="Sua resposta (até 400 caracteres)..."></textarea>
              `}
            </div>
          `).join('')}
          <button class="btn btn-p full" type="submit">Enviar pesquisa e liberar Coffee Break</button>
        </div>
      </div>
    </form>
  `);
  // Cache questions on form element for submission
  const formEl = $('#form-responder-pesq');
  if (formEl) formEl._qs = qs;
}

function openQrModal(eventoId) {
  const item = state.meusInscritos.find((x) => x.evento.id === eventoId);
  if (!item) return;
  const { evento, inscricao } = item;
  const pagPendente = isPagamentoPendente(evento, inscricao);
  openModal(`
    <div class="sheet sm qr-modal">
      ${closeBtnHtml}
      <div class="m-pad" style="text-align:center">
        <span class="badge ${pagPendente ? 'c-warn' : inscricao.presente ? 'c-ok' : 'b-teal'}">
          ${pagPendente ? 'Pagamento pendente' : inscricao.presente ? `Presente · ${formatarHoraCurta(inscricao.checkinEm)}` : 'Ingresso ativo'}
        </span>
        <h2 style="margin:12px 0 4px">${escapeHtml(evento.titulo)}</h2>
        <p class="soft">${escapeHtml(formatarDataEventoCurta(evento.dataInicio))} · ${escapeHtml(evento.local || 'UFMA')}</p>
        <div class="qr-big-box ${pagPendente ? 'is-locked' : ''}">
          <div class="qr-real" data-qr="${escapeHtml(inscricao.tokenQr || '')}"></div>
        </div>
        <p class="code" style="font-size:1rem">${escapeHtml(inscricao.tokenQr || '—')}</p>
        <p class="soft" style="margin-top:6px">${pagPendente ? 'Aguardando confirmação do pagamento pela organização.' : 'Apresente este código na portaria do evento.'}</p>
        ${pagPendente ? `<button class="btn btn-w full" style="margin-top:14px" type="button" data-a="open-pix-modal" data-ev="${escapeHtml(evento.id)}">Ver Pix / pagamento</button>` : ''}
      </div>
    </div>
  `);
  pintarQrCodes();
}

function openPixModal(eventoId) {
  const item = state.meusInscritos.find((x) => x.evento.id === eventoId);
  if (!item) return;
  const { evento } = item;
  openModal(`
    <div class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2 style="margin-bottom:6px">Pagamento via Pix</h2>
        <p class="soft">${escapeHtml(evento.titulo)}</p>
        <div class="pix-box" style="margin-top:14px">
          <div class="pix-box-head">
            <b>Valor da inscrição</b>
            <span class="chip c-warn">${escapeHtml(formatarValorBrl(evento.valorInscricao))}</span>
          </div>
          ${evento.pixChave ? `
            <div class="pix-key">
              <code>${escapeHtml(evento.pixChave)}</code>
              <button class="btn btn-p" type="button" data-a="copy-pix" data-pix="${escapeHtml(evento.pixChave)}">Copiar chave</button>
            </div>
          ` : ''}
          ${evento.pagamentoLink ? `<a class="btn btn-p full" href="${escapeHtml(evento.pagamentoLink)}" target="_blank" rel="noopener noreferrer">Abrir link de pagamento</a>` : ''}
          <p class="soft" style="margin:0">${escapeHtml(evento.pagamentoInstrucoes || 'Após pagar, envie o comprovante para a organização confirmar seu ingresso.')}</p>
        </div>
      </div>
    </div>
  `);
}

function openWalkinModal() {
  openModal(`
    <form id="form-walkin" class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Cadastro rápido na portaria</h2>
        <div class="stack-sm">
          <input class="inp" name="nome" required placeholder="Nome completo">
          <input class="inp" name="email" type="email" placeholder="E-mail (opcional)">
          <input class="inp" name="documento" placeholder="CPF ou matrícula">
          <button class="btn btn-ok full" type="submit">Cadastrar e marcar presença</button>
        </div>
      </div>
    </form>
  `);
}

function openValidarCertModal(codigoInicial = '') {
  openModal(`
    <div class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Validar certificado</h2>
        <div class="stack-sm">
          <input id="cc" class="inp" value="${escapeHtml(codigoInicial)}" placeholder="Código (ex.: HOL-2026-XXXXXXXX)">
          <button class="btn btn-p full" type="button" data-a="chk-cert">Validar</button>
          <div id="cr" style="margin-top:8px"></div>
        </div>
      </div>
    </div>
  `);
  if (codigoInicial) ACTIONS['chk-cert']();
}

function openSorteioCfgModal() {
  const ev = getEventoPorId(state.orgEventoId);
  if (!ev) return;
  const premiosTxt = (Array.isArray(ev.premiosSorteio) ? ev.premiosSorteio : []).join('\n');
  const lastHash = ev.sorteios?.length ? ev.sorteios[ev.sorteios.length - 1].sha256 : '';
  openModal(`
    <form id="form-sorteio-cfg" class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Configurações do Sorteio</h2>
        <div class="stack-sm">
          <label class="tg" style="margin:0"><input name="apenasPresentes" type="checkbox" ${state.sorteioApenasPresentes ? 'checked' : ''}><i></i>Apenas presentes</label>
          <label class="tg" style="margin:0"><input name="semRepetir" type="checkbox" ${state.sorteioSemRepetir ? 'checked' : ''}><i></i>Não repetir quem já foi sorteado</label>
          <label class="f">Prêmio da vez (opcional)<input class="inp" name="premioAtual" value="${escapeHtml(state.sorteioPremioAtual)}" placeholder="Ex.: Kit HOLOC"></label>
          <label class="f">Lista de prêmios (1 por linha)<textarea class="inp" name="premiosLista" rows="3" placeholder="Kit HOLOC&#10;Livro de Hospitalidade&#10;Vale-brinde">${escapeHtml(premiosTxt)}</textarea></label>
          ${lastHash ? `<code class="hash" style="margin:4px 0">Último SHA-256: ${escapeHtml(lastHash)}</code>` : ''}
          <button class="btn btn-p full" type="submit">Aplicar configurações</button>
          ${ev.sorteios?.length ? `<button class="btn btn-d full" type="button" data-a="clear-sorteios">Limpar histórico de sorteios</button>` : ''}
        </div>
      </div>
    </form>
  `);
}

function openExcluirContaModal() {
  openModal(`
    <form id="form-del-account" class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Excluir minha conta</h2>
        <p class="soft" style="margin-bottom:14px">Isso apaga permanentemente seu perfil (nome, e-mail, foto, CPF/matrícula), suas inscrições nos eventos e sua conta de acesso. Certificados já emitidos mantêm apenas o código público de autenticidade.</p>
        <div class="stack-sm">
          <label class="f">Digite <b>EXCLUIR</b> para confirmar<input class="inp" name="confirma" required placeholder="EXCLUIR"></label>
          <button class="btn btn-d full" type="submit">Excluir permanentemente</button>
        </div>
      </div>
    </form>
  `);
}

function openLgpdModal() {
  openModal(`
    <div class="sheet sm">
      ${closeBtnHtml}
      <div class="m-pad">
        <h2>Privacidade e LGPD</h2>
        <p class="soft" style="margin-bottom:18px">Seus dados do Login Google (nome, e-mail e foto) e CPF/matrícula são utilizados exclusivamente para credenciamento, controle de presença, Coffee Break e emissão/validação pública de certificados do HOLOC / UFMA. Você pode editar ou excluir completamente sua conta e seus dados a qualquer momento em <b>Meu Perfil → Excluir conta</b>.</p>
        <button class="btn btn-g full" type="button" data-a="close-btn">Fechar</button>
      </div>
    </div>
  `);
}

/* --------------------------------------------------------------------------
   Ações
   -------------------------------------------------------------------------- */
const ACTIONS = {
  tab: (d) => { state.userMenuOpen = false; pararScanner(); state.tab = d.t; assinarPortariaSeNecessario(); render(); },
  'org-sub': (d) => { pararScanner(); state.orgSub = d.k; renderViewOnly(); if (d.k === 'pesq') carregarPesquisaSeNecessario(state.orgEventoId); },
  cat: (d) => { state.cat = d.c; renderViewOnly(); },
  all: () => { state.cat = 'Todos'; state.q = ''; $('#q').value = ''; renderViewOnly(); },
  open: (d) => openEventoModal(d.id),
  close: (_, e) => { if (e.target.id === 'modal') closeModal(); },
  'close-btn': closeModal,
  focus: () => { state.tab = 'eventos'; render(); $('#q').focus(); },
  create: () => (!state.user ? toast('Entre com Google para criar um evento.') : openCriarEventoModal()),
  'edit-perfil': () => { state.userMenuOpen = false; render(); openEditarPerfilModal(); },
  'del-account': openExcluirContaModal,
  'open-sorteio-cfg': openSorteioCfgModal,
  'clear-sorteios': async () => {
    if (!window.confirm('Limpar todo o histórico de sorteios deste evento?')) return;
    await limparSorteiosEvento(state.orgEventoId);
    state.sorteioUltimoVencedor = null;
    closeModal();
    toast('Histórico de sorteios limpo.');
    await recarregarDados();
  },
  'toggle-cb-release': async (d) => {
    const ev = getEventoPorId(d.id);
    if (!ev) return;
    const novo = !ev.coffeeBreakLiberado;
    await atualizarInfoEvento(d.id, { coffeeBreakLiberado: novo });
    toast(novo ? 'Coffee Break liberado!' : 'Retirada travada.');
    await recarregarDados();
  },
  walkin: openWalkinModal,
  valid: () => openValidarCertModal(''),
  lgpd: openLgpdModal,
  refresh: () => recarregarDados().then(() => toast('Atualizado!')),
  login: async () => {
    try {
      const { user, perfil } = await loginComGoogle();
      state.user = user; state.perfil = perfil;
      state.papel = await obterPapelUsuario(user.uid);
      toast(`Bem-vindo(a), ${user.displayName || 'participante'}!`);
      await recarregarDados();
    } catch (err) {
      console.error(err);
      toast(`Não foi possível entrar com Google (${err?.code || 'erro'}).`);
    }
  },
  logout: async () => { state.userMenuOpen = false;
    pararScanner(); pararListenerPortaria();
    await sairDaConta();
    state.user = null; state.perfil = null; state.papel = 'participante'; state.tab = 'eventos';
    render();
  },
  inscrever: async (d) => {
    if (!state.user) return toast('Entre com Google para se inscrever.');
    try {
      const ev = getEventoPorId(d.id);
      const res = await inscreverNoEvento(d.id, state.user, state.perfil, Boolean(ev?.isPago));
      toast(
        res.status === 'already'
          ? 'Você já está inscrito neste evento!'
          : ev?.isPago
          ? 'Inscrição registrada! Veja a chave Pix / pagamento em Meu Perfil.'
          : 'Inscrição confirmada! Veja seu QR Code em Meu Perfil.'
      );
      closeModal();
      await recarregarDados();
    } catch (err) { toast(err?.message || 'Erro ao realizar inscrição.'); }
  },
  'toggle-user-menu': () => {
    state.userMenuOpen = !state.userMenuOpen;
    render();
  },
  'ing-filtro': (d) => {
    state.ingFiltro = d.f || 'ativos';
    renderViewOnly();
  },
  'open-qr-modal': (d) => openQrModal(d.ev),
  'open-pix-modal': (d) => openPixModal(d.ev),
  'cancel-ins': async (d) => {
    if (!state.user) return;
    if (!window.confirm('Cancelar sua inscrição neste evento? Sua vaga será liberada para outro participante.')) return;
    try {
      await cancelarMinhaInscricao(d.ev, state.user.uid);
      toast('Inscrição cancelada.');
      await recarregarDados();
    } catch {
      toast('Não foi possível cancelar agora.');
    }
  },
  'admin-more-ev': () => { state.adminEvLimit += 10; renderViewOnly(); },
  'admin-more-users': () => { state.adminUserLimit += 10; renderViewOnly(); },
  'ftr-cat': (d) => {
    state.cat = d.c || 'Todos';
    state.tab = 'eventos';
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'copy-pix': async (d) => {
    try {
      await navigator.clipboard.writeText(d.pix || '');
      toast('Chave Pix copiada!');
    } catch {
      toast('Não foi possível copiar automaticamente — selecione e copie a chave.');
    }
  },
  'pag-filtro': (d) => {
    state.pagamentoFiltro = d.f || 'todos';
    renderViewOnly();
  },
  'toggle-pagamento': async (d) => {
    try {
      const pago = d.pago === '1';
      await registrarPagamento(state.orgEventoId, d.uid, pago);
      flash(pago ? 'g' : 'y', pago ? 'Pagamento confirmado!' : 'Marcado como pendente');
    } catch {
      toast('Não foi possível atualizar o pagamento.');
    }
  },
  'open-pesq': (d) => openPesquisaModal(d.ev),
  'pesq-mode': (d) => { syncPesqDraftFromDom(); state.pesqMode = d.m; renderViewOnly(); },
  'pesq-add-q': () => {
    syncPesqDraftFromDom();
    if (state.pesqDraft.length >= 30) return toast('Limite máximo de 30 perguntas.');
    state.pesqDraft.push({ id: `q${Date.now().toString(36)}`, tipo: 'nota', titulo: '', opcoes: [], obrigatoria: true });
    renderViewOnly();
  },
  'pesq-del-q': (d) => {
    syncPesqDraftFromDom();
    state.pesqDraft.splice(Number(d.i), 1);
    renderViewOnly();
  },
  'pesq-save': async () => {
    syncPesqDraftFromDom();
    try {
      const saved = await salvarPesquisaEvento(state.orgEventoId, { anonima: state.pesqAnonimaDraft, perguntas: state.pesqDraft });
      state.pesqDraft = saved.perguntas;
      state.pesqAnonimaDraft = saved.anonima;
      toast(`Pesquisa salva (${saved.perguntas.length} pergunta(s))!`);
      renderViewOnly();
    } catch {
      toast('Não foi possível salvar a pesquisa.');
    }
  },
  'pesq-csv': () => {
    const qs = state.pesqDraft || [];
    const resp = state.pesqRespostas || [];
    if (!resp.length) return toast('Nenhuma resposta para exportar ainda.');
    const anon = state.pesqAnonimaDraft;
    const cols = [...(anon ? [] : ['Nome', 'E-mail']), 'Gênero', 'Faixa etária', 'Respondido em', ...qs.map((q) => q.titulo)];
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [cols.map(esc).join(';')];
    resp.forEach((r) => {
      const line = [
        ...(anon ? [] : [r.nome || '', r.email || '']),
        r.genero || 'Prefiro não informar',
        r.faixaEtaria || 'Prefiro não informar',
        r.respondidoEm || '',
        ...qs.map((q) => {
          const v = r.respostas?.[q.id];
          return Array.isArray(v) ? v.join(' | ') : (v ?? '');
        })
      ];
      rows.push(line.map(esc).join(';'));
    });
    const blob = new Blob(['\uFEFF' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pesquisa-${state.orgEventoId || 'evento'}.csv`;
    a.click();
    toast('CSV da pesquisa baixado!');
  },
  'cb-self': async (d) => {
    if (!state.user) return;
    try {
      await registrarCoffeeBreak(d.ev, state.user.uid, true);
      toast('Coffee Break confirmado!');
      await recarregarDados();
    } catch { toast('Não foi possível confirmar a retirada agora.'); }
  },
  mode: (d) => { state.portariaMode = d.m; renderViewOnly(); },
  'validar-uid': async (d) => {
    const modo = d.mode || state.portariaMode;
    const p = state.orgInscritos.find((x) => (x.uid || x.id) === d.uid);
    if (!p) return flash('r', 'Ingresso não encontrado');
    if (modo === 'Entrada') {
      const evAtivo = getEventoPorId(state.orgEventoId);
      if (isPagamentoPendente(evAtivo, p)) {
        return flash('y', 'Pagamento pendente — confirme na aba Pagamentos');
      }
      if (p.presente) return flash('y', `Já entrou às ${formatarHoraCurta(p.checkinEm)}`);
      if (!navigator.onLine) {
        const q = getPendingQueue(); q.push({ tipo: 'entrada', eventoId: state.orgEventoId, uid: p.uid || p.id });
        savePendingQueue(q); p.presente = true; flash('g', `Salvo offline: ${p.nome}`); return renderViewOnly();
      }
      await registrarCheckin(state.orgEventoId, p.uid || p.id, true);
      flash('g', `Entrada liberada: ${p.nome}`);
    } else {
      if (!p.presente) return flash('r', 'Participante ainda não fez check-in');
      const evAtivoCof = getEventoPorId(state.orgEventoId);
      if (evAtivoCof?.exigirPesquisaCoffee && !p.pesquisaRespondida) {
        return flash('y', 'Pesquisa pendente — peça para responder no ingresso');
      }
      if (p.coffeeRetirado) return flash('y', `Já retirou às ${formatarHoraCurta(p.coffeeRetiradoEm)}`);
      if (!navigator.onLine) {
        const q = getPendingQueue(); q.push({ tipo: 'coffee', eventoId: state.orgEventoId, uid: p.uid || p.id });
        savePendingQueue(q); p.coffeeRetirado = true; flash('g', `Coffee offline: ${p.nome}`); return renderViewOnly();
      }
      await registrarCoffeeBreak(state.orgEventoId, p.uid || p.id, true);
      flash('g', `Coffee liberado: ${p.nome}`);
    }
  },
  'open-qr': (d) => {
    const modo = d.mode || (state.orgSub === 'cof' ? 'Coffee Break' : 'Entrada');
    state.portariaMode = modo;
    if (!window.Html5Qrcode) return toast('Leitor QR carregando, tente novamente.');
    const target = $('#qr-reader');
    if (!target) return;
    if (state.scannerInstance) return pararScanner();
    const scanner = new window.Html5Qrcode('qr-reader');
    state.scannerInstance = scanner;
    scanner.start(
      { facingMode: 'environment' }, { fps: 10, qrbox: { width: 220, height: 220 } },
      (decodedText) => {
        const code = decodedText.trim().toUpperCase();
        const hit = state.orgInscritos.find((p) => String(p.tokenQr || '').toUpperCase() === code);
        if (!hit) return flash('r', 'QR inválido neste evento');
        ACTIONS['validar-uid']({ uid: hit.uid || hit.id, mode: modo });
      }, () => {}
    ).catch(() => { pararScanner(); toast('Não foi possível abrir a câmera.'); });
  },
  draw: async () => {
    if (state.sorteioRodando) return;
    const ev = getEventoPorId(state.orgEventoId);
    const jaSorteados = new Set((ev?.sorteios || []).map((s) => s.vencedorUid));
    const pool = state.orgInscritos.filter((p) => {
      if (state.sorteioApenasPresentes && !p.presente) return false;
      if (state.sorteioSemRepetir && jaSorteados.has(p.uid || p.id)) return false;
      return true;
    });
    if (!pool.length) return toast('Nenhum participante elegível (verifique as opções na engrenagem).');

    const prox = getProximoPremioSorteio(ev);
    const premio = prox.nome || '';
    const idx = sortearIndiceSeguro(pool.length);
    const vencedor = pool[idx];

    state.sorteioRodando = true;
    state.sorteioUltimoVencedor = null;

    const box = $('#live-stage');
    const stage = $('#stage');
    const sub = $('#live-sub');
    const eyebrow = $('#live-prize-eyebrow');
    const pName = $('#live-prize-name');
    const btn = $('#btn-draw');

    if (box) { box.classList.remove('is-win'); box.classList.add('is-rolling'); }
    if (stage) { stage.classList.remove('win', 'is-count'); stage.classList.add('is-spinning'); }
    if (btn) { btn.disabled = true; const sp = btn.querySelector('span'); if (sp) sp.textContent = 'Sorteando…'; }
    if (eyebrow) eyebrow.textContent = prox.total > 0 && !prox.manual && !prox.concluido ? `PRÊMIO ${prox.index} DE ${prox.total}` : 'SORTEANDO AGORA';
    if (pName) pName.textContent = premio || 'Participação geral';
    if (sub) sub.textContent = 'Preparando a revelação…';

    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    // Fase 1: contagem de suspense (3, 2, 1)
    if (stage) {
      stage.classList.remove('is-spinning');
      stage.classList.add('is-count');
      for (const n of ['3', '2', '1']) {
        stage.textContent = n;
        stage.classList.remove('pulse-hit');
        void stage.offsetWidth;
        stage.classList.add('pulse-hit');
        await sleep(580);
      }
      stage.classList.remove('is-count', 'pulse-hit');
      stage.classList.add('is-spinning');
    }

    if (sub) sub.textContent = 'Selecionando entre os participantes…';

    // Fase 2: roleta acelerada com desaceleração dramática
    let n = sortearIndiceSeguro(pool.length);
    let delay = 52;
    while (delay < 420) {
      if (stage) stage.textContent = pool[n % pool.length].nome;
      n += 1;
      await sleep(delay);
      delay = delay < 120 ? delay * 1.09 : delay * 1.22;
    }
    // Pausa final de mistério antes da revelação
    if (stage) stage.textContent = '…';
    await sleep(620);

    // Fase 3: revelação cinematográfica
    const ts = new Date().toISOString();
    const sha256 = await calcularSha256(JSON.stringify({ eventoId: state.orgEventoId, vencedor: vencedor.nome, premio, ts, total: pool.length }));
    const novoReg = { vencedorNome: vencedor.nome, vencedorUid: vencedor.uid || vencedor.id, premio, total: pool.length, ts, sha256 };
    await salvarSorteio(state.orgEventoId, novoReg);

    // Atualiza histórico localmente para avançar imediatamente ao próximo prêmio sem apagar o vencedor do palco
    if (ev) {
      if (!Array.isArray(ev.sorteios)) ev.sorteios = [];
      ev.sorteios.push(novoReg);
    }
    state.sorteioPremioAtual = '';
    state.sorteioUltimoVencedor = { eventoId: state.orgEventoId, nome: vencedor.nome, premio };
    state.sorteioRodando = false;

    renderViewOnly();
    dispararConfete();
  },
  ph: (d, e) => {
    const btn = e.target.closest('button');
    if (btn) { btn.classList.add('hit'); setTimeout(() => btn.classList.remove('hit'), 260); }
    const t = $('#cert-texto');
    if (!t) return;
    const start = t.selectionStart ?? t.value.length;
    const end = t.selectionEnd ?? t.value.length;
    const tag = `{${d.p}}`;
    t.value = t.value.slice(0, start) + tag + t.value.slice(end);
    t.focus();
    t.setSelectionRange(start + tag.length, start + tag.length);
    t.dispatchEvent(new Event('input', { bubbles: true }));
  },
  'save-cert': async () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (!ev) return;
    let assinaturaUrl = ev.assinaturaUrl || '';
    let logoEsqUrl = ev.logoEsqUrl || '';
    let logoDirUrl = ev.logoDirUrl || '';
    const file = $('#cert-sig-file')?.files?.[0];
    const fE = $('#cert-logoe-file')?.files?.[0];
    const fD = $('#cert-logod-file')?.files?.[0];
    if (fE) { toast('Enviando logo esquerda…'); logoEsqUrl = (await uploadImagemCloudinary(fE)).secureUrl; }
    if (fD) { toast('Enviando logo direita…'); logoDirUrl = (await uploadImagemCloudinary(fD)).secureUrl; }
    if (file) { toast('Enviando assinatura…'); assinaturaUrl = (await uploadImagemCloudinary(file)).secureUrl; }
    await atualizarTipoCertificado(ev.id, state.certPapel, { ativo: true, horas: Number($('#cert-horas')?.value) || 4, texto: $('#cert-texto')?.value || TEXTO_CERT_PADRAO });
    await atualizarInfoEvento(ev.id, { assinaturaUrl, logoEsqUrl, logoDirUrl, signatarioNome: $('#cert-sig-nome')?.value || '', signatarioCargo: $('#cert-sig-cargo')?.value || '' });
    toast('Modelo de certificado salvo!');
    await recarregarDados();
  },
  'test-pdf': async () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (!ev) return;
    await gerarPdfCertificado({
      textoFinal: preencherTextoCertificado($('#cert-texto')?.value || TEXTO_CERT_PADRAO, {
        nome: 'Maria Silva', documento: '12345678900', evento: ev.titulo,
        horas: Number($('#cert-horas')?.value) || 4, data: formatarDataExtenso(ev.dataInicio),
        local: ev.local || 'UFMA — São Luís, MA', funcao: PAPEIS_CERT[state.certPapel].label
      }),
      signatarioNome: $('#cert-sig-nome')?.value || ev.signatarioNome,
      signatarioCargo: $('#cert-sig-cargo')?.value || ev.signatarioCargo,
      assinaturaUrl: ev.assinaturaUrl, logoEsqUrl: ev.logoEsqUrl, logoDirUrl: ev.logoDirUrl, codigoValidacao: 'TESTE-PREVIA'
    });
  },
  'emit-certs': async () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (!ev) return;
    const qtd = await emitirCertificadosEvento(ev, state.orgInscritos);
    toast(`${qtd} certificado(s) liberado(s)!`);
    await recarregarDados();
  },
  'dl-cert': async (d) => {
    const item = state.meusInscritos.find((x) => x.evento.id === d.ev);
    if (!item) return;
    const { evento, inscricao } = item;
    const papelKey = inscricao.papelCertificado || 'participante';
    const tipo = evento.tiposCertificado?.[papelKey] || PAPEIS_CERT[papelKey];
    await gerarPdfCertificado({
      textoFinal: preencherTextoCertificado(tipo.texto || TEXTO_CERT_PADRAO, {
        nome: inscricao.nome, documento: inscricao.documento || state.perfil?.documento || '',
        evento: evento.titulo, horas: tipo.horas || 4, data: formatarDataExtenso(evento.dataInicio),
        local: evento.local || 'UFMA — São Luís, MA', funcao: PAPEIS_CERT[papelKey]?.label || 'Participante'
      }),
      signatarioNome: evento.signatarioNome, signatarioCargo: evento.signatarioCargo,
      assinaturaUrl: evento.assinaturaUrl, logoEsqUrl: evento.logoEsqUrl, logoDirUrl: evento.logoDirUrl, codigoValidacao: inscricao.codigoCertificado || 'HOL-VALIDACAO'
    });
  },
  'exp-csv': () => { const ev = getEventoPorId(state.orgEventoId); if (ev) exportarInscritosCSV(ev, state.orgInscritos); },
  'exp-json': () => { const ev = getEventoPorId(state.orgEventoId); if (ev) baixarArquivoTexto(`evento-${ev.id}.json`, JSON.stringify({ evento: ev, inscritos: state.orgInscritos }, null, 2), 'application/json'); },
  'exp-pdf': async () => { const ev = getEventoPorId(state.orgEventoId); if (ev) await gerarPdfListaPresenca(ev, state.orgInscritos); },
  approve: async (d) => { await atualizarInfoEvento(d.id, { status: 'publicado', motivoAjuste: null }); toast('Evento aprovado e publicado!'); await recarregarDados(); },
  adjust: async (d) => {
    const motivo = ($(`#mt-${d.id}`)?.value || '').trim();
    if (!motivo) return toast('Informe o motivo do ajuste.');
    await atualizarInfoEvento(d.id, { status: 'ajustes_solicitados', motivoAjuste: motivo });
    toast('Ajustes solicitados ao criador.');
    await recarregarDados();
  },
  'toggle-dest': async (d) => { const ev = getEventoPorId(d.id); if (ev) { await atualizarInfoEvento(d.id, { destaque: !ev.destaque }); await recarregarDados(); } },
  'toggle-arch': async (d) => {
    const ev = getEventoPorId(d.id);
    if (!ev) return;
    const novo = !ev.arquivado;
    const msg = novo ? 'Arquivar este evento? Ele sairá da vitrine pública (certificados continuam no perfil).' : 'Desarquivar este evento para voltar a exibi-lo?';
    if (!window.confirm(msg)) return;
    await atualizarInfoEvento(d.id, { arquivado: novo, ...(novo ? { inscricoesAbertas: false } : {}) });
    toast(novo ? 'Evento arquivado.' : 'Evento desarquivado!');
    await recarregarDados();
  },
  'filter-owner': (d) => {
    state.adminOwnerFilter = d.uid || 'todos';
    state.adminStatusFilter = 'todos';
    renderViewOnly();
    $('#admin-eventos-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  'del-ev': async (d) => {
    if (!window.confirm('Excluir permanentemente este evento e todas as inscrições dele? Essa ação remove o evento para todos.')) return;
    await excluirEvento(d.id);
    toast('Evento excluído permanentemente.');
    await recarregarDados();
  },
  'chk-cert': async () => {
    const val = ($('#cc')?.value || '').trim().toUpperCase();
    const out = $('#cr');
    if (!out) return;
    const cert = await validarCertificadoPublico(val);
    out.innerHTML = cert
      ? `<div class="m-pad center" style="padding:14px;background:var(--inp);border-radius:14px;border:1px solid rgba(16,185,129,.4)">
          <svg class="seal-ok" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28"/><path d="M20 33l8 8 16-17"/></svg>
          <h3>Certificado Autêntico</h3>
          <p><b>${escapeHtml(cert.nome)}</b><br>${escapeHtml(cert.eventoTitulo)}<br><small class="soft">${escapeHtml(cert.funcao)} · ${escapeHtml(cert.horas)}h</small></p>
        </div>`
      : '<span class="chip c-bad">Código não encontrado</span>';
  }
};

/* --------------------------------------------------------------------------
   Listeners globais
   -------------------------------------------------------------------------- */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  if (el.tagName === 'A') e.preventDefault();
  Promise.resolve(ACTIONS[el.dataset.a]?.(el.dataset, e)).catch((err) => {
    console.error(err);
    toast(err?.message || 'Erro ao executar ação.');
  });
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    if (f.id === 'form-criar-ev') {
      const fd = new FormData(f);
      let bannerUrl = '';
      const file = $('#novo-banner-file')?.files?.[0];
      if (file) { toast('Enviando banner…'); bannerUrl = (await uploadImagemCloudinary(file)).secureUrl; }
      await criarNovoEvento({
        titulo: fd.get('titulo'), categoria: fd.get('categoria'), dataInicio: fd.get('dataInicio'),
        inscricoesEncerramEm: fd.get('inscricoesEncerramEm'), local: fd.get('local'), mapsUrl: fd.get('mapsUrl'),
        vagasMaximas: fd.get('vagasMaximas'), descricao: fd.get('descricao'),
        temCoffeeBreak: Boolean(fd.get('temCoffeeBreak')),
        isPago: Boolean(fd.get('isPago')),
        valorInscricao: String(fd.get('valorInscricao') || '').trim(),
        pixChave: String(fd.get('pixChave') || '').trim(),
        pagamentoLink: String(fd.get('pagamentoLink') || '').trim(),
        pagamentoInstrucoes: String(fd.get('pagamentoInstrucoes') || '').trim(),
        bannerUrl
      }, state.user, state.papel);
      closeModal();
      toast(state.papel === 'super_admin' ? 'Evento publicado!' : 'Enviado para aprovação do HOLOC!');
      await recarregarDados();
    } else if (f.id === 'form-edit-perfil') {
      const fd = new FormData(f);
      await salvarDadosPerfil(state.user.uid, { nome: fd.get('nome'), documento: fd.get('documento'), vinculo: fd.get('vinculo'), genero: fd.get('genero') || '', dataNascimento: fd.get('dataNascimento') || '' });
      state.perfil = await sincronizarPerfilUsuario(state.user);
      closeModal(); toast('Perfil salvo!'); render();
    } else if (f.id === 'form-org-cfg') {
      const fd = new FormData(f);
      const ev = getEventoPorId(state.orgEventoId);
      let bannerUrl = ev?.bannerUrl || '';
      const file = $('#org-banner-file')?.files?.[0];
      if (file) { toast('Enviando banner…'); bannerUrl = (await uploadImagemCloudinary(file)).secureUrl; }
      await atualizarInfoEvento(state.orgEventoId, {
        titulo: fd.get('titulo'), dataInicio: fd.get('dataInicio'), inscricoesEncerramEm: fd.get('inscricoesEncerramEm') || '',
        vagasMaximas: Number(fd.get('vagasMaximas')) || 0, local: fd.get('local'), mapsUrl: String(fd.get('mapsUrl') || '').trim(), descricao: fd.get('descricao'),
        bannerUrl, inscricoesAbertas: Boolean(fd.get('inscricoesAbertas')),
        temCoffeeBreak: Boolean(fd.get('temCoffeeBreak')), coffeeBreakLiberado: Boolean(fd.get('coffeeBreakLiberado')), exigirPesquisaCoffee: Boolean(fd.get('temCoffeeBreak') && fd.get('exigirPesquisaCoffee')),
        isPago: Boolean(fd.get('isPago')),
        valorInscricao: String(fd.get('valorInscricao') || '').trim(),
        pixChave: String(fd.get('pixChave') || '').trim(),
        pagamentoLink: String(fd.get('pagamentoLink') || '').trim(),
        pagamentoInstrucoes: String(fd.get('pagamentoInstrucoes') || '').trim()
      });
      toast('Configurações salvas!');
      await recarregarDados();
    } else if (f.id === 'form-responder-pesq') {
      const evId = f.dataset.ev;
      const anon = f.dataset.anon === '1';
      const qs = f._qs || [];
      const fd = new FormData(f);
      const respostas = {};
      for (const q of qs) {
        if (q.tipo === 'multipla') {
          const arr = fd.getAll(`q_${q.id}`).map(String);
          if (q.obrigatoria && !arr.length) return toast(`Marque ao menos uma opção na pergunta: ${q.titulo}`);
          respostas[q.id] = arr;
        } else {
          const val = String(fd.get(`q_${q.id}`) || '').trim();
          if (q.obrigatoria && !val) return toast(`Responda a pergunta: ${q.titulo}`);
          respostas[q.id] = q.tipo === 'nota' && val ? Number(val) : val;
        }
      }
      const u = state.perfil || {};
      await enviarRespostaPesquisa(evId, state.user.uid, {
        respostas,
        anonima: anon,
        genero: u.genero || 'Prefiro não informar',
        faixaEtaria: calcularFaixaEtaria(u.dataNascimento),
        nome: u.nome || state.user?.displayName || '',
        email: state.user?.email || ''
      });
      closeModal();
      toast('Pesquisa enviada! Coffee Break liberado.');
      await recarregarDados();
    } else if (f.id === 'form-walkin') {
      const fd = new FormData(f);
      await cadastrarNaPortaria(state.orgEventoId, { nome: fd.get('nome'), email: fd.get('email'), documento: fd.get('documento') });
      closeModal(); flash('g', 'Presença registrada na portaria!');
    } else if (f.id === 'form-quick-entrada' || f.id === 'form-quick-coffee') {
      const modo = f.id === 'form-quick-coffee' ? 'Coffee Break' : 'Entrada';
      const inp = f.querySelector('input');
      const raw = String(inp?.value || '').trim().toLowerCase();
      if (!raw) return toast('Digite o código QR, CPF ou matrícula.');
      const clean = raw.replace(/[.\-\s]/g, '');
      const hit = state.orgInscritos.find((p) =>
        String(p.tokenQr || '').toLowerCase() === raw ||
        String(p.documento || '').toLowerCase().replace(/[.\-\s]/g, '') === clean ||
        String(p.email || '').toLowerCase() === raw
      );
      if (!hit) return flash('r', 'Código/CPF não encontrado');
      if (inp) inp.value = '';
      await ACTIONS['validar-uid']({ uid: hit.uid || hit.id, mode: modo });
    } else if (f.id === 'form-sorteio-cfg') {
      const fd = new FormData(f);
      state.sorteioApenasPresentes = Boolean(fd.get('apenasPresentes'));
      state.sorteioSemRepetir = Boolean(fd.get('semRepetir'));
      state.sorteioPremioAtual = String(fd.get('premioAtual') || '').trim();
      state.sorteioUltimoVencedor = null;
      const premiosSorteio = String(fd.get('premiosLista') || '').split('\n').map((s) => s.trim()).filter(Boolean);
      await atualizarInfoEvento(state.orgEventoId, { premiosSorteio });
      closeModal();
      toast('Configurações do sorteio salvas!');
      await recarregarDados();
    } else if (f.id === 'form-del-account') {
      const fd = new FormData(f);
      if (String(fd.get('confirma') || '').trim().toUpperCase() !== 'EXCLUIR') {
        return toast('Digite EXCLUIR para confirmar.');
      }
      await excluirMinhaContaCompleta(state.user, state.eventos);
      state.user = null; state.perfil = null; state.papel = 'participante'; state.tab = 'eventos';
      closeModal();
      toast('Sua conta e seus dados foram excluídos.');
      await recarregarDados();
    }
  } catch (err) { toast(err?.message || 'Erro ao salvar.'); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    state.q = e.target.value; state.tab = 'eventos'; renderViewOnly();
  } else if (e.target.id === 'portaria-busca') {
    state.portariaBusca = e.target.value; renderViewOnly();
    const inp = $('#portaria-busca'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'admin-busca') {
    state.adminBusca = e.target.value; renderViewOnly();
    const inp = $('#admin-busca'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'pagamento-busca') {
    state.pagamentoBusca = e.target.value; renderViewOnly();
    const inp = $('#pagamento-busca'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'coffee-busca') {
    state.coffeeBusca = e.target.value; renderViewOnly();
    const inp = $('#coffee-busca'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'equipe-busca') {
    state.equipeBusca = e.target.value; renderViewOnly();
    const inp = $('#equipe-busca'); if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'cert-texto') {
    const ev = getEventoPorId(state.orgEventoId);
    const val = e.target.value;
    if ($('#cert-cnt')) $('#cert-cnt').textContent = `${val.length} / 450 caracteres`;
    if ($('#cert-warn')) $('#cert-warn').innerHTML = ['nome', 'documento'].filter((p) => !val.includes(`{${p}}`)).map((p) => `<span class="chip c-warn">Falta {${p}}</span>`).join(' ');
    if ($('#cert-prev') && ev) $('#cert-prev').textContent = preencherTextoCertificado(val, {
      nome: 'Maria Silva', documento: '12345678900', evento: ev.titulo,
      horas: Number($('#cert-horas')?.value) || 4, data: formatarDataExtenso(ev.dataInicio),
      local: ev.local || 'UFMA — São Luís, MA', funcao: PAPEIS_CERT[state.certPapel].label
    });
  }
});

document.addEventListener('click', (e) => {
  if (state.userMenuOpen && !e.target.closest('.user-dd')) {
    state.userMenuOpen = false;
    render();
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'novo-is-pago') {
    const box = $('#novo-pago-fields'); if (box) box.style.display = e.target.checked ? 'block' : 'none';
  } else if (e.target.id === 'org-is-pago') {
    const box = $('#org-pago-fields'); if (box) box.style.display = e.target.checked ? 'block' : 'none';
  } else if (e.target.id === 'org-tem-cb') {
    const cbRel = $('#org-cb-release');
    const cbCard = $('#org-cb-release-card');
    if (cbRel) {
      cbRel.disabled = !e.target.checked;
      if (!e.target.checked) cbRel.checked = false;
    }
    if (cbCard) cbCard.classList.toggle('is-disabled', !e.target.checked);
    const pesqCb = $('#org-exigir-pesq');
    const pesqCard = $('#org-pesq-card');
    if (pesqCb) {
      pesqCb.disabled = !e.target.checked;
      if (!e.target.checked) pesqCb.checked = false;
    }
    if (pesqCard) pesqCard.classList.toggle('is-disabled', !e.target.checked);
  } else if (e.target.classList.contains('pesq-q-tipo')) {
    syncPesqDraftFromDom();
    renderViewOnly();
  } else if (e.target.id === 'admin-sort') {
    state.adminSort = e.target.value;
    state.adminEvLimit = 10;
    renderViewOnly();
  }
  if (e.target.id === 'evsel') {
    state.orgEventoId = e.target.value; assinarPortariaSeNecessario(); renderViewOnly();
  } else if (e.target.id === 'cert-papel') {
    state.certPapel = e.target.value; renderViewOnly();
  } else if (e.target.id === 'admin-owner-filter') {
    state.adminOwnerFilter = e.target.value; renderViewOnly();
  } else if (e.target.id === 'admin-status-filter') {
    state.adminStatusFilter = e.target.value; renderViewOnly();
  } else if (e.target.classList.contains('sel-papel-cert')) {
    await alterarPapelCertificadoInscrito(state.orgEventoId, e.target.dataset.uid, e.target.value);
    toast('Função atualizada!');
  } else if (e.target.classList.contains('sel-user-role')) {
    await definirPapelUsuario(e.target.dataset.uid, e.target.value);
    toast('Papel do usuário atualizado!');
  } else if (e.target.classList.contains('tog-equipe-acesso')) {
    const permitido = e.target.checked;
    await definirAcessoEquipeEvento(state.orgEventoId, e.target.dataset.uid, permitido);
    toast(permitido ? 'Acesso à aba Organização liberado!' : 'Acesso revogado.');
    await recarregarDados();
  } else if (e.target.classList.contains('img-check')) {
    const out = document.getElementById(e.target.dataset.target || '');
    const thumb = document.getElementById(e.target.dataset.thumb || '');
    const file = e.target.files?.[0];
    if (!out) return;
    if (!file) { out.textContent = ''; out.className = 'upload-info'; return; }
    const maxMb = Number(e.target.dataset.maxmb) || 5;
    const sizeMb = file.size / (1024 * 1024);
    const sizeStr = sizeMb >= 1 ? `${sizeMb.toFixed(2)} MB` : `${Math.round(file.size / 1024)} KB`;
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = `${img.naturalWidth} × ${img.naturalHeight} px`;
      if (thumb) { thumb.style.backgroundImage = `url('${objUrl}')`; thumb.classList.add('on'); }
      const tooBig = sizeMb > maxMb;
      out.className = `upload-info ${tooBig ? 'warn' : ''}`;
      out.textContent = tooBig ? `${dims} · ${sizeStr} — ultrapassa ${maxMb} MB.` : `${dims} · ${sizeStr}`;
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      out.className = 'upload-info warn';
      out.textContent = `Arquivo inválido (${sizeStr}).`;
    };
    img.src = objUrl;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#modal').classList.contains('on')) closeModal();
});

/* --------------------------------------------------------------------------
   Inicialização
   -------------------------------------------------------------------------- */
observarSessao(async (user) => {
  state.user = user;
  if (user) {
    state.perfil = await sincronizarPerfilUsuario(user).catch(() => null);
    state.papel = await obterPapelUsuario(user.uid);
  } else {
    state.perfil = null; state.papel = 'participante';
  }
  await recarregarDados();
  sincronizarFilaOffline();
  const validar = new URLSearchParams(location.search).get('validar');
  if (validar) openValidarCertModal(validar);
});
