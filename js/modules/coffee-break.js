/**
 * ==========================================================================
 * HOLOC Eventos — Módulo de Passe Digital e Retirada Única (Coffee Break)
 * Arquivo: js/modules/coffee-break.js
 * ==========================================================================
 */

import {
  consultarInscricaoPublica,
  confirmarRetiradaCoffeeBreak
} from '../services/firebase-service.js';
import { formatarDocumentoExibicao } from '../services/import-export-service.js';

const SVG_ICONS = Object.freeze({
  coffeeSteam:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path class="cb-steam-line cb-steam-1" d="M7 3c0 1.4-1 2-1 3.4"></path>' +
      '<path class="cb-steam-line cb-steam-2" d="M12 2.5c0 1.5-1 2.2-1 3.9"></path>' +
      '<path class="cb-steam-line cb-steam-3" d="M17 3c0 1.4-1 2-1 3.4"></path>' +
      '<path d="M17 9h1a3 3 0 0 1 0 6h-1"></path>' +
      '<path d="M5 9h12v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V9z"></path>' +
      '<line x1="4" y1="22" x2="18" y2="22"></line>' +
    '</svg>',
  coffeeDone:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M17 8h1a3 3 0 0 1 0 6h-1"></path>' +
      '<path d="M5 8h12v6a5 5 0 0 1-5 5H10a5 5 0 0 1-5-5V8z"></path>' +
      '<polyline points="8.5 14 10.5 16 14.5 11.5"></polyline>' +
    '</svg>',
  lockAlert:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<circle cx="12" cy="12" r="10"></circle>' +
      '<line x1="12" y1="8" x2="12" y2="12"></line>' +
      '<line x1="12" y1="16" x2="12.01" y2="16"></line>' +
    '</svg>',
  checkCircle:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true">' +
      '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>' +
      '<polyline points="22 4 12 14.01 9 11.01"></polyline>' +
    '</svg>',
  refresh:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true">' +
      '<polyline points="23 4 23 10 17 10"></polyline>' +
      '<path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>' +
    '</svg>'
});

let state = {
  eventoInfo: {
    nome: 'Evento HOLOC / UFMA',
    coffeeBreakLiberado: false
  },
  ultimoTermo: '',
  ultimoResultado: null,
  isSubmitting: false,
  clockTimer: null,
  showToast: null,
  openConfirmModal: null
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizarDocumento(doc) {
  return String(doc ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function formatarHoraRetirada(isoString) {
  if (!isoString) return '';
  try {
    const data = new Date(isoString);
    if (Number.isNaN(data.getTime())) return '';
    return data.toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function formatarRelogioAoVivo() {
  const agora = new Date();
  const dataStr = agora.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
  const horaStr = agora.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
  return `${dataStr} • ${horaStr}`;
}

function notify(message, type = 'info') {
  if (typeof state.showToast === 'function') {
    state.showToast(message, type);
  }
}

function atualizarRelogiosNaTela() {
  const clockEl = document.getElementById('cb-live-clock');
  if (clockEl) {
    clockEl.textContent = formatarRelogioAoVivo();
  }
}

function iniciarRelogio() {
  if (state.clockTimer) return;
  atualizarRelogiosNaTela();
  state.clockTimer = setInterval(atualizarRelogiosNaTela, 1000);
}

/**
 * Limpa o resultado atual e prepara o campo para o próximo CPF ou matrícula
 */
function limparNovaBusca(focarInput = true) {
  state.ultimoTermo = '';
  state.ultimoResultado = null;

  const wrapper = document.getElementById('cb-ticket-wrapper');
  const input = document.getElementById('cb-documento-input');

  if (wrapper) {
    wrapper.classList.add('hidden');
    wrapper.innerHTML = '';
  }

  if (input) {
    input.value = '';
    if (focarInput) {
      input.focus();
    }
  }
}

/**
 * Executa a gravação da retirada única após confirmação no modal padrão do site
 */
async function executarBaixaCoffeeBreak(participanteId, nomeParticipante) {
  if (!participanteId || state.isSubmitting) return;

  const btnConfirmar = document.getElementById('btn-cb-confirmar-retirada');
  state.isSubmitting = true;

  if (btnConfirmar) {
    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Registrando retirada...';
  }

  try {
    const horarioIso = await confirmarRetiradaCoffeeBreak(participanteId);

    if (state.ultimoResultado && state.ultimoResultado.id === participanteId) {
      state.ultimoResultado = {
        ...state.ultimoResultado,
        coffeeRetirado: true,
        coffeeRetiradoEm: horarioIso
      };
      renderCartaoTicket(state.ultimoResultado, state.ultimoTermo);
    }

    notify(`Coffee Break confirmado para ${nomeParticipante}!`, 'success');
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao confirmar retirada do Coffee Break:', error);
    const msg =
      error?.code === 'PERMISSION_DENIED' ||
      String(error?.message || '').includes('PERMISSION_DENIED')
        ? 'A retirada não pôde ser concluída (verifique se o Coffee Break foi liberado na organização ou se já foi retirado).'
        : error?.message || 'Erro ao registrar a retirada. Tente novamente.';
    notify(msg, 'error');

    if (btnConfirmar) {
      btnConfirmar.disabled = false;
      btnConfirmar.innerHTML = `${SVG_ICONS.checkCircle}<span>Confirmar Retirada do Coffee Break</span>`;
    }
  } finally {
    state.isSubmitting = false;
  }
}

/**
 * Abre a janela de confirmação nativa do site antes de consumir o ticket único
 */
function solicitarConfirmacaoRetirada(resultado) {
  if (!resultado || !resultado.id) return;

  if (!state.eventoInfo.coffeeBreakLiberado) {
    notify('A retirada do Coffee Break ainda não foi liberada pela organização.', 'warning');
    return;
  }

  const nomeExibicao = resultado.nome || 'Participante';

  const abrirModal = () => {
    if (typeof state.openConfirmModal === 'function') {
      state.openConfirmModal({
        title: 'Confirmar Retirada do Coffee Break',
        message: `Deseja confirmar a retirada do Coffee Break para "${nomeExibicao}" agora? Este passe é de uso único e não poderá ser utilizado novamente. Confirme apenas no momento de receber o lanche.`,
        confirmText: 'Sim, Confirmar Retirada',
        danger: false,
        onConfirm: () => executarBaixaCoffeeBreak(resultado.id, nomeExibicao)
      });
    } else if (
      window.confirm(
        `Deseja confirmar a retirada do Coffee Break para "${nomeExibicao}"? Este passe é de uso único.`
      )
    ) {
      executarBaixaCoffeeBreak(resultado.id, nomeExibicao);
    }
  };

  abrirModal();
}

/**
 * Renderiza o cartão central do ticket de acordo com o status do participante
 */
function renderCartaoTicket(resultado, termoConsultado) {
  const wrapper = document.getElementById('cb-ticket-wrapper');
  if (!wrapper) return;

  const eventoNome = escapeHtml(state.eventoInfo.nome || 'Evento HOLOC / UFMA');
  const docFormatado = formatarDocumentoExibicao(normalizarDocumento(termoConsultado), true);
  const docLinha = docFormatado
    ? `Documento consultado: <strong>${escapeHtml(docFormatado)}</strong>`
    : '';

  // Caso 1: Cadastro não encontrado
  if (!resultado) {
    wrapper.classList.remove('hidden');
    wrapper.innerHTML = `
      <div class="cb-ticket-card state-bloqueado" role="region" aria-label="Status do Passe Coffee Break">
        <div class="cb-ticket-topbar">
          <span class="cb-live-badge badge-bloqueado">${SVG_ICONS.lockAlert}<span>Cadastro Não Encontrado</span></span>
          <span id="cb-live-clock" class="cb-live-clock">${escapeHtml(formatarRelogioAoVivo())}</span>
        </div>

        <div class="cb-emblem-stage">
          <div class="cb-emblem-circle">${SVG_ICONS.lockAlert}</div>
        </div>

        <div class="cb-participant-name">Inscrição não localizada</div>
        ${docLinha ? `<div class="cb-participant-meta">${docLinha}</div>` : ''}
        <span class="cb-event-tag">${eventoNome}</span>

        <div class="cb-status-message msg-bloqueado">
          Não encontramos nenhum cadastro com este CPF ou matrícula neste evento. Verifique se digitou exatamente o mesmo número usado na sua inscrição ou procure a equipe do <strong>HOLOC / UFMA</strong>.
        </div>

        <div class="cb-ticket-actions">
          <button type="button" class="btn btn-secondary btn-new-search" data-cb-nova-busca>
            ${SVG_ICONS.refresh}
            <span>Consultar outro CPF / Matrícula</span>
          </button>
        </div>
      </div>
    `;
    bindTicketButtons(resultado);
    iniciarRelogio();
    return;
  }

  const nomeCompleto = escapeHtml(resultado.nome || 'Participante');
  const isPresente = Boolean(resultado.presente);
  const isRetirado = Boolean(resultado.coffeeRetirado);

  let cardClass = 'state-bloqueado';
  let badgeClass = 'badge-bloqueado';
  let badgeIcon = SVG_ICONS.lockAlert;
  let badgeTexto = 'Acesso Não Liberado';
  let emblemIcon = SVG_ICONS.lockAlert;
  let statusResumo = 'Presença ainda não confirmada no credenciamento';
  let mensagemHtml = `
    <div class="cb-status-message msg-bloqueado">
      Sua presença ainda não foi confirmada na entrada do evento. Dirija-se à mesa de credenciamento do <strong>HOLOC / UFMA</strong> para validar seu check-in e liberar o seu passe.
    </div>
  `;
  let botaoPrincipalHtml = '';

  if (isPresente && isRetirado) {
    const horaFmt = formatarHoraRetirada(resultado.coffeeRetiradoEm);
    cardClass = 'state-retirado';
    badgeClass = 'badge-retirado';
    badgeIcon = SVG_ICONS.coffeeDone;
    badgeTexto = 'Coffee Break Já Retirado';
    emblemIcon = SVG_ICONS.coffeeDone;
    statusResumo = horaFmt
      ? `Retirada única registrada às ${horaFmt}`
      : 'Retirada única já registrada';
    mensagemHtml = `
      <div class="cb-status-message msg-retirado">
        Este passe de uso único já foi utilizado${horaFmt ? ` às <strong>${escapeHtml(horaFmt)}</strong>` : ''}. Caso tenha ocorrido algum engano na fila, procure a equipe da organização na mesa de credenciamento.
      </div>
    `;
  } else if (isPresente) {
    cardClass = 'state-liberado';
    badgeClass = 'badge-liberado';
    badgeIcon = `<span class="cb-live-dot" aria-hidden="true"></span>`;
    badgeTexto = 'Passe Liberado • Ao Vivo';
    emblemIcon = SVG_ICONS.coffeeSteam;
    statusResumo = 'Presença confirmada • Apto para retirada única';

    if (state.eventoInfo.coffeeBreakLiberado) {
      mensagemHtml = `
        <div class="cb-status-message msg-aguardando">
          Seu check-in está confirmado! Toque em <strong>Confirmar Retirada</strong> apenas quando estiver na hora de pegar o seu lanche.
        </div>
      `;
      botaoPrincipalHtml = `
        <button type="button" id="btn-cb-confirmar-retirada" class="btn btn-lg btn-confirm-cb">
          ${SVG_ICONS.checkCircle}
          <span>Confirmar Retirada do Coffee Break</span>
        </button>
      `;
    } else {
      mensagemHtml = `
        <div class="cb-status-message msg-aguardando">
          Seu passe está <strong>apto</strong>, mas a retirada ainda não foi liberada pela organização no momento. Aguarde o horário do intervalo para confirmar.
        </div>
      `;
    }
  }

  wrapper.classList.remove('hidden');
  wrapper.innerHTML = `
    <div class="cb-ticket-card ${cardClass}" role="region" aria-label="Passe Digital do Coffee Break">
      <div class="cb-ticket-topbar">
        <span class="cb-live-badge ${badgeClass}">${badgeIcon}<span>${escapeHtml(badgeTexto)}</span></span>
        <span id="cb-live-clock" class="cb-live-clock">${escapeHtml(formatarRelogioAoVivo())}</span>
      </div>

      <div class="cb-emblem-stage">
        <span class="cb-emblem-ring cb-emblem-ring-1" aria-hidden="true"></span>
        <span class="cb-emblem-ring cb-emblem-ring-2" aria-hidden="true"></span>
        <div class="cb-emblem-circle">${emblemIcon}</div>
      </div>

      <div class="cb-participant-name">${nomeCompleto}</div>
      <div class="cb-participant-meta">
        ${docLinha ? `${docLinha} • ` : ''}<span>${escapeHtml(statusResumo)}</span>
      </div>
      <span class="cb-event-tag">${eventoNome}</span>

      ${mensagemHtml}

      <div class="cb-ticket-actions">
        ${botaoPrincipalHtml}
        <button type="button" class="btn btn-secondary btn-new-search" data-cb-nova-busca>
          ${SVG_ICONS.refresh}
          <span>Consultar outro CPF / Matrícula</span>
        </button>
      </div>
    </div>
  `;

  bindTicketButtons(resultado);
  iniciarRelogio();
}

function bindTicketButtons(resultado) {
  const wrapper = document.getElementById('cb-ticket-wrapper');
  if (!wrapper) return;

  const btnConfirmar = document.getElementById('btn-cb-confirmar-retirada');
  if (btnConfirmar && resultado) {
    btnConfirmar.addEventListener('click', () => solicitarConfirmacaoRetirada(resultado));
  }

  const novaBuscaBtns = wrapper.querySelectorAll('[data-cb-nova-busca]');
  novaBuscaBtns.forEach((btn) => {
    btn.addEventListener('click', () => limparNovaBusca(true));
  });
}

async function handleConsultaCoffeeBreak(event) {
  event.preventDefault();

  const input = document.getElementById('cb-documento-input');
  const submitBtn = document.getElementById('btn-cb-consultar');
  const termo = (input?.value || '').trim();
  const docNormalizado = normalizarDocumento(termo);

  if (docNormalizado.length < 5) {
    notify('Digite o mesmo CPF ou número de matrícula usado na sua inscrição.', 'warning');
    input?.focus();
    return;
  }

  const originalHtml = submitBtn ? submitBtn.innerHTML : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Verificando...';
  }

  try {
    const resultado = await consultarInscricaoPublica(docNormalizado);
    state.ultimoTermo = docNormalizado;
    state.ultimoResultado = resultado;
    renderCartaoTicket(resultado, docNormalizado);
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao consultar passe do Coffee Break:', error);
    notify('Não foi possível consultar o passe agora. Tente novamente.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = originalHtml || 'Verificar Passe';
    }
  }
}

/**
 * Sincroniza metadados do evento e a chave "Liberar retirada do Coffee Break"
 */
export function updateCoffeeBreakEventoInfo(info) {
  state.eventoInfo = {
    ...state.eventoInfo,
    ...(info || {}),
    coffeeBreakLiberado: Boolean(info?.coffeeBreakLiberado)
  };

  if (state.ultimoResultado || state.ultimoTermo) {
    renderCartaoTicket(state.ultimoResultado, state.ultimoTermo);
  }
}

/**
 * Inicializa a aba pública de Coffee Break
 */
export function initCoffeeBreakModule({ showToast, openConfirmModal } = {}) {
  state.showToast = showToast || null;
  state.openConfirmModal = openConfirmModal || null;

  const form = document.getElementById('form-coffee-break');
  if (form) {
    form.addEventListener('submit', handleConsultaCoffeeBreak);
  }

  iniciarRelogio();
}