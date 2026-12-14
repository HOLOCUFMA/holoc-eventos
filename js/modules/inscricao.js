/**
 * ==========================================================================
 * HOLOC Eventos — Módulo Público de Inscrição, Cronômetro e Consulta
 * Arquivo: js/modules/inscricao.js
 * ==========================================================================
 */

import { CLOUDINARY_CONFIG } from '../config/cloudinary-config.js';
import {
  cadastrarParticipante,
  consultarInscricaoPublica
} from '../services/firebase-service.js';
import {
  formatarNomeProprio,
  normalizarEmail,
  validarEmail,
  normalizarDocumento,
  formatarDocumentoExibicao
} from '../services/import-export-service.js';

const SVG_ICONS = Object.freeze({
  calendar:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>',
  mapPin:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>',
  checkCircle:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
  xCircle:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><line x1="15" y1="9" x2="9" y2="15"></line><line x1="9" y1="9" x2="15" y2="15"></line></svg>',
  clock:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
  award:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="7"></circle><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"></polyline></svg>'
});

let state = {
  eventoInfo: {
    nome: 'Evento HOLOC / UFMA',
    descricao: 'Credenciamento oficial e sorteio auditável.',
    data: '',
    local: '',
    bannerUrl: CLOUDINARY_CONFIG.fallbackImage,
    inscricoesAbertas: true,
    inscricaoInicio: '',
    inscricaoFim: '',
    vagasMaximas: 0,
    totalInscritos: 0
  },
  contagemPublicaLive: null,
  incrementoLocal: 0,
  countdownTimerId: null,
  ultimoEstadoFormAberto: null,
  showToast: null
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatarDataEvento(dataStr) {
  if (!dataStr) return 'Data a definir';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
    const [ano, mes, dia] = dataStr.split('-');
    return `${dia}/${mes}/${ano}`;
  }
  return dataStr;
}

function parseLocalDateTime(str) {
  if (!str || typeof str !== 'string') return null;
  const match = str.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) {
    const parsed = new Date(str);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const [, y, m, d, hh, mm, ss = '0'] = match;
  const dt = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss), 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function formatarDataHoraBR(dateObj) {
  if (!(dateObj instanceof Date) || Number.isNaN(dateObj.getTime())) return '';
  const dia = String(dateObj.getDate()).padStart(2, '0');
  const mes = String(dateObj.getMonth() + 1).padStart(2, '0');
  const ano = dateObj.getFullYear();
  const hora = String(dateObj.getHours()).padStart(2, '0');
  const min = String(dateObj.getMinutes()).padStart(2, '0');
  return `${dia}/${mes}/${ano} às ${hora}:${min}`;
}

function notify(message, type = 'info') {
  if (typeof state.showToast === 'function') {
    state.showToast(message, type);
  }
}

function obterTotalInscritosAtual() {
  if (typeof state.contagemPublicaLive === 'number') {
    return Math.max(0, state.contagemPublicaLive);
  }
  const baseInfo = Math.max(0, Number(state.eventoInfo.totalInscritos) || 0);
  return baseInfo + state.incrementoLocal;
}

/**
 * Avalia em tempo real o estado das inscrições considerando:
 * 1) Chave geral manual (inscricoesAbertas)
 * 2) Limite de vagas máximas (vagasMaximas)
 * 3) Data/hora de abertura (inscricaoInicio)
 * 4) Data/hora de encerramento (inscricaoFim)
 */
function avaliarStatusInscricoes(agora = new Date()) {
  const chaveManualAberta = state.eventoInfo.inscricoesAbertas !== false;
  const inicioDate = parseLocalDateTime(state.eventoInfo.inscricaoInicio);
  const fimDate = parseLocalDateTime(state.eventoInfo.inscricaoFim);
  const vagasMax = Math.max(0, Number(state.eventoInfo.vagasMaximas) || 0);
  const inscritosAtual = obterTotalInscritosAtual();
  const vagasEsgotadas = vagasMax > 0 && inscritosAtual >= vagasMax;
  const vagasRestantes = vagasMax > 0 ? Math.max(0, vagasMax - inscritosAtual) : null;

  if (!chaveManualAberta) {
    return {
      abertas: false,
      motivo: 'manual',
      badgeClass: 'badge-danger',
      badgeHtml: `${SVG_ICONS.xCircle}<span>Inscrições Encerradas</span>`,
      alertHtml:
        '<strong>Inscrições encerradas:</strong> O cadastro online para este evento foi fechado pela organização.',
      countdown: null
    };
  }

  if (vagasEsgotadas) {
    return {
      abertas: false,
      motivo: 'lotado',
      badgeClass: 'badge-danger',
      badgeHtml: `${SVG_ICONS.xCircle}<span>Vagas Esgotadas</span>`,
      alertHtml: `<strong>Vagas esgotadas:</strong> Todas as ${vagasMax} vagas disponíveis para este evento já foram preenchidas.`,
      countdown: null
    };
  }

  if (inicioDate && agora.getTime() < inicioDate.getTime()) {
    return {
      abertas: false,
      motivo: 'aguardando_abertura',
      badgeClass: 'badge-warning',
      badgeHtml: `${SVG_ICONS.clock}<span>Inscrições em Breve</span>`,
      alertHtml: `<strong>Inscrições ainda não abertas:</strong> O formulário será liberado automaticamente em <strong>${escapeHtml(
        formatarDataHoraBR(inicioDate)
      )}</strong>.`,
      countdown: {
        label: 'Inscrições iniciam em',
        targetDate: inicioDate
      }
    };
  }

  if (fimDate && agora.getTime() >= fimDate.getTime()) {
    return {
      abertas: false,
      motivo: 'prazo_encerrado',
      badgeClass: 'badge-danger',
      badgeHtml: `${SVG_ICONS.xCircle}<span>Inscrições Encerradas</span>`,
      alertHtml: `<strong>Prazo encerrado:</strong> O período de inscrições foi encerrado automaticamente em <strong>${escapeHtml(
        formatarDataHoraBR(fimDate)
      )}</strong>.`,
      countdown: null
    };
  }

  const textoVagas =
    vagasMax > 0
      ? `Inscrições Abertas (${vagasRestantes} vaga${vagasRestantes === 1 ? '' : 's'})`
      : 'Inscrições Abertas';

  return {
    abertas: true,
    motivo: 'abertas',
    badgeClass: 'badge-success',
    badgeHtml: `${SVG_ICONS.checkCircle}<span>${escapeHtml(textoVagas)}</span>`,
    alertHtml: '',
    countdown:
      fimDate && agora.getTime() < fimDate.getTime()
        ? {
            label: 'Inscrições encerram em',
            targetDate: fimDate
          }
        : null
  };
}

/**
 * Atualiza o mini-relógio regressivo do cabeçalho e o bloqueio automático do formulário
 */
function sincronizarRelogioEStatus(forcarFormControls = false) {
  const agora = new Date();
  const status = avaliarStatusInscricoes(agora);

  const countdownBox = document.getElementById('header-countdown-box');
  const countdownLabel = document.getElementById('header-countdown-label');
  const daysEl = document.getElementById('cd-days');
  const hoursEl = document.getElementById('cd-hours');
  const minutesEl = document.getElementById('cd-minutes');
  const secondsEl = document.getElementById('cd-seconds');

  if (countdownBox) {
    if (!status.countdown) {
      countdownBox.classList.add('hidden');
    } else {
      countdownBox.classList.remove('hidden');
      if (countdownLabel) {
        countdownLabel.textContent = status.countdown.label;
      }

      const diffMs = Math.max(0, status.countdown.targetDate.getTime() - agora.getTime());
      const totalSegundos = Math.floor(diffMs / 1000);
      const dias = Math.floor(totalSegundos / 86400);
      const horas = Math.floor((totalSegundos % 86400) / 3600);
      const minutos = Math.floor((totalSegundos % 3600) / 60);
      const segundos = totalSegundos % 60;

      if (daysEl) daysEl.textContent = String(dias).padStart(2, '0');
      if (hoursEl) hoursEl.textContent = String(horas).padStart(2, '0');
      if (minutesEl) minutesEl.textContent = String(minutos).padStart(2, '0');
      if (secondsEl) secondsEl.textContent = String(segundos).padStart(2, '0');
    }
  }

  const statusEl = document.getElementById('hero-event-status');
  if (statusEl) {
    statusEl.innerHTML = status.badgeHtml;
    statusEl.className = `badge ${status.badgeClass}`;
  }

  const closedAlertEl = document.getElementById('inscricao-closed-alert');
  const closedTextEl = document.getElementById('inscricao-closed-text');
  if (closedAlertEl) {
    closedAlertEl.classList.toggle('hidden', status.abertas);
    if (!status.abertas) {
      if (closedTextEl) {
        closedTextEl.innerHTML = status.alertHtml;
      } else {
        closedAlertEl.innerHTML = status.alertHtml;
      }
    }
  }

  const mudouEstado = state.ultimoEstadoFormAberto !== status.abertas;
  if (forcarFormControls || mudouEstado) {
    state.ultimoEstadoFormAberto = status.abertas;
    const formEl = document.getElementById('form-inscricao');
    if (formEl) {
      const controls = formEl.querySelectorAll('input, button');
      controls.forEach((ctrl) => {
        if (ctrl.dataset.allowClosed === 'true') return;
        ctrl.disabled = !status.abertas;
      });
    }
  }

  return status;
}

function iniciarTimerCronometro() {
  if (state.countdownTimerId) {
    clearInterval(state.countdownTimerId);
  }
  state.countdownTimerId = setInterval(() => {
    sincronizarRelogioEStatus(false);
  }, 1000);
}

/**
 * Atualiza a contagem pública de inscritos (usada para cálculo de vagas disponíveis)
 */
export function updateInscricaoContagemPublica(total) {
  state.contagemPublicaLive = Math.max(0, Number(total) || 0);
  state.incrementoLocal = 0;
  sincronizarRelogioEStatus(true);
}

/**
 * Atualiza o cartão de destaque e a arte ampliada do evento ativo na aba Inscrição
 */
export function updateInscricaoEventoInfo(info) {
  state.eventoInfo = {
    ...state.eventoInfo,
    ...(info || {})
  };
  state.incrementoLocal = 0;

  const titleEl = document.getElementById('hero-event-title');
  const descEl = document.getElementById('hero-event-desc');
  const dateEl = document.getElementById('hero-event-date');
  const locationEl = document.getElementById('hero-event-location');
  const bannerEl = document.getElementById('hero-event-banner');

  if (titleEl) {
    titleEl.textContent = state.eventoInfo.nome || 'Evento HOLOC / UFMA';
  }

  if (descEl) {
    descEl.textContent =
      state.eventoInfo.descricao ||
      'Preencha seus dados abaixo para confirmar sua inscrição no evento.';
  }

  if (dateEl) {
    dateEl.innerHTML = `${SVG_ICONS.calendar}<span>${escapeHtml(formatarDataEvento(state.eventoInfo.data))}</span>`;
  }

  if (locationEl) {
    locationEl.innerHTML = `${SVG_ICONS.mapPin}<span>${escapeHtml(state.eventoInfo.local || 'UFMA — São Luís, MA')}</span>`;
  }

  if (bannerEl) {
    const targetSrc = state.eventoInfo.bannerUrl || CLOUDINARY_CONFIG.fallbackImage;
    bannerEl.onerror = () => {
      bannerEl.onerror = null;
      bannerEl.src = CLOUDINARY_CONFIG.fallbackImage;
    };
    bannerEl.src = targetSrc;
    bannerEl.alt = `Arte oficial do evento ${state.eventoInfo.nome || 'HOLOC'}`;
  }

  sincronizarRelogioEStatus(true);
}

/**
 * Exibe cartão de feedback logo abaixo do formulário de inscrição
 */
function renderFeedbackInscricao(tipo, titulo, detalhesHtml) {
  const feedbackEl = document.getElementById('inscricao-feedback');
  if (!feedbackEl) return;

  const badgeClass =
    tipo === 'success'
      ? 'badge-success'
      : tipo === 'warning'
      ? 'badge-warning'
      : 'badge-danger';

  const badgeLabel =
    tipo === 'success'
      ? `${SVG_ICONS.checkCircle}<span>Confirmado</span>`
      : tipo === 'warning'
      ? `${SVG_ICONS.clock}<span>Já cadastrado</span>`
      : `${SVG_ICONS.xCircle}<span>Atenção</span>`;

  feedbackEl.classList.remove('hidden');
  feedbackEl.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.5rem;flex-wrap:wrap;">
      <strong style="color:var(--text-main);">${escapeHtml(titulo)}</strong>
      <span class="badge ${badgeClass}">${badgeLabel}</span>
    </div>
    <div>${detalhesHtml}</div>
  `;
}

/**
 * Trata o envio do formulário público de inscrição na hora do evento
 */
async function handleCadastroSubmit(event) {
  event.preventDefault();

  const statusAtual = avaliarStatusInscricoes(new Date());
  if (!statusAtual.abertas) {
    sincronizarRelogioEStatus(true);
    if (statusAtual.motivo === 'lotado') {
      notify('As vagas máximas para este evento já foram preenchidas.', 'warning');
    } else if (statusAtual.motivo === 'aguardando_abertura') {
      notify('As inscrições ainda não foram abertas. Aguarde o horário previsto.', 'warning');
    } else {
      notify('As inscrições para este evento estão encerradas.', 'warning');
    }
    return;
  }

  const nomeInput = document.getElementById('inscricao-nome');
  const emailInput = document.getElementById('inscricao-email');
  const docInput = document.getElementById('inscricao-documento');
  const lgpdCheck = document.getElementById('inscricao-lgpd');
  const submitBtn = document.getElementById('btn-submit-inscricao');

  const nomeFormatado = formatarNomeProprio(nomeInput?.value || '');
  const emailNorm = normalizarEmail(emailInput?.value || '');
  const docNorm = normalizarDocumento(docInput?.value || '');

  const palavrasNome = nomeFormatado.split(/\s+/).filter(Boolean);
  if (palavrasNome.length < 2 || nomeFormatado.length < 5) {
    notify('Informe seu nome completo (nome e sobrenome).', 'warning');
    nomeInput?.focus();
    return;
  }

  if (!validarEmail(emailNorm)) {
    notify('Informe um endereço de e-mail válido.', 'warning');
    emailInput?.focus();
    return;
  }

  if (docNorm.length < 5) {
    notify('Informe um CPF (11 dígitos) ou número de matrícula válido.', 'warning');
    docInput?.focus();
    return;
  }

  if (lgpdCheck && !lgpdCheck.checked) {
    notify('Marque a caixa de concordância com a Política de Privacidade (LGPD).', 'warning');
    lgpdCheck.focus();
    return;
  }

  const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Registrando inscrição...';
  }

  try {
    const resultado = await cadastrarParticipante({
      nome: nomeFormatado,
      email: emailNorm,
      documento: docNorm,
      origem: 'site'
    });

    if (resultado.status === 'duplicate') {
      const p = resultado.participante || {};
      const statusPresenca = p.presente
        ? `<span class="status-pill status-presente">${SVG_ICONS.checkCircle}<span>Presença Confirmada</span></span>`
        : `<span class="status-pill status-ausente">${SVG_ICONS.clock}<span>Aguardando Check-in</span></span>`;

      renderFeedbackInscricao(
        'warning',
        'Você já possui inscrição neste evento',
        `
          <p style="margin-bottom:0.5rem;">
            <strong>Participante:</strong> ${escapeHtml(p.nome || nomeFormatado)}<br>
            <strong>Documento:</strong> ${escapeHtml(formatarDocumentoExibicao(p.documento || docNorm, true))}
          </p>
          <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
            <strong>Situação atual:</strong> ${statusPresenca}
          </div>
        `
      );
      notify('Inscrição já localizada no sistema.', 'warning');
      return;
    }

    if (typeof state.contagemPublicaLive !== 'number') {
      state.incrementoLocal += 1;
    }

    const novo = resultado.participante;
    renderFeedbackInscricao(
      'success',
      'Inscrição realizada com sucesso',
      `
        <p style="margin-bottom:0.45rem;">
          <strong>Nome:</strong> ${escapeHtml(novo.nome)}<br>
          <strong>E-mail:</strong> ${escapeHtml(novo.email)}<br>
          <strong>CPF / Matrícula:</strong> ${escapeHtml(formatarDocumentoExibicao(novo.documento, true))}
        </p>
        <p class="form-help">
          Apresente seu nome ou documento na mesa de credenciamento para confirmar sua presença e participar dos sorteios.
        </p>
      `
    );

    if (nomeInput) nomeInput.value = '';
    if (emailInput) emailInput.value = '';
    if (docInput) docInput.value = '';
    if (lgpdCheck) lgpdCheck.checked = false;

    notify('Inscrição registrada com sucesso!', 'success');
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao realizar inscrição:', error);
    notify('Não foi possível concluir a inscrição. Verifique sua conexão e tente novamente.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.innerHTML = originalBtnHtml || 'Confirmar Inscrição';
    }
    sincronizarRelogioEStatus(true);
  }
}

/**
 * Consulta rápida de inscrição por E-mail, CPF ou Matrícula diretamente via índice público
 */
async function handleConsultaSubmit(event) {
  event.preventDefault();

  const termoInput = document.getElementById('consulta-termo');
  const resultEl = document.getElementById('consulta-resultado');
  const submitBtn = event.target?.querySelector('button[type="submit"]');
  if (!termoInput || !resultEl) return;

  const rawTermo = termoInput.value.trim();
  if (!rawTermo) {
    notify('Digite seu e-mail, CPF ou matrícula para consultar.', 'warning');
    termoInput.focus();
    return;
  }

  const originalBtnHtml = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Buscando...';
  }

  try {
    const encontrado = await consultarInscricaoPublica(rawTermo);
    resultEl.classList.remove('hidden');

    if (!encontrado) {
      resultEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.4rem;flex-wrap:wrap;">
          <strong style="color:var(--text-main);">Inscrição não encontrada</strong>
          <span class="badge badge-danger">${SVG_ICONS.xCircle}<span>Não localizado</span></span>
        </div>
        <p style="color:var(--text-secondary);">
          Nenhum cadastro foi encontrado com <strong>${escapeHtml(rawTermo)}</strong>.
          Confira se digitou corretamente ou realize sua inscrição no formulário acima.
        </p>
      `;
      return;
    }

    const statusPresenca = encontrado.presente
      ? `<span class="status-pill status-presente">${SVG_ICONS.checkCircle}<span>Presença Confirmada</span></span>`
      : `<span class="status-pill status-ausente">${SVG_ICONS.clock}<span>Aguardando Check-in</span></span>`;

    const statusSorteio = encontrado.sorteado
      ? `<span class="status-pill status-sorteado">${SVG_ICONS.award}<span>Contemplado no Sorteio</span></span>`
      : '';

    resultEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:0.5rem;margin-bottom:0.55rem;flex-wrap:wrap;">
        <strong style="font-size:1.02rem;color:var(--primary);">${escapeHtml(encontrado.nome)}</strong>
        <span class="badge badge-primary">Inscrição Confirmada</span>
      </div>
      <div style="display:flex;align-items:center;gap:0.5rem;flex-wrap:wrap;">
        ${statusPresenca}
        ${statusSorteio}
      </div>
    `;
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao consultar inscrição:', error);
    notify('Não foi possível consultar sua inscrição agora. Tente novamente.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalBtnHtml;
    }
  }
}

/**
 * Inicializa os ouvintes do módulo de Inscrição
 */
export function initInscricaoModule({ showToast } = {}) {
  state.showToast = showToast || null;

  const formInscricao = document.getElementById('form-inscricao');
  const formConsulta = document.getElementById('form-consulta');

  if (formInscricao) {
    formInscricao.addEventListener('submit', handleCadastroSubmit);
  }

  if (formConsulta) {
    formConsulta.addEventListener('submit', handleConsultaSubmit);
  }

  updateInscricaoEventoInfo(state.eventoInfo);
  iniciarTimerCronometro();
}