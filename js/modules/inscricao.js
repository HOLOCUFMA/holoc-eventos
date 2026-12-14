/**
 * ==========================================================================
 * HOLOC Eventos — Módulo Público de Inscrição e Consulta de Participantes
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
    inscricoesAbertas: true
  },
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

function notify(message, type = 'info') {
  if (typeof state.showToast === 'function') {
    state.showToast(message, type);
  }
}

/**
 * Atualiza o cartão de destaque e a arte ampliada do evento ativo na aba Inscrição
 */
export function updateInscricaoEventoInfo(info) {
  state.eventoInfo = {
    ...state.eventoInfo,
    ...(info || {})
  };

  const titleEl = document.getElementById('hero-event-title');
  const descEl = document.getElementById('hero-event-desc');
  const dateEl = document.getElementById('hero-event-date');
  const locationEl = document.getElementById('hero-event-location');
  const statusEl = document.getElementById('hero-event-status');
  const bannerEl = document.getElementById('hero-event-banner');

  const formEl = document.getElementById('form-inscricao');
  const closedAlertEl = document.getElementById('inscricao-closed-alert');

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

  const abertas = state.eventoInfo.inscricoesAbertas !== false;

  if (statusEl) {
    statusEl.innerHTML = abertas
      ? `${SVG_ICONS.checkCircle}<span>Inscrições Abertas</span>`
      : `${SVG_ICONS.xCircle}<span>Inscrições Encerradas</span>`;
    statusEl.className = `badge ${abertas ? 'badge-success' : 'badge-danger'}`;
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

  if (formEl) {
    const controls = formEl.querySelectorAll('input, button');
    controls.forEach((ctrl) => {
      if (ctrl.dataset.allowClosed === 'true') return;
      ctrl.disabled = !abertas;
    });
  }

  if (closedAlertEl) {
    closedAlertEl.classList.toggle('hidden', abertas);
  }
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

  if (state.eventoInfo.inscricoesAbertas === false) {
    notify('As inscrições para este evento estão encerradas.', 'warning');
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
      submitBtn.disabled = state.eventoInfo.inscricoesAbertas === false;
      submitBtn.innerHTML = originalBtnHtml || 'Confirmar Inscrição';
    }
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
}