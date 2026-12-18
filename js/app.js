/**
 * ==========================================================================
 * HOLOC Eventos v2.0.2 — Aplicação Real (Firebase + Cloudinary + QR + PDF)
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
  alterarPapelCertificadoInscrito,
  emitirCertificadosEvento,
  validarCertificadoPublico,
  salvarSorteio,
  carregarUsuariosAdmin,
  definirPapelUsuario,
  observarInscricoesPortaria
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

const ICONS = Object.freeze({
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  coffee: '<path d="M17 8h1a4 4 0 1 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/>',
  dl: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  chk: '<path d="M20 6 9 17l-5-5"/>',
  cam: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/>'
});

const icon = (name) =>
  `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

const state = {
  user: null,
  perfil: null,
  papel: 'participante', // 'participante' | 'organizer' | 'super_admin'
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
  portariaMode: 'Entrada',
  portariaBusca: '',
  certPapel: 'participante',
  scannerInstance: null,
  countdownTimer: null,
  adminOwnerFilter: 'todos',
  adminStatusFilter: 'todos',
  adminBusca: ''
};

const OFFLINE_QUEUE_KEY = 'holoc_eventos_v2_pending_sync';
const OFFLINE_CACHE_KEY = 'holoc_eventos_v2_inscritos_cache_';

function toast(msg) {
  const el = document.createElement('div');
  el.className = 't fade';
  el.textContent = String(msg);
  $('#toast').append(el);
  setTimeout(() => el.remove(), 3400);
}

function flash(kind, texto) {
  const el = document.createElement('div');
  el.className = `flash ${kind}`;
  el.textContent = texto;
  document.body.append(el);
  setTimeout(() => el.remove(), 1700);
}

function getPendingQueue() {
  try {
    return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '[]');
  } catch {
    return [];
  }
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
      if (item.tipo === 'entrada') {
        await registrarCheckin(item.eventoId, item.uid, true);
      } else if (item.tipo === 'coffee') {
        await registrarCoffeeBreak(item.eventoId, item.uid, true);
      }
    } catch {
      restantes.push(item);
    }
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
  if (typeof state.orgUnsub === 'function') {
    state.orgUnsub();
    state.orgUnsub = null;
  }
}

function eventosPublicados() {
  return state.eventos.filter((e) => e.status === 'publicado' && !e.arquivado);
}

function eventosPendentes() {
  return state.eventos.filter((e) => e.status === 'pendente_aprovacao');
}

function eventosGerenciaveis() {
  if (state.papel === 'super_admin') return state.eventos;
  if (!state.user) return [];
  return state.eventos.filter((e) => e.ownerUid === state.user.uid && !e.arquivado);
}

function getEventoPorId(id) {
  return state.eventos.find((e) => e.id === id) || null;
}

function contarEventosDoMes() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  return state.eventos.filter((e) => {
    if (!e.criadoEm) return false;
    const dt = new Date(e.criadoEm);
    return dt.getFullYear() === y && dt.getMonth() === m;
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

function bgStyle(ev) {
  if (ev.bannerUrl) {
    const url = escapeHtml(otimizarUrlCloudinary(ev.bannerUrl, 1200));
    return `background-image:linear-gradient(135deg,rgba(10,15,28,.15),rgba(10,15,28,.35)),url('${url}');background-size:cover;background-position:center;`;
  }
  const hue = Math.abs([...String(ev.titulo || 'H')].reduce((a, c) => a + c.charCodeAt(0), 0)) % 360;
  return `--h:${hue}`;
}

function renderBadgeStatus(ev) {
  if (!ev.inscricoesAbertas) return 'Inscrições encerradas';
  if (ev.certificadosLiberados) return 'Certificados liberados';
  if (ev.temCoffeeBreak) return 'Gratuito • Coffee Break';
  return 'Gratuito • Certificado';
}

async function recarregarDados() {
  try {
    state.eventos = await carregarEventosTodos();
    if (state.user) {
      state.meusInscritos = await carregarMeusEventosInscritos(state.user.uid, state.eventos);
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
    console.error('[HOLOC v2]', err);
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
      try {
        localStorage.setItem(OFFLINE_CACHE_KEY + ev.id, JSON.stringify(lista));
      } catch {}
      if (state.tab === 'org' && (state.orgSub === 'por' || state.orgSub === 'sor')) {
        renderViewOnly();
      }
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

  const renderCard = (ev, i) => `
    <article class="card" style="--i:${i}" data-a="open" data-id="${escapeHtml(ev.id)}">
      <div class="img-wrap">
        <div class="img-bg" style="${bgStyle(ev)}"></div>
        <span class="tag">${escapeHtml(renderBadgeStatus(ev))}</span>
      </div>
      <div class="cbody">
        <small>${escapeHtml(formatarDataEventoCurta(ev.dataInicio))}</small>
        <h3>${escapeHtml(ev.titulo)}</h3>
        <p>${escapeHtml(ev.local || 'UFMA — São Luís, MA')}</p>
      </div>
    </article>
  `;

  const secao = (titulo, st) => {
    const lista = pubs.filter((e) => classificarStatusEvento(e) === st);
    if (!lista.length) return '';
    return `
      <div class="sec"><h2>${escapeHtml(titulo)}</h2><a href="#" data-a="all">Ver todos</a></div>
      <div class="grid">${lista.map(renderCard).join('')}</div>
    `;
  };

  if (!pubs.length && !state.q && state.cat === 'Todos') {
    return `
      <div class="panel fade" style="text-align:center;padding:48px 24px">
        <h2>Nenhum evento publicado ainda</h2>
        <p class="mut">Entre com sua conta Google e clique em <b>Criar evento</b> para cadastrar o primeiro evento oficial do HOLOC.</p>
        <div style="margin-top:8px">
          <button class="btn" type="button" data-a="create">Criar primeiro evento</button>
        </div>
      </div>
    `;
  }

  const corpo =
    secao('Inscrições abertas', 'aberto') +
    secao('Em breve', 'breve') +
    secao('Encerrados (Certificados)', 'encerrado');

  return `
    ${
      hero
        ? `
      <section class="hero fade" style="${bgStyle(hero)}">
        <span class="badge">${hero.destaque ? 'Em destaque' : escapeHtml(hero.categoria || 'Evento')}</span>
        <h1>${escapeHtml(hero.titulo)}</h1>
        <div class="row" style="justify-content:flex-start">
          <span>${icon('cal')} ${escapeHtml(formatarDataEventoCurta(hero.dataInicio))}</span>
          <span>${icon('pin')} ${escapeHtml(hero.local || 'UFMA')}</span>
        </div>
        <div>
          <button class="btn" type="button" data-a="open" data-id="${escapeHtml(hero.id)}">Ver detalhes / Inscrever-se</button>
        </div>
      </section>`
        : ''
    }
    <div class="pills">
      ${CATEGORIAS.map(
        (c) =>
          `<button type="button" class="pill ${c === state.cat ? 'on' : ''}" data-a="cat" data-c="${escapeHtml(c)}">${escapeHtml(c)}</button>`
      ).join('')}
    </div>
    ${corpo || '<p class="mut" style="padding:24px 0">Nenhum evento encontrado para esse filtro.</p>'}
  `;
}

function vPerfil() {
  if (!state.user) {
    return `
      <div class="panel fade">
        <h3>Entre com sua conta Google</h3>
        <p class="mut">Use de preferência seu e-mail institucional da UFMA (ou qualquer conta Google) para acessar seus ingressos e certificados.</p>
        <button class="btn" type="button" data-a="login">Entrar com Google</button>
      </div>
    `;
  }

  const u = state.perfil || {};
  const nome = u.nome || state.user.displayName || 'Participante';
  const email = state.user.email || '';
  const foto = state.user.photoURL || u.fotoUrl || '';
  const av = foto ? `<img src="${escapeHtml(foto)}" alt="">` : escapeHtml(nome[0].toUpperCase());

  const criados = state.eventos.filter((e) => e.ownerUid === state.user.uid);
  const certs = state.meusInscritos.filter(
    ({ evento, inscricao }) => evento.certificadosLiberados && inscricao.presente
  );

  return `
    <div class="fade stack">
      <div class="panel">
        <div class="row">
          <div class="row">
            <span class="av" style="width:54px;height:54px">${av}</span>
            <div>
              <h3>${escapeHtml(nome)}</h3>
              <span class="badge ${u.institucional ? 'in' : ''}">${escapeHtml(email)}${u.institucional ? ' · Institucional UFMA' : ''}</span>
            </div>
          </div>
          <div class="row">
            <button class="btn ghost sm" type="button" data-a="edit-perfil">Editar CPF / matrícula</button>
            <button class="btn ghost sm" type="button" data-a="logout">Sair</button>
          </div>
        </div>
      </div>

      <div class="cols">
        <div class="panel">
          <div class="row">
            <h3>Meus Eventos · Ingressos</h3>
            <button class="btn ghost sm" type="button" data-a="refresh">Atualizar</button>
          </div>
          ${
            state.meusInscritos
              .map(({ evento, inscricao }) => {
                const cbLiberado = evento.temCoffeeBreak && evento.coffeeBreakLiberado;
                const cbHtml = evento.temCoffeeBreak
                  ? `
                    <div class="row panel" style="padding:12px;background:var(--surface-elevated);margin-top:8px">
                      <div class="row" style="justify-content:flex-start">
                        <span class="cb-ic">${icon('coffee')}</span>
                        ${cbLiberado && !inscricao.coffeeRetirado ? '<span class="steam"><i></i><i></i><i></i></span>' : ''}
                        <div>
                          <b>Coffee Break</b><br>
                          <small>${
                            inscricao.coffeeRetirado
                              ? `Retirado às ${formatarHoraCurta(inscricao.coffeeRetiradoEm)}`
                              : cbLiberado
                              ? inscricao.presente
                                ? 'Liberado para retirada'
                                : 'Confirme presença na entrada primeiro'
                              : 'Aguardando liberação'
                          }</small>
                        </div>
                      </div>
                      ${
                        cbLiberado && inscricao.presente && !inscricao.coffeeRetirado
                          ? `<button class="btn em sm" type="button" data-a="cb-self" data-ev="${escapeHtml(evento.id)}">Confirmar retirada</button>`
                          : ''
                      }
                    </div>
                  `
                  : '';

                return `
                  <div class="ticket-card">
                    <b>${escapeHtml(evento.titulo)}</b>
                    <small>${escapeHtml(formatarDataEventoCurta(evento.dataInicio))} · ${escapeHtml(evento.local || 'UFMA')}</small>
                    <div class="qr" data-qr="${escapeHtml(inscricao.tokenQr || '')}"></div>
                    <small style="text-align:center">Código: <code>${escapeHtml(inscricao.tokenQr || '—')}</code></small>
                    <div class="status ${inscricao.presente ? 'g' : 'w'}">
                      ${
                        inscricao.presente
                          ? `Presença confirmada ✓ às ${formatarHoraCurta(inscricao.checkinEm)}`
                          : 'Aguardando entrada'
                      }
                    </div>
                    ${cbHtml}
                  </div>
                `;
              })
              .join('') || '<p class="mut">Você ainda não está inscrito em nenhum evento.</p>'
          }
        </div>

        <div class="stack">
          <div class="panel">
            <h3>Meus Certificados</h3>
            ${
              certs
                .map(({ evento, inscricao }) => `
                  <div class="li">
                    <span>${escapeHtml(evento.titulo)}<br><small>${escapeHtml(PAPEIS_CERT[inscricao.papelCertificado]?.label || 'Participante')}</small></span>
                    <button class="btn sm" type="button" data-a="dl-cert" data-ev="${escapeHtml(evento.id)}">${icon('dl')} Baixar PDF</button>
                  </div>
                `)
                .join('') || '<p class="mut">Nenhum certificado liberado ainda.</p>'
            }
          </div>

          <div class="panel">
            <h3>Meus Eventos Criados</h3>
            ${
              criados
                .map((ev) => {
                  const stMap = {
                    pendente_aprovacao: ['am', 'Aguardando aprovação do HOLOC'],
                    publicado: ['gr', 'Publicado'],
                    ajustes_solicitados: ['rd', 'Ajustes solicitados']
                  };
                  const [cls, lbl] = ev.arquivado ? ['arch', 'Arquivado'] : (stMap[ev.status] || ['', ev.status]);
                  return `
                    <div class="li">
                      <span>
                        ${escapeHtml(ev.titulo)}
                        ${ev.motivoAjuste ? `<br><small style="color:var(--danger)">Equipe: ${escapeHtml(ev.motivoAjuste)}</small>` : ''}
                      </span>
                      <span class="badge ${cls}">${lbl}</span>
                    </div>
                  `;
                })
                .join('') || '<p class="mut">Você ainda não enviou nenhum evento.</p>'
            }
          </div>
        </div>
      </div>
    </div>
  `;
}

function vOrg() {
  const ger = eventosGerenciaveis();
  if (!ger.length) {
    return `<div class="panel fade"><p class="mut">Você não possui eventos para organizar ainda.</p><button class="btn" type="button" data-a="create">Criar evento</button></div>`;
  }
  const ev = getEventoPorId(state.orgEventoId) || ger[0];
  state.orgEventoId = ev.id;
  const ins = state.orgInscritos || [];
  const presentes = ins.filter((p) => p.presente).length;
  const pct = ev.vagasMaximas > 0 ? Math.min(100, Math.round((ins.length / ev.vagasMaximas) * 100)) : 0;
  const pendentesOffline = getPendingQueue().length;

  const subBtn = (k, label) =>
    `<button type="button" class="${state.orgSub === k ? 'on' : ''}" data-a="org-sub" data-k="${k}">${label}</button>`;

  let corpo = '';
  if (state.orgSub === 'cfg') {
    corpo = `
      <form id="form-org-cfg" class="panel stack">
        <label class="lbl">Título<input name="titulo" required value="${escapeHtml(ev.titulo)}"></label>
        <div class="cols">
          <label class="lbl">Data e hora<input name="dataInicio" type="datetime-local" value="${escapeHtml(ev.dataInicio || '')}"></label>
          <label class="lbl">Vagas máximas (0 = ilimitado)<input name="vagasMaximas" type="number" min="0" value="${Number(ev.vagasMaximas) || 0}"></label>
        </div>
        <label class="lbl">Local<input name="local" value="${escapeHtml(ev.local || '')}"></label>
        <label class="lbl">Descrição<textarea name="descricao" rows="4">${escapeHtml(ev.descricao || '')}</textarea></label>
        <label class="lbl">Encerramento das inscrições (opcional — se vazio, usa a data do evento)<input name="inscricoesEncerramEm" type="datetime-local" value="${escapeHtml(ev.inscricoesEncerramEm || '')}"></label>
        <label class="lbl">Banner 16:9 (opcional, enviado ao Cloudinary)
          <div class="dropzone">
            <div class="dropzone-thumb" id="org-banner-thumb" style="${ev.bannerUrl ? `background-image:url('${escapeHtml(otimizarUrlCloudinary(ev.bannerUrl, 400))}')` : ''}">${ev.bannerUrl ? '' : '16:9'}</div>
            <div class="stack" style="gap:4px">
              <input id="org-banner-file" class="img-check" data-target="org-banner-info" data-thumb="org-banner-thumb" data-maxmb="5" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
              <span class="upload-hint">Recomendado: <b>1280 × 720 px</b> (16:9) · JPG, PNG ou WebP · Máx. <b>5 MB</b>.</span>
              <span id="org-banner-info" class="upload-preview-info"></span>
            </div>
          </div>
        </label>
        <label class="tog"><input name="inscricoesAbertas" type="checkbox" ${ev.inscricoesAbertas !== false ? 'checked' : ''}> Inscrições abertas</label>
        <label class="tog"><input name="temCoffeeBreak" type="checkbox" ${ev.temCoffeeBreak ? 'checked' : ''}> Este evento tem Coffee Break</label>
        <label class="tog"><input name="coffeeBreakLiberado" type="checkbox" ${ev.coffeeBreakLiberado ? 'checked' : ''}> Liberar retirada do Coffee Break agora</label>
        <button class="btn" type="submit">Salvar alterações</button>
        <div class="danger-zone">
          <h4>Encerrar ou remover evento</h4>
          <small class="mut"><b>Arquivar</b> tira o evento da vitrine e encerra seu acesso (a aba Organização some se este for seu último evento ativo), mas mantém o download dos certificados e o acesso do HOLOC. <b>Excluir</b> apaga permanentemente para todos.</small>
          <div class="row" style="justify-content:flex-start">
            <button class="btn ghost sm" type="button" data-a="toggle-arch" data-id="${escapeHtml(ev.id)}">${ev.arquivado ? 'Desarquivar evento' : 'Arquivar evento'}</button>
            <button class="btn rd sm" type="button" data-a="del-ev" data-id="${escapeHtml(ev.id)}">Excluir evento</button>
          </div>
        </div>
      </form>
    `;
  } else if (state.orgSub === 'por') {
    const busca = state.portariaBusca.trim().toLowerCase();
    const filtrados = ins.filter(
      (p) => !busca || `${p.nome || ''} ${p.email || ''} ${p.documento || ''} ${p.tokenQr || ''}`.toLowerCase().includes(busca)
    );
    corpo = `
      <div class="panel stack">
        <div class="row">
          <b>${ins.length}${ev.vagasMaximas > 0 ? ` / ${ev.vagasMaximas} vagas preenchidas` : ' inscritos'} · ${presentes} presentes</b>
          <span class="badge ${pendentesOffline ? 'am' : 'gr'}">Offline · ${pendentesOffline} pendente(s)</span>
        </div>
        ${ev.vagasMaximas > 0 ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
        <div class="row">
          <div class="row">
            ${['Entrada', 'Coffee Break']
              .map(
                (m) =>
                  `<button type="button" class="btn ${state.portariaMode === m ? '' : 'ghost'}" data-a="mode" data-m="${m}">Modo ${m}</button>`
              )
              .join('')}
          </div>
          <div class="row">
            <button class="btn em sm" type="button" data-a="open-qr">${icon('cam')} Ler QR (Câmera)</button>
            <button class="btn ghost sm" type="button" data-a="walkin">+ Cadastro na hora</button>
          </div>
        </div>
        <div id="qr-reader" style="max-width:340px;margin:auto"></div>
        <div class="role-help">
          <b>Como definir Monitores, Palestrantes e Organização:</b> use o seletor ao lado do nome de cada pessoa abaixo. Essa função vale <b>somente para este evento</b> e define qual modelo de certificado ela receberá.
        </div>
        <input id="portaria-busca" placeholder="Buscar por nome, e-mail, CPF/matrícula ou código QR..." value="${escapeHtml(state.portariaBusca)}">
        ${
          filtrados
            .map((p) => {
              const ok = state.portariaMode === 'Entrada' ? p.presente : p.coffeeRetirado;
              return `
                <div class="li">
                  <span>
                    <b>${escapeHtml(p.nome)}</b>
                    <br><small>${escapeHtml(p.documento || p.email || '')} · ${escapeHtml(PAPEIS_CERT[p.papelCertificado]?.label || 'Participante')}</small>
                  </span>
                  <div class="row">
                    <select class="sel-papel-cert" data-uid="${escapeHtml(p.uid || p.id)}" style="width:auto;padding:5px 8px;font-size:12px">
                      ${Object.entries(PAPEIS_CERT)
                        .map(([k, v]) => `<option value="${k}" ${(p.papelCertificado || 'participante') === k ? 'selected' : ''}>${v.label}</option>`)
                        .join('')}
                    </select>
                    <button type="button" class="btn sm ${ok ? 'ghost' : ''}" data-a="validar-uid" data-uid="${escapeHtml(p.uid || p.id)}">
                      ${ok ? 'Validado ✓' : state.portariaMode}
                    </button>
                  </div>
                </div>
              `;
            })
            .join('') || '<p class="mut">Nenhum inscrito encontrado.</p>'
        }
      </div>
    `;
  } else if (state.orgSub === 'sor') {
    corpo = `
      <div class="panel stack">
        <div class="stage" id="stage">Pronto para sortear (${presentes} presente(s))</div>
        <div class="row">
          <label class="tog"><input type="checkbox" id="sor-presentes" checked> Apenas presentes</label>
          <button class="btn am" type="button" data-a="draw">Realizar Sorteio</button>
        </div>
        <div class="hash" id="hash">${
          ev.sorteios?.length
            ? `Último sorteio SHA-256: ${escapeHtml(ev.sorteios[ev.sorteios.length - 1].sha256 || '')}`
            : 'SHA-256: aguardando sorteio...'
        }</div>
      </div>
    `;
  } else if (state.orgSub === 'cer') {
    const tipo = ev.tiposCertificado?.[state.certPapel] || { horas: PAPEIS_CERT[state.certPapel].horas, texto: TEXTO_CERT_PADRAO };
    const texto = tipo.texto || TEXTO_CERT_PADRAO;
    const previa = preencherTextoCertificado(texto, {
      nome: 'Maria Silva',
      documento: '12345678900',
      evento: ev.titulo,
      horas: tipo.horas,
      data: formatarDataExtenso(ev.dataInicio),
      local: ev.local || 'UFMA — São Luís, MA',
      funcao: PAPEIS_CERT[state.certPapel].label,
      atividade: 'Palestra Principal'
    });
    const faltando = ['nome', 'documento'].filter((p) => !texto.includes(`{${p}}`));

    corpo = `
      <div class="cols">
        <div class="panel stack">
          <div class="cols">
            <label class="lbl">Função do certificado
              <select id="cert-papel">
                ${Object.entries(PAPEIS_CERT)
                  .map(([k, v]) => {
                    const qtdPapel = ins.filter((p) => (p.papelCertificado || 'participante') === k).length;
                    return `<option value="${k}" ${k === state.certPapel ? 'selected' : ''}>${v.label} (${qtdPapel})</option>`;
                  })
                  .join('')}
              </select>
            </label>
            <label class="lbl">Carga horária (h)
              <input id="cert-horas" type="number" min="1" value="${Number(tipo.horas) || 4}">
            </label>
          </div>
          <textarea id="cert-texto" rows="6" maxlength="450">${escapeHtml(texto)}</textarea>
          <small class="mut" id="cert-cnt">${texto.length} / 450 caracteres</small>
          <div class="row" style="justify-content:flex-start">
            ${PLACEHOLDERS_CERT.map((p) => `<button type="button" class="pill" data-a="ph" data-p="${p}">{${p}}</button>`).join('')}
          </div>
          <div id="cert-warn">${faltando.map((p) => `<span class="badge am">⚠ Falta {${p}}</span>`).join(' ')}</div>
          <small class="mut">Você pode configurar um texto e carga horária diferentes para <b>cada função</b> — basta trocar no seletor acima e clicar em <b>Salvar modelo</b>. Para escolher quem recebe cada tipo, vá em <b>Inscritos &amp; Portaria</b>.</small>
          <label class="lbl">Assinatura (PNG transparente — upload Cloudinary)
            <div class="dropzone">
              <div class="dropzone-thumb sig" id="cert-sig-thumb" style="${ev.assinaturaUrl ? `background-image:url('${escapeHtml(ev.assinaturaUrl)}')` : ''}">${ev.assinaturaUrl ? '' : 'PNG'}</div>
              <div class="stack" style="gap:4px">
                <input id="cert-sig-file" class="img-check" data-target="cert-sig-info" data-thumb="cert-sig-thumb" data-maxmb="1" type="file" accept="image/png">
                <span class="upload-hint">Recomendado: <b>600 × 200 px</b> · PNG transparente · Máx. <b>1 MB</b>.</span>
                <span id="cert-sig-info" class="upload-preview-info"></span>
              </div>
            </div>
          </label>
          <div class="cols">
            <label class="lbl">Nome de quem assina<input id="cert-sig-nome" value="${escapeHtml(ev.signatarioNome || '')}"></label>
            <label class="lbl">Cargo<input id="cert-sig-cargo" value="${escapeHtml(ev.signatarioCargo || '')}"></label>
          </div>
          <div class="row">
            <button class="btn ghost sm" type="button" data-a="save-cert">Salvar modelo</button>
            <button class="btn ghost sm" type="button" data-a="test-pdf">Baixar PDF de Teste</button>
            <button class="btn em sm" type="button" data-a="emit-certs">Liberar Certificados</button>
          </div>
        </div>
        <div class="panel">
          <h3>Prévia A4 paisagem</h3>
          <div class="cert">
            <div>
              <div id="cert-prev">${escapeHtml(previa)}</div>
              <div class="cert-sig">${escapeHtml(ev.signatarioNome || 'Coordenação HOLOC')}<br><small>${escapeHtml(ev.signatarioCargo || 'HOLOC / UFMA')}</small></div>
            </div>
          </div>
        </div>
      </div>
    `;
  } else {
    corpo = `
      <div class="panel row">
        <button class="btn ghost" type="button" data-a="exp-csv">${icon('dl')} CSV</button>
        <button class="btn ghost" type="button" data-a="exp-json">${icon('dl')} JSON</button>
        <button class="btn" type="button" data-a="exp-pdf">${icon('dl')} Lista de Presença (PDF/A4)</button>
      </div>
    `;
  }

  return `
    <div class="fade">
      <select id="evsel" aria-label="Selecionar evento">
        ${ger.map((x) => `<option value="${escapeHtml(x.id)}" ${x.id === ev.id ? 'selected' : ''}>${escapeHtml(x.titulo)}</option>`).join('')}
      </select>
      <div class="sub">
        ${subBtn('cfg', 'Configurações')}
        ${subBtn('por', 'Inscritos & Portaria')}
        ${subBtn('sor', 'Sorteio')}
        ${subBtn('cer', 'Certificados')}
        ${subBtn('exp', 'Exportar')}
      </div>
      ${corpo}
    </div>
  `;
}

function vAdmin() {
  if (state.papel !== 'super_admin') {
    return `<div class="panel fade"><p class="mut">Acesso restrito ao time HOLOC (super_admin).</p></div>`;
  }
  const m = contarEventosDoMes();
  const pend = eventosPendentes();
  const barCls = m > 50 ? 'or' : m > 39 ? 'am' : '';
  const warn =
    m > 50
      ? '<span class="badge am">Acima de 50/mês — ainda funciona, mas vale acompanhar o consumo do plano grátis.</span>'
      : '<span class="badge gr">Saudável dentro da cota gratuita (recomendado até 50/mês).</span>';

  return `
    <div class="fade stack">
      <div class="panel">
        <div class="row"><h3>Medidor mensal de saúde</h3><b>${m} / 50 eventos neste mês</b></div>
        <div class="bar"><i class="${barCls}" style="width:${Math.min(100, m * 2)}%"></i></div>
        ${warn}
      </div>

      <div class="panel">
        <div class="row">
          <h3>Fila de aprovação</h3>
          ${pend.length ? `<span class="badge am">${pend.length} aguardando aprovação</span>` : ''}
        </div>
        ${
          pend
            .map(
              (ev) => `
              <div class="li">
                <span><b>${escapeHtml(ev.titulo)}</b><br><small>${escapeHtml(ev.ownerEmail || '')}</small></span>
                <div class="row">
                  <button class="btn ghost sm" type="button" data-a="open" data-id="${escapeHtml(ev.id)}">Prévia</button>
                  <button class="btn em sm" type="button" data-a="approve" data-id="${escapeHtml(ev.id)}">Aprovar</button>
                  <input placeholder="Motivo do ajuste" style="width:160px" id="mt-${escapeHtml(ev.id)}">
                  <button class="btn am sm" type="button" data-a="adjust" data-id="${escapeHtml(ev.id)}">Pedir ajuste</button>
                </div>
              </div>
            `
            )
            .join('') || '<small class="mut">Nenhum evento pendente de aprovação.</small>'
        }
      </div>

      <div class="panel" id="admin-eventos-panel">
        <h3>Todos os eventos (${state.eventos.length})</h3>
        <div class="filter-bar">
          <input id="admin-busca" placeholder="Buscar por título ou e-mail da criadora..." value="${escapeHtml(state.adminBusca)}">
          <select id="admin-owner-filter">
            <option value="todos">Todas as contas</option>
            ${[...new Map(state.eventos.filter((e) => e.ownerUid).map((e) => [e.ownerUid, e.ownerEmail || e.ownerUid])).entries()]
              .map(([uid, email]) => `<option value="${escapeHtml(uid)}" ${state.adminOwnerFilter === uid ? 'selected' : ''}>${escapeHtml(email)}</option>`)
              .join('')}
          </select>
          <select id="admin-status-filter">
            <option value="todos" ${state.adminStatusFilter === 'todos' ? 'selected' : ''}>Todos os status</option>
            <option value="publicado" ${state.adminStatusFilter === 'publicado' ? 'selected' : ''}>Publicados</option>
            <option value="pendente_aprovacao" ${state.adminStatusFilter === 'pendente_aprovacao' ? 'selected' : ''}>Pendentes</option>
            <option value="arquivado" ${state.adminStatusFilter === 'arquivado' ? 'selected' : ''}>Arquivados</option>
          </select>
        </div>
        ${(() => {
          const termo = state.adminBusca.trim().toLowerCase();
          const filtrados = state.eventos.filter((ev) => {
            const ownerOk = state.adminOwnerFilter === 'todos' || ev.ownerUid === state.adminOwnerFilter;
            const stOk =
              state.adminStatusFilter === 'todos' ||
              (state.adminStatusFilter === 'arquivado' ? Boolean(ev.arquivado) : (!ev.arquivado && ev.status === state.adminStatusFilter));
            const txtOk = !termo || `${ev.titulo || ''} ${ev.ownerEmail || ''}`.toLowerCase().includes(termo);
            return ownerOk && stOk && txtOk;
          });
          return filtrados
            .map(
              (ev) => `
              <div class="li">
                <span>
                  <b>${escapeHtml(ev.titulo)}</b> ${ev.arquivado ? '<span class="badge arch">Arquivado</span>' : ''}
                  <br><small>${escapeHtml(ev.ownerEmail || 'sem conta')} · ${escapeHtml(ev.status || 'publicado')}</small>
                </span>
                <div class="row">
                  <button class="btn ghost sm" type="button" data-a="toggle-dest" data-id="${escapeHtml(ev.id)}">${ev.destaque ? '★ Destaque' : 'Destacar'}</button>
                  <button class="btn ghost sm" type="button" data-a="toggle-arch" data-id="${escapeHtml(ev.id)}">${ev.arquivado ? 'Desarquivar' : 'Arquivar'}</button>
                  <button class="btn rd sm" type="button" data-a="del-ev" data-id="${escapeHtml(ev.id)}">Excluir</button>
                </div>
              </div>
            `
            )
            .join('') || '<small class="mut">Nenhum evento encontrado para este filtro.</small>';
        })()}
      </div>

      <div class="panel">
        <h3>Usuários e Papéis (${state.usuariosAdmin.length})</h3>
        ${
          state.usuariosAdmin
            .map(
              (u) => {
                const qtdCriados = state.eventos.filter((e) => e.ownerUid === u.uid).length;
                return `
              <div class="li">
                <span>
                  ${escapeHtml(u.nome)}
                  <br><small>${escapeHtml(u.email)} · ${qtdCriados} evento(s) criado(s)</small>
                </span>
                <div class="row">
                  ${qtdCriados > 0 ? `<button class="btn ghost sm" type="button" data-a="filter-owner" data-uid="${escapeHtml(u.uid)}">Ver eventos</button>` : ''}
                  <select class="sel-user-role" data-uid="${escapeHtml(u.uid)}" style="width:auto">
                    ${['participante', 'organizer', 'super_admin']
                      .map((r) => `<option value="${r}" ${u.papel === r ? 'selected' : ''}>${r}</option>`)
                      .join('')}
                  </select>
                </div>
              </div>
            `;
              }
            )
            .join('') || '<small class="mut">Nenhum usuário listado.</small>'
        }
      </div>
    </div>
  `;
}

function pintarQrCodes() {
  if (!window.QRCode) return;
  document.querySelectorAll('[data-qr]').forEach((box) => {
    const code = box.dataset.qr;
    if (!code || box.dataset.rendered === '1') return;
    box.dataset.rendered = '1';
    const canvas = document.createElement('canvas');
    window.QRCode.toCanvas(canvas, code, { width: 154, margin: 1 }, (err) => {
      if (!err) box.appendChild(canvas);
    });
  });
}

function renderViewOnly() {
  $('#view').innerHTML = { eventos: vEventos, perfil: vPerfil, org: vOrg, admin: vAdmin }[state.tab]();
  if (state.tab === 'perfil') pintarQrCodes();
}

function render() {
  const pendCount = eventosPendentes().length;
  const tabs = [['eventos', 'Eventos']];
  if (state.user) tabs.push(['perfil', 'Meu Perfil']);
  if (state.user && (state.papel === 'super_admin' || eventosGerenciaveis().length > 0)) {
    tabs.push(['org', 'Organização']);
  }
  if (state.user && state.papel === 'super_admin') {
    tabs.push(['admin', 'Gerenciamento']);
  }
  if (!tabs.some(([k]) => k === state.tab)) state.tab = 'eventos';

  $('#tabs').innerHTML =
    tabs
      .map(
        ([k, lbl]) =>
          `<button type="button" class="${k === state.tab ? 'on' : ''}" data-a="tab" data-t="${k}">${lbl}${
            k === 'admin' && pendCount ? ` <span class="badge am">${pendCount}</span>` : ''
          }</button>`
      )
      .join('') + '<i class="ind"></i>';

  const active = $('#tabs .on');
  const ind = $('#tabs .ind');
  if (active && ind) {
    ind.style.left = `${active.offsetLeft}px`;
    ind.style.width = `${active.offsetWidth}px`;
  }

  document.querySelectorAll('.bnav button[data-t]').forEach((b) => {
    b.classList.toggle('on', b.dataset.t === state.tab);
  });

  if (!state.user) {
    $('#auth').innerHTML = '<button class="btn" type="button" data-a="login">Entrar com Google</button>';
  } else {
    const nome = state.user.displayName || 'Perfil';
    const foto = state.user.photoURL
      ? `<img src="${escapeHtml(state.user.photoURL)}" alt="">`
      : escapeHtml(nome[0].toUpperCase());
    $('#auth').innerHTML = `<button class="me" type="button" data-a="tab" data-t="perfil"><span class="av">${foto}</span><span class="hide-s">${escapeHtml(nome)}</span></button>`;
  }

  $('#fcats').textContent = CATEGORIAS.slice(1).join(' · ');
  $('#app-version').textContent = APP_VERSION;
  renderViewOnly();
}

/* --------------------------------------------------------------------------
   Modais
   -------------------------------------------------------------------------- */
const closeBtnHtml = '<button type="button" class="modal-close" data-a="close-btn" aria-label="Fechar">×</button>';
const openModal = (html) => { $('#modal').innerHTML = html; $('#modal').classList.add('open'); };
function pararCountdown() {
  if (state.countdownTimer) {
    clearInterval(state.countdownTimer);
    state.countdownTimer = null;
  }
}

function formatarContagemRegressiva(alvoIso) {
  if (!alvoIso) return { ended: false, text: '' };
  const alvo = new Date(alvoIso).getTime();
  if (Number.isNaN(alvo)) return { ended: false, text: '' };
  const diff = alvo - Date.now();
  if (diff <= 0) return { ended: true, text: 'Encerrado' };
  const d = Math.floor(diff / 86400000);
  const h = Math.floor((diff % 86400000) / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    ended: false,
    text: `${d > 0 ? `${d}d ` : ''}${pad(h)}h ${pad(m)}m ${pad(s)}s`
  };
}

const closeModal = () => {
  pararCountdown();
  $('#modal').classList.remove('open');
};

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
  const encerradoTempo = cntInit.ended;
  const alvoMs = alvoCountdown ? new Date(alvoCountdown).getTime() : 0;
  const urgente = !encerradoTempo && alvoMs > 0 && (alvoMs - Date.now()) < 86400000;
  const fechado = ev.inscricoesAbertas === false || encerradoTempo;

  openModal(`
    <div class="mod">
      ${closeBtnHtml}
      <div class="hero" style="${bgStyle(ev)}">
        <span class="badge">${escapeHtml(renderBadgeStatus(ev))}</span>
        <h1>${escapeHtml(ev.titulo)}</h1>
      </div>
      <div class="mbody">
        <div class="stack">
          <h3>Sobre o evento</h3>
          <p style="white-space:pre-line">${escapeHtml(ev.descricao || 'Sem descrição adicional.')}</p>
        </div>
        <aside class="aside">
          <b>${escapeHtml(formatarDataEventoCurta(ev.dataInicio))}</b>
          <span class="mut" style="display:flex;gap:6px;align-items:center">${icon('pin')} ${escapeHtml(ev.local || 'UFMA — São Luís, MA')}</span>
          ${
            maxVagas > 0
              ? `<span class="badge ${esgotado ? 'rd' : vagasRestantes <= 5 ? 'am' : 'gr'}">${
                  esgotado ? 'Vagas esgotadas' : `${vagasRestantes} de ${maxVagas} vaga(s) restante(s)`
                }</span>`
              : `<span class="badge gr">Vagas ilimitadas${totalIns > 0 ? ` · ${totalIns} inscrito(s)` : ''}</span>`
          }
          ${
            alvoCountdown && cntInit.text
              ? `<div class="countdown-box ${cntInit.ended ? 'ended' : urgente ? 'urgent' : ''}" id="ev-countdown">
                  <small>${ev.inscricoesEncerramEm ? 'Inscrições encerram em' : 'Início em'}</small>
                  <strong id="ev-countdown-val">${escapeHtml(cntInit.text)}</strong>
                </div>`
              : ''
          }
          <button class="btn w" type="button" ${jaInscrito || fechado || esgotado ? 'disabled' : ''} data-a="inscrever" data-id="${escapeHtml(ev.id)}">
            ${
              jaInscrito
                ? 'Já inscrito ✓'
                : esgotado
                ? 'Vagas esgotadas'
                : fechado
                ? 'Inscrições encerradas'
                : 'Inscrever-se'
            }
          </button>
        </aside>
      </div>
    </div>
  `);

  if (alvoCountdown && !cntInit.ended) {
    state.countdownTimer = setInterval(() => {
      const valEl = $('#ev-countdown-val');
      const boxEl = $('#ev-countdown');
      if (!valEl || !$('#modal').classList.contains('open')) {
        return pararCountdown();
      }
      const c = formatarContagemRegressiva(alvoCountdown);
      valEl.textContent = c.text;
      if (c.ended) {
        if (boxEl) boxEl.classList.add('ended');
        pararCountdown();
      }
    }, 1000);
  }
}

function openCriarEventoModal() {
  openModal(`
    <form id="form-criar-ev" class="mod sm">
      ${closeBtnHtml}
      <h3>Criar evento</h3>
      <input name="titulo" required placeholder="Título do evento">
      <select name="categoria">${CATEGORIAS.slice(1, 6).map((c) => `<option>${c}</option>`).join('')}</select>
      <label class="lbl">Data e hora do evento<input name="dataInicio" type="datetime-local" required></label>
      <label class="lbl">Encerramento das inscrições (opcional — se vazio, usa a data do evento)<input name="inscricoesEncerramEm" type="datetime-local"></label>
      <input name="local" required placeholder="Local (ex.: Auditório Central · UFMA)">
      <label class="lbl">Vagas máximas (0 = ilimitado)<input name="vagasMaximas" type="number" min="0" value="0"></label>
      <textarea name="descricao" rows="3" placeholder="Descrição do evento"></textarea>
      <label class="lbl">Banner 16:9 (opcional, enviado ao Cloudinary)
        <div class="dropzone">
          <div class="dropzone-thumb" id="novo-banner-thumb">16:9</div>
          <div class="stack" style="gap:4px">
            <input id="novo-banner-file" class="img-check" data-target="novo-banner-info" data-thumb="novo-banner-thumb" data-maxmb="5" type="file" accept="image/jpeg,image/png,image/webp,image/gif">
            <span class="upload-hint">Recomendado: <b>1280 × 720 px</b> (16:9) · JPG, PNG ou WebP · Máx. <b>5 MB</b>.</span>
            <span id="novo-banner-info" class="upload-preview-info"></span>
          </div>
        </div>
      </label>
      <label class="tog"><input name="temCoffeeBreak" type="checkbox"> Este evento terá Coffee Break</label>
      <button class="btn" type="submit">${state.papel === 'super_admin' ? 'Publicar agora' : 'Enviar para aprovação do HOLOC'}</button>
    </form>
  `);
}

function openEditarPerfilModal() {
  const u = state.perfil || {};
  openModal(`
    <form id="form-edit-perfil" class="mod sm">
      ${closeBtnHtml}
      <h3>Meus dados</h3>
      <label class="lbl">Nome completo (sai no certificado)<input name="nome" required value="${escapeHtml(u.nome || state.user?.displayName || '')}"></label>
      <label class="lbl">CPF ou matrícula<input name="documento" required value="${escapeHtml(u.documento || '')}" placeholder="000.000.000-00 ou matrícula"></label>
      <label class="lbl">Vínculo / curso<input name="vinculo" value="${escapeHtml(u.vinculo || '')}" placeholder="Ex.: UFMA - Hotelaria"></label>
      <button class="btn" type="submit">Salvar perfil</button>
    </form>
  `);
}

function openWalkinModal() {
  openModal(`
    <form id="form-walkin" class="mod sm">
      ${closeBtnHtml}
      <h3>Cadastro rápido na portaria</h3>
      <input name="nome" required placeholder="Nome completo">
      <input name="email" type="email" placeholder="E-mail (opcional)">
      <input name="documento" placeholder="CPF ou matrícula">
      <button class="btn em" type="submit">Cadastrar e marcar presença</button>
    </form>
  `);
}

function openValidarCertModal(codigoInicial = '') {
  openModal(`
    <div class="mod sm">
      ${closeBtnHtml}
      <h3>Validar certificado</h3>
      <input id="cc" value="${escapeHtml(codigoInicial)}" placeholder="Código (ex.: HOL-2026-XXXXXXXX)">
      <button class="btn" type="button" data-a="chk-cert">Validar</button>
      <div id="cr"></div>
    </div>
  `);
  if (codigoInicial) ACTIONS['chk-cert']();
}

function openLgpdModal() {
  openModal(`
    <div class="mod sm">
      ${closeBtnHtml}
      <h3>Privacidade e LGPD</h3>
      <p class="mut">Seus dados do Login Google (nome, e-mail e foto) e CPF/matrícula são utilizados exclusivamente para credenciamento, controle de presença, Coffee Break e emissão/validação pública de certificados do HOLOC / UFMA.</p>
      <button class="btn ghost" type="button" data-a="close-btn">Fechar</button>
    </div>
  `);
}

/* --------------------------------------------------------------------------
   Ações
   -------------------------------------------------------------------------- */
const ACTIONS = {
  tab: (d) => {
    pararScanner();
    state.tab = d.t;
    assinarPortariaSeNecessario();
    render();
  },
  'org-sub': (d) => {
    pararScanner();
    state.orgSub = d.k;
    renderViewOnly();
  },
  cat: (d) => { state.cat = d.c; renderViewOnly(); },
  all: () => { state.cat = 'Todos'; state.q = ''; $('#q').value = ''; renderViewOnly(); },
  open: (d) => openEventoModal(d.id),
  close: (_, e) => { if (e.target.id === 'modal') closeModal(); },
  'close-btn': closeModal,
  focus: () => { state.tab = 'eventos'; render(); $('#q').focus(); },
  create: () => (!state.user ? toast('Entre com Google para criar um evento.') : openCriarEventoModal()),
  'edit-perfil': openEditarPerfilModal,
  walkin: openWalkinModal,
  valid: () => openValidarCertModal(''),
  lgpd: openLgpdModal,
  refresh: () => recarregarDados().then(() => toast('Atualizado!')),
  login: async () => {
    try {
      const { user, perfil } = await loginComGoogle();
      state.user = user;
      state.perfil = perfil;
      state.papel = await obterPapelUsuario(user.uid);
      toast(`Bem-vindo(a), ${user.displayName || 'participante'}!`);
      await recarregarDados();
    } catch (err) {
      console.error(err);
      toast(`Não foi possível entrar com Google (${err?.code || 'erro'}).`);
    }
  },
  logout: async () => {
    pararScanner();
    pararListenerPortaria();
    await sairDaConta();
    state.user = null;
    state.perfil = null;
    state.papel = 'participante';
    state.tab = 'eventos';
    render();
  },
  inscrever: async (d) => {
    if (!state.user) return toast('Entre com Google para se inscrever.');
    try {
      const res = await inscreverNoEvento(d.id, state.user, state.perfil);
      toast(res.status === 'already' ? 'Você já está inscrito neste evento!' : 'Inscrição confirmada! Veja seu QR Code em Meu Perfil.');
      closeModal();
      await recarregarDados();
    } catch (err) {
      toast(err?.message || 'Erro ao realizar inscrição.');
    }
  },
  'cb-self': async (d) => {
    if (!state.user) return;
    try {
      await registrarCoffeeBreak(d.ev, state.user.uid, true);
      toast('Coffee Break confirmado!');
      await recarregarDados();
    } catch {
      toast('Não foi possível confirmar a retirada agora.');
    }
  },
  mode: (d) => { state.portariaMode = d.m; renderViewOnly(); },
  'validar-uid': async (d) => {
    const p = state.orgInscritos.find((x) => (x.uid || x.id) === d.uid);
    if (!p) return flash('r', '✕ Ingresso não encontrado');
    if (state.portariaMode === 'Entrada') {
      if (p.presente) return flash('y', `⚠ Já entrou às ${formatarHoraCurta(p.checkinEm)}`);
      if (!navigator.onLine) {
        const q = getPendingQueue();
        q.push({ tipo: 'entrada', eventoId: state.orgEventoId, uid: p.uid || p.id });
        savePendingQueue(q);
        p.presente = true;
        flash('g', `✓ Entrada salva offline (${p.nome})`);
        return renderViewOnly();
      }
      await registrarCheckin(state.orgEventoId, p.uid || p.id, true);
      flash('g', `✓ Entrada liberada: ${p.nome}`);
    } else {
      if (!p.presente) return flash('y', '⚠ Confirme a entrada antes');
      if (p.coffeeRetirado) return flash('y', `⚠ Já retirou às ${formatarHoraCurta(p.coffeeRetiradoEm)}`);
      if (!navigator.onLine) {
        const q = getPendingQueue();
        q.push({ tipo: 'coffee', eventoId: state.orgEventoId, uid: p.uid || p.id });
        savePendingQueue(q);
        p.coffeeRetirado = true;
        flash('g', `✓ Coffee salvo offline (${p.nome})`);
        return renderViewOnly();
      }
      await registrarCoffeeBreak(state.orgEventoId, p.uid || p.id, true);
      flash('g', `✓ Coffee liberado: ${p.nome}`);
    }
  },
  'open-qr': () => {
    if (!window.Html5Qrcode) return toast('Leitor QR carregando, tente novamente.');
    const target = $('#qr-reader');
    if (!target) return;
    if (state.scannerInstance) return pararScanner();
    const scanner = new window.Html5Qrcode('qr-reader');
    state.scannerInstance = scanner;
    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          const hit = state.orgInscritos.find((p) => p.tokenQr === decodedText.trim());
          if (!hit) return flash('r', '✕ QR inválido neste evento');
          ACTIONS['validar-uid']({ uid: hit.uid || hit.id });
        },
        () => {}
      )
      .catch(() => {
        pararScanner();
        toast('Não foi possível abrir a câmera. Verifique a permissão do navegador.');
      });
  },
  draw: async () => {
    const apenasPres = $('#sor-presentes')?.checked !== false;
    const pool = state.orgInscritos.filter((p) => !apenasPres || p.presente);
    const stage = $('#stage');
    if (!pool.length) return toast('Nenhum participante elegível para o sorteio.');
    const idx = sortearIndiceSeguro(pool.length);
    const vencedor = pool[idx];
    let n = 0;
    let delay = 50;
    const step = async () => {
      stage.textContent = pool[n % pool.length].nome;
      n += 1;
      if (delay < 380) {
        delay *= 1.18;
        setTimeout(step, delay);
      } else {
        stage.textContent = `🏆 ${vencedor.nome}`;
        stage.style.color = 'var(--accent)';
        const ts = new Date().toISOString();
        const sha256 = await calcularSha256(JSON.stringify({ eventoId: state.orgEventoId, vencedor: vencedor.nome, ts, total: pool.length }));
        await salvarSorteio(state.orgEventoId, { vencedorNome: vencedor.nome, vencedorUid: vencedor.uid || vencedor.id, total: pool.length, ts, sha256 });
        const hEl = $('#hash');
        if (hEl) hEl.textContent = `SHA-256: ${sha256}`;
      }
    };
    stage.style.color = '';
    step();
  },
  ph: (d) => {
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
    const file = $('#cert-sig-file')?.files?.[0];
    if (file) {
      toast('Enviando assinatura...');
      const up = await uploadImagemCloudinary(file);
      assinaturaUrl = up.secureUrl;
    }
    const texto = $('#cert-texto')?.value || TEXTO_CERT_PADRAO;
    const horas = Number($('#cert-horas')?.value) || 4;
    await atualizarTipoCertificado(ev.id, state.certPapel, { ativo: true, horas, texto });
    await atualizarInfoEvento(ev.id, {
      assinaturaUrl,
      signatarioNome: $('#cert-sig-nome')?.value || '',
      signatarioCargo: $('#cert-sig-cargo')?.value || ''
    });
    toast('Modelo de certificado salvo!');
    await recarregarDados();
  },
  'test-pdf': async () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (!ev) return;
    const texto = $('#cert-texto')?.value || TEXTO_CERT_PADRAO;
    const horas = Number($('#cert-horas')?.value) || 4;
    await gerarPdfCertificado({
      textoFinal: preencherTextoCertificado(texto, {
        nome: 'Maria Silva',
        documento: '12345678900',
        evento: ev.titulo,
        horas,
        data: formatarDataExtenso(ev.dataInicio),
        local: ev.local || 'UFMA — São Luís, MA',
        funcao: PAPEIS_CERT[state.certPapel].label
      }),
      signatarioNome: $('#cert-sig-nome')?.value || ev.signatarioNome,
      signatarioCargo: $('#cert-sig-cargo')?.value || ev.signatarioCargo,
      assinaturaUrl: ev.assinaturaUrl,
      codigoValidacao: 'TESTE-PREVIA'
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
        nome: inscricao.nome,
        documento: inscricao.documento || state.perfil?.documento || '',
        evento: evento.titulo,
        horas: tipo.horas || 4,
        data: formatarDataExtenso(evento.dataInicio),
        local: evento.local || 'UFMA — São Luís, MA',
        funcao: PAPEIS_CERT[papelKey]?.label || 'Participante'
      }),
      signatarioNome: evento.signatarioNome,
      signatarioCargo: evento.signatarioCargo,
      assinaturaUrl: evento.assinaturaUrl,
      codigoValidacao: inscricao.codigoCertificado || 'HOL-VALIDACAO'
    });
  },
  'exp-csv': () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (ev) exportarInscritosCSV(ev, state.orgInscritos);
  },
  'exp-json': () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (ev) baixarArquivoTexto(`evento-${ev.id}.json`, JSON.stringify({ evento: ev, inscritos: state.orgInscritos }, null, 2), 'application/json');
  },
  'exp-pdf': async () => {
    const ev = getEventoPorId(state.orgEventoId);
    if (ev) await gerarPdfListaPresenca(ev, state.orgInscritos);
  },
  approve: async (d) => {
    await atualizarInfoEvento(d.id, { status: 'publicado', motivoAjuste: null });
    toast('Evento aprovado e publicado!');
    await recarregarDados();
  },
  adjust: async (d) => {
    const motivo = ($(`#mt-${d.id}`)?.value || '').trim();
    if (!motivo) return toast('Informe o motivo do ajuste.');
    await atualizarInfoEvento(d.id, { status: 'ajustes_solicitados', motivoAjuste: motivo });
    toast('Ajustes solicitados ao criador.');
    await recarregarDados();
  },
  'toggle-dest': async (d) => {
    const ev = getEventoPorId(d.id);
    if (!ev) return;
    await atualizarInfoEvento(d.id, { destaque: !ev.destaque });
    await recarregarDados();
  },
  'toggle-arch': async (d) => {
    const ev = getEventoPorId(d.id);
    if (!ev) return;
    const novoEstado = !ev.arquivado;
    const msg = novoEstado
      ? 'Arquivar este evento? Ele sairá da vitrine pública (certificados continuam no perfil).'
      : 'Desarquivar este evento para voltar a exibi-lo?';
    if (!window.confirm(msg)) return;
    await atualizarInfoEvento(d.id, { arquivado: novoEstado, ...(novoEstado ? { inscricoesAbertas: false } : {}) });
    toast(novoEstado ? 'Evento arquivado.' : 'Evento desarquivado!');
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
      ? `<div class="panel fade" style="background:var(--surface-input)"><span class="seal-ok">✓ Certificado Autêntico</span><p><b>${escapeHtml(cert.nome)}</b><br>${escapeHtml(cert.eventoTitulo)}<br><small>${escapeHtml(cert.funcao)} · ${escapeHtml(cert.horas)}h</small></p></div>`
      : '<span class="badge rd fade">✕ Código não encontrado</span>';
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
      if (file) {
        toast('Enviando banner...');
        const up = await uploadImagemCloudinary(file);
        bannerUrl = up.secureUrl;
      }
      await criarNovoEvento(
        {
          titulo: fd.get('titulo'),
          categoria: fd.get('categoria'),
          dataInicio: fd.get('dataInicio'),
          inscricoesEncerramEm: fd.get('inscricoesEncerramEm'),
          local: fd.get('local'),
          vagasMaximas: fd.get('vagasMaximas'),
          descricao: fd.get('descricao'),
          temCoffeeBreak: Boolean(fd.get('temCoffeeBreak')),
          bannerUrl
        },
        state.user,
        state.papel
      );
      closeModal();
      toast(state.papel === 'super_admin' ? 'Evento publicado!' : 'Enviado para aprovação do HOLOC!');
      await recarregarDados();
    } else if (f.id === 'form-edit-perfil') {
      const fd = new FormData(f);
      await salvarDadosPerfil(state.user.uid, {
        nome: fd.get('nome'),
        documento: fd.get('documento'),
        vinculo: fd.get('vinculo')
      });
      state.perfil = await sincronizarPerfilUsuario(state.user);
      closeModal();
      toast('Perfil salvo!');
      render();
    } else if (f.id === 'form-org-cfg') {
      const fd = new FormData(f);
      const ev = getEventoPorId(state.orgEventoId);
      let bannerUrl = ev?.bannerUrl || '';
      const file = $('#org-banner-file')?.files?.[0];
      if (file) {
        toast('Enviando banner...');
        const up = await uploadImagemCloudinary(file);
        bannerUrl = up.secureUrl;
      }
      await atualizarInfoEvento(state.orgEventoId, {
        titulo: fd.get('titulo'),
        dataInicio: fd.get('dataInicio'),
        inscricoesEncerramEm: fd.get('inscricoesEncerramEm') || '',
        vagasMaximas: Number(fd.get('vagasMaximas')) || 0,
        local: fd.get('local'),
        descricao: fd.get('descricao'),
        bannerUrl,
        inscricoesAbertas: Boolean(fd.get('inscricoesAbertas')),
        temCoffeeBreak: Boolean(fd.get('temCoffeeBreak')),
        coffeeBreakLiberado: Boolean(fd.get('coffeeBreakLiberado'))
      });
      toast('Configurações salvas!');
      await recarregarDados();
    } else if (f.id === 'form-walkin') {
      const fd = new FormData(f);
      await cadastrarNaPortaria(state.orgEventoId, {
        nome: fd.get('nome'),
        email: fd.get('email'),
        documento: fd.get('documento')
      });
      closeModal();
      flash('g', '✓ Presença registrada na portaria!');
    }
  } catch (err) {
    toast(err?.message || 'Erro ao salvar.');
  }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'q') {
    state.q = e.target.value;
    state.tab = 'eventos';
    renderViewOnly();
  } else if (e.target.id === 'portaria-busca') {
    state.portariaBusca = e.target.value;
    renderViewOnly();
    const inp = $('#portaria-busca');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'admin-busca') {
    state.adminBusca = e.target.value;
    renderViewOnly();
    const inp = $('#admin-busca');
    if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
  } else if (e.target.id === 'cert-texto') {
    const ev = getEventoPorId(state.orgEventoId);
    const val = e.target.value;
    if ($('#cert-cnt')) $('#cert-cnt').textContent = `${val.length} / 450 caracteres`;
    if ($('#cert-warn')) {
      $('#cert-warn').innerHTML = ['nome', 'documento']
        .filter((p) => !val.includes(`{${p}}`))
        .map((p) => `<span class="badge am">⚠ Falta {${p}}</span>`)
        .join(' ');
    }
    if ($('#cert-prev') && ev) {
      $('#cert-prev').textContent = preencherTextoCertificado(val, {
        nome: 'Maria Silva',
        documento: '12345678900',
        evento: ev.titulo,
        horas: Number($('#cert-horas')?.value) || 4,
        data: formatarDataExtenso(ev.dataInicio),
        local: ev.local || 'UFMA — São Luís, MA',
        funcao: PAPEIS_CERT[state.certPapel].label
      });
    }
  }
});

document.addEventListener('change', async (e) => {
  if (e.target.id === 'evsel') {
    state.orgEventoId = e.target.value;
    assinarPortariaSeNecessario();
    renderViewOnly();
  } else if (e.target.id === 'cert-papel') {
    state.certPapel = e.target.value;
    renderViewOnly();
  } else if (e.target.classList.contains('sel-papel-cert')) {
    await alterarPapelCertificadoInscrito(state.orgEventoId, e.target.dataset.uid, e.target.value);
    toast('Função atualizada!');
  } else if (e.target.id === 'admin-owner-filter') {
    state.adminOwnerFilter = e.target.value;
    renderViewOnly();
  } else if (e.target.id === 'admin-status-filter') {
    state.adminStatusFilter = e.target.value;
    renderViewOnly();
  } else if (e.target.classList.contains('sel-user-role')) {
    await definirPapelUsuario(e.target.dataset.uid, e.target.value);
    toast('Papel do usuário atualizado!');
  } else if (e.target.classList.contains('img-check')) {
    const out = document.getElementById(e.target.dataset.target || '');
    const thumb = document.getElementById(e.target.dataset.thumb || '');
    const file = e.target.files?.[0];
    if (!out) return;
    if (!file) {
      out.textContent = '';
      out.className = 'upload-preview-info';
      return;
    }
    const maxMb = Number(e.target.dataset.maxmb) || 5;
    const sizeMb = file.size / (1024 * 1024);
    const sizeStr = sizeMb >= 1 ? `${sizeMb.toFixed(2)} MB` : `${Math.round(file.size / 1024)} KB`;
    const objUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims = `${img.naturalWidth} × ${img.naturalHeight} px`;
      if (thumb) {
        thumb.style.backgroundImage = `url('${objUrl}')`;
        thumb.textContent = '';
      }
      const tooBig = sizeMb > maxMb;
      out.className = `upload-preview-info ${tooBig ? 'warn' : ''}`;
      out.textContent = tooBig
        ? `⚠ ${dims} · ${sizeStr} — ultrapassa o limite de ${maxMb} MB.`
        : `✓ ${dims} · ${sizeStr}`;
    };
    img.onerror = () => {
      URL.revokeObjectURL(objUrl);
      out.className = 'upload-preview-info warn';
      out.textContent = `⚠ Arquivo inválido ou formato não suportado (${sizeStr}).`;
    };
    img.src = objUrl;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#modal').classList.contains('open')) closeModal();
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
    state.perfil = null;
    state.papel = 'participante';
  }
  await recarregarDados();
  sincronizarFilaOffline();

  const params = new URLSearchParams(location.search);
  const validar = params.get('validar');
  if (validar) openValidarCertModal(validar);
});
