/**
 * ==========================================================================
 * HOLOC Eventos — Módulo de Credenciamento, Lista de Inscritos e Check-in (Nível 1)
 * Arquivo: js/modules/inscritos.js
 * ==========================================================================
 */

import {
  cadastrarParticipante,
  alternarPresencaParticipante,
  removerParticipante,
  liberarTicketCoffeeBreak
} from '../services/firebase-service.js';
import {
  formatarNomeProprio,
  normalizarEmail,
  validarEmail,
  normalizarDocumento,
  formatarDocumentoExibicao,
  exportarParticipantesCSV
} from '../services/import-export-service.js';

const SVG_ICONS = Object.freeze({
  checkCircle:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
  clock:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
  award:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="7"></circle><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"></polyline></svg>',
  coffee:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8h1a4 4 0 0 1 0 8h-1"></path><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"></path><line x1="6" y1="1" x2="6" y2="4"></line><line x1="10" y1="1" x2="10" y2="4"></line><line x1="14" y1="1" x2="14" y2="4"></line></svg>'
});

let state = {
  participantes: [],
  eventoInfo: {
    nome: 'Evento HOLOC / UFMA',
    temCoffeeBreak: false
  },
  termoBusca: '',
  filtroStatus: 'todos',
  showToast: null,
  requestLevel2Auth: null,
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

function normalizarTextoBusca(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function formatarHoraEvento(isoString) {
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

function notify(message, type = 'info') {
  if (typeof state.showToast === 'function') {
    state.showToast(message, type);
  }
}

/**
 * Atualiza a visibilidade da opção de filtro do Coffee Break conforme a configuração do evento
 */
function sincronizarFiltroCoffeeBreak() {
  const filterSelect = document.getElementById('inscritos-filter-status');
  if (!filterSelect) return;

  const coffeeOption = filterSelect.querySelector('option[value="coffee-retirado"]');
  const temCoffee = Boolean(state.eventoInfo.temCoffeeBreak);

  if (coffeeOption) {
    coffeeOption.hidden = !temCoffee;
    coffeeOption.disabled = !temCoffee;
  }

  if (!temCoffee && state.filtroStatus === 'coffee-retirado') {
    state.filtroStatus = 'todos';
    filterSelect.value = 'todos';
  }
}

/**
 * Atualiza os metadados do evento (nome para CSV e disponibilidade do Coffee Break)
 */
export function updateInscritosEventoInfo(info) {
  state.eventoInfo = {
    ...state.eventoInfo,
    ...(info || {}),
    temCoffeeBreak: Boolean(info?.temCoffeeBreak)
  };
  sincronizarFiltroCoffeeBreak();
  renderTabelaInscritos();
}

/**
 * Recebe a lista atualizada do Firebase em tempo real e re-renderiza estatísticas e tabela
 */
export function updateInscritosParticipantes(participantes) {
  state.participantes = Array.isArray(participantes) ? participantes : [];
  renderStats();
  renderTabelaInscritos();
}

/**
 * Atualiza os 4 cartões de indicadores no topo da aba Inscritos
 * e a barra proporcional Site vs Portaria em "Total de Inscritos"
 */
function renderStats() {
  const total = state.participantes.length;
  const portariaCount = state.participantes.filter((p) => p.origem === 'portaria').length;
  const siteCount = total - portariaCount;
  const presentes = state.participantes.filter((p) => Boolean(p.presente)).length;
  const ausentes = total - presentes;
  const sorteados = state.participantes.filter((p) => Boolean(p.sorteado)).length;

  const totalEl = document.getElementById('stat-total-inscritos');
  const presentesEl = document.getElementById('stat-total-presentes');
  const ausentesEl = document.getElementById('stat-total-ausentes');
  const sorteadosEl = document.getElementById('stat-total-sorteados');

  const countSiteEl = document.getElementById('stat-count-site');
  const countPortariaEl = document.getElementById('stat-count-portaria');
  const barSiteEl = document.getElementById('stat-bar-site');
  const barPortariaEl = document.getElementById('stat-bar-portaria');

  if (totalEl) totalEl.textContent = String(total);
  if (presentesEl) presentesEl.textContent = String(presentes);
  if (ausentesEl) ausentesEl.textContent = String(ausentes);
  if (sorteadosEl) sorteadosEl.textContent = String(sorteados);

  if (countSiteEl) countSiteEl.textContent = String(siteCount);
  if (countPortariaEl) countPortariaEl.textContent = String(portariaCount);

  const pctSite = total > 0 ? (siteCount / total) * 100 : 0;
  const pctPortaria = total > 0 ? (portariaCount / total) * 100 : 0;

  if (barSiteEl) barSiteEl.style.width = `${pctSite.toFixed(1)}%`;
  if (barPortariaEl) barPortariaEl.style.width = `${pctPortaria.toFixed(1)}%`;
}

/**
 * Aplica filtro de status/origem e busca textual sobre a lista de participantes
 */
function getParticipantesFiltrados() {
  const buscaNorm = normalizarTextoBusca(state.termoBusca);
  const buscaDigitos = normalizarDocumento(state.termoBusca);

  return state.participantes
    .filter((p) => {
      if (state.filtroStatus === 'presentes' && !p.presente) return false;
      if (state.filtroStatus === 'ausentes' && p.presente) return false;
      if (state.filtroStatus === 'sorteados' && !p.sorteado) return false;
      if (state.filtroStatus === 'coffee-retirado' && !p.coffeeRetirado) return false;
      if (state.filtroStatus === 'forms' && p.origem !== 'forms') return false;
      if (state.filtroStatus === 'portaria' && p.origem !== 'portaria') return false;
      if (state.filtroStatus === 'site' && (p.origem === 'forms' || p.origem === 'portaria')) return false;

      if (!buscaNorm && !buscaDigitos) return true;

      const nomeNorm = normalizarTextoBusca(p.nome);
      const emailNorm = normalizarTextoBusca(p.email);
      const docNorm = normalizarDocumento(p.documento);

      const matchTexto =
        (buscaNorm && (nomeNorm.includes(buscaNorm) || emailNorm.includes(buscaNorm))) ||
        (buscaDigitos && docNorm.includes(buscaDigitos));

      return Boolean(matchTexto);
    })
    .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'));
}

/**
 * Renderiza as linhas da tabela de credenciamento
 */
function renderTabelaInscritos() {
  const tbody = document.getElementById('inscritos-table-body');
  const countBadge = document.getElementById('inscritos-filtered-count');
  if (!tbody) return;

  const filtrados = getParticipantesFiltrados();

  if (countBadge) {
    countBadge.textContent = `${filtrados.length} de ${state.participantes.length}`;
  }

  if (filtrados.length === 0) {
    const mensagemVazio =
      state.participantes.length === 0
        ? 'Nenhum participante inscrito neste evento ainda.'
        : 'Nenhum participante encontrado com os filtros atuais.';

    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="empty-state">${escapeHtml(mensagemVazio)}</td>
      </tr>
    `;
    return;
  }

  tbody.innerHTML = filtrados
    .map((p) => {
      const isPresente = Boolean(p.presente);
      const isSorteado = Boolean(p.sorteado);
      const isCoffeeRetirado = Boolean(p.coffeeRetirado);

      let origemLabel = 'Site';
      let origemClass = 'badge-primary';
      if (p.origem === 'forms') {
        origemLabel = 'Google Forms';
        origemClass = 'badge-info';
      } else if (p.origem === 'portaria') {
        origemLabel = 'Portaria';
        origemClass = 'badge-warning';
      }

      const horaCheckin = isPresente ? formatarHoraEvento(p.checkinEm) : '';
      const horaCoffee = isCoffeeRetirado ? formatarHoraEvento(p.coffeeRetiradoEm) : '';

      const statusHtml = isPresente
        ? `<span class="status-pill status-presente">${SVG_ICONS.checkCircle}<span>Presente${horaCheckin ? ` (${escapeHtml(horaCheckin)})` : ''}</span></span>`
        : `<span class="status-pill status-ausente">${SVG_ICONS.clock}<span>Ausente</span></span>`;

      const sorteadoBadgeHtml = isSorteado
        ? `<span class="badge badge-warning" style="margin-left:0.35rem;">${SVG_ICONS.award}<span>Sorteado</span></span>`
        : '';

      const coffeeBadgeHtml = isCoffeeRetirado
        ? `<span class="badge badge-success" style="margin-left:0.35rem;" title="Coffee Break retirado${horaCoffee ? ` às ${escapeHtml(horaCoffee)}` : ''}">${SVG_ICONS.coffee}<span>Coffee Retirado${horaCoffee ? ` (${escapeHtml(horaCoffee)})` : ''}</span></span>`
        : '';

      const btnLiberarCoffeeHtml = isCoffeeRetirado
        ? `<button
            type="button"
            class="btn btn-sm btn-outline"
            data-action="liberar-coffee"
            data-id="${escapeHtml(p.id)}"
            title="Reativar ticket do Coffee Break caso tenha sido confirmado por engano"
            style="color:var(--accent);border-color:rgba(245, 158, 11, 0.4);background:rgba(245, 158, 11, 0.08);"
          >
            Liberar Ticket
          </button>`
        : '';

      const btnCheckinClass = isPresente ? 'btn-secondary' : 'btn-success';
      const btnCheckinText = isPresente ? 'Desfazer' : 'Confirmar Presença';

      return `
        <tr data-id="${escapeHtml(p.id)}">
          <td data-label="Participante">
            <div style="font-weight:600;color:var(--text-main);display:flex;align-items:center;flex-wrap:wrap;gap:0.25rem;">
              <span>${escapeHtml(p.nome)}</span>
              ${sorteadoBadgeHtml}
              ${coffeeBadgeHtml}
            </div>
            <div style="margin-top:0.3rem;display:flex;align-items:center;flex-wrap:wrap;gap:0.25rem;">
              <span class="badge ${origemClass}">${origemLabel}</span>
            </div>
          </td>
          <td data-label="E-mail">${escapeHtml(p.email || '—')}</td>
          <td data-label="CPF / Matrícula">${escapeHtml(formatarDocumentoExibicao(p.documento, false))}</td>
          <td data-label="Presença">${statusHtml}</td>
          <td data-label="Ações">
            <div style="display:inline-flex;gap:0.45rem;flex-wrap:wrap;justify-content:flex-end;">
              <button
                type="button"
                class="btn btn-sm ${btnCheckinClass}"
                data-action="toggle-presenca"
                data-id="${escapeHtml(p.id)}"
                data-presente="${isPresente ? 'true' : 'false'}"
              >
                ${btnCheckinText}
              </button>
              ${btnLiberarCoffeeHtml}
              <button
                type="button"
                class="btn btn-sm btn-outline"
                data-action="remover-participante"
                data-id="${escapeHtml(p.id)}"
                title="Remover cadastro (requer Acesso Administrativo)"
                style="color:var(--danger);border-color:var(--danger-border);background:var(--danger-soft);"
              >
                Excluir
              </button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');
}

/**
 * Alterna o estado de presença (check-in) no Firebase
 */
async function handleTogglePresenca(buttonEl) {
  const id = buttonEl.dataset.id;
  const atualmentePresente = buttonEl.dataset.presente === 'true';
  const novoStatus = !atualmentePresente;

  if (!id) return;

  buttonEl.disabled = true;
  buttonEl.textContent = 'Salvando...';

  try {
    await alternarPresencaParticipante(id, novoStatus);
    notify(
      novoStatus ? 'Presença confirmada com sucesso!' : 'Check-in desfeito.',
      novoStatus ? 'success' : 'info'
    );
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao atualizar presença:', error);
    notify('Erro ao atualizar presença. Tente novamente.', 'error');
    buttonEl.disabled = false;
    buttonEl.textContent = atualmentePresente ? 'Desfazer' : 'Confirmar Presença';
  }
}

/**
 * Libera novamente o passe de Coffee Break caso o participante tenha confirmado por engano
 */
async function handleLiberarCoffee(id) {
  const participante = state.participantes.find((p) => p.id === id);
  if (!participante) return;

  const executarLiberacao = async () => {
    try {
      await liberarTicketCoffeeBreak(id);
      notify(`Passe do Coffee Break de "${participante.nome}" liberado novamente!`, 'success');
    } catch (error) {
      console.error('[HOLOC Eventos] Erro ao liberar ticket de Coffee Break:', error);
      notify('Não foi possível liberar o ticket.', 'error');
    }
  };

  const solicitarConfirmacao = () => {
    if (typeof state.openConfirmModal === 'function') {
      state.openConfirmModal({
        title: 'Liberar Ticket de Coffee Break',
        message: `Deseja reativar o passe de Coffee Break para "${participante.nome}"? Use esta opção apenas se a retirada anterior foi confirmada por engano.`,
        confirmText: 'Sim, Liberar Ticket',
        danger: false,
        onConfirm: executarLiberacao
      });
    } else if (window.confirm(`Deseja liberar novamente o ticket de Coffee Break de "${participante.nome}"?`)) {
      executarLiberacao();
    }
  };

  if (typeof state.requestLevel2Auth === 'function') {
    state.requestLevel2Auth(solicitarConfirmacao);
  } else {
    solicitarConfirmacao();
  }
}

/**
 * Remove um participante (exige confirmação e Acesso Administrativo Nível 2)
 */
async function handleRemoverParticipante(id) {
  const participante = state.participantes.find((p) => p.id === id);
  if (!participante) return;

  const executarExclusao = async () => {
    try {
      await removerParticipante(id);
      notify(`Cadastro de "${participante.nome}" removido.`, 'info');
    } catch (error) {
      console.error('[HOLOC Eventos] Erro ao remover participante:', error);
      notify('Não foi possível remover o participante.', 'error');
    }
  };

  const solicitarConfirmacao = () => {
    if (typeof state.openConfirmModal === 'function') {
      state.openConfirmModal({
        title: 'Excluir Participante',
        message: `Deseja realmente remover "${participante.nome}" da lista deste evento? Esta ação não pode ser desfeita.`,
        confirmText: 'Sim, Excluir',
        danger: true,
        onConfirm: executarExclusao
      });
    } else if (window.confirm(`Deseja realmente remover "${participante.nome}"?`)) {
      executarExclusao();
    }
  };

  if (typeof state.requestLevel2Auth === 'function') {
    state.requestLevel2Auth(solicitarConfirmacao);
  } else {
    solicitarConfirmacao();
  }
}

/**
 * Abre/fecha o modal de cadastro rápido pela equipe de credenciamento (Portaria)
 */
function toggleModalCadastroRapido(abrir) {
  const modal = document.getElementById('modal-cadastro-rapido');
  if (!modal) return;
  modal.classList.toggle('hidden', !abrir);

  if (abrir) {
    const nomeInput = document.getElementById('rapido-nome');
    if (nomeInput) {
      nomeInput.value = '';
      nomeInput.focus();
    }
    const emailInput = document.getElementById('rapido-email');
    const docInput = document.getElementById('rapido-documento');
    const presencaCheck = document.getElementById('rapido-presente');
    if (emailInput) emailInput.value = '';
    if (docInput) docInput.value = '';
    if (presencaCheck) presencaCheck.checked = true;
  }
}

/**
 * Salva cadastro rápido feito pela mesa de credenciamento (Portaria)
 */
async function handleCadastroRapidoSubmit(event) {
  event.preventDefault();

  const nomeInput = document.getElementById('rapido-nome');
  const emailInput = document.getElementById('rapido-email');
  const docInput = document.getElementById('rapido-documento');
  const presencaCheck = document.getElementById('rapido-presente');
  const submitBtn = document.getElementById('btn-salvar-cadastro-rapido');

  const nomeFormatado = formatarNomeProprio(nomeInput?.value || '');
  const emailNorm = normalizarEmail(emailInput?.value || '');
  const docNorm = normalizarDocumento(docInput?.value || '');
  const marcarPresente = Boolean(presencaCheck?.checked);

  if (nomeFormatado.split(/\s+/).filter(Boolean).length < 2) {
    notify('Informe nome e sobrenome do participante.', 'warning');
    nomeInput?.focus();
    return;
  }

  if (!validarEmail(emailNorm)) {
    notify('Informe um e-mail válido.', 'warning');
    emailInput?.focus();
    return;
  }

  if (docNorm.length < 5) {
    notify('Informe um CPF ou matrícula válido.', 'warning');
    docInput?.focus();
    return;
  }

  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Salvando...';
  }

  try {
    const resultado = await cadastrarParticipante({
      nome: nomeFormatado,
      email: emailNorm,
      documento: docNorm,
      origem: 'portaria',
      presente: marcarPresente
    });

    if (resultado.status === 'duplicate') {
      if (marcarPresente && !resultado.participante.presente) {
        await alternarPresencaParticipante(resultado.participante.id, true);
        notify(`Participante já inscrito! Presença de ${resultado.participante.nome} confirmada.`, 'success');
      } else {
        notify(`Participante ${resultado.participante.nome} já está na lista.`, 'warning');
      }
      toggleModalCadastroRapido(false);
      return;
    }

    notify(
      marcarPresente
        ? 'Participante cadastrado na portaria com presença confirmada!'
        : 'Participante cadastrado na portaria com sucesso!',
      'success'
    );
    toggleModalCadastroRapido(false);
  } catch (error) {
    console.error('[HOLOC Eventos] Erro no cadastro rápido:', error);
    notify('Erro ao salvar cadastro rápido.', 'error');
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = 'Cadastrar Participante';
    }
  }
}

/**
 * Inicializa os eventos e filtros da aba Inscritos
 */
export function initInscritosModule({ showToast, requestLevel2Auth, openConfirmModal } = {}) {
  state.showToast = showToast || null;
  state.requestLevel2Auth = requestLevel2Auth || null;
  state.openConfirmModal = openConfirmModal || null;

  const searchInput = document.getElementById('inscritos-search');
  const filterSelect = document.getElementById('inscritos-filter-status');
  const tbody = document.getElementById('inscritos-table-body');
  const btnNovoRapido = document.getElementById('btn-novo-inscrito-rapido');
  const btnFecharRapido = document.getElementById('btn-fechar-cadastro-rapido');
  const btnCancelarRapido = document.getElementById('btn-cancelar-cadastro-rapido');
  const formRapido = document.getElementById('form-cadastro-rapido');
  const btnExportarCsv = document.getElementById('btn-exportar-inscritos-csv');

  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.termoBusca = e.target.value;
      renderTabelaInscritos();
    });
  }

  if (filterSelect) {
    filterSelect.addEventListener('change', (e) => {
      state.filtroStatus = e.target.value;
      renderTabelaInscritos();
    });
  }

  if (tbody) {
    tbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn) return;

      const action = btn.dataset.action;
      if (action === 'toggle-presenca') {
        handleTogglePresenca(btn);
      } else if (action === 'liberar-coffee') {
        handleLiberarCoffee(btn.dataset.id);
      } else if (action === 'remover-participante') {
        handleRemoverParticipante(btn.dataset.id);
      }
    });
  }

  if (btnNovoRapido) {
    btnNovoRapido.addEventListener('click', () => toggleModalCadastroRapido(true));
  }

  if (btnFecharRapido) {
    btnFecharRapido.addEventListener('click', () => toggleModalCadastroRapido(false));
  }

  if (btnCancelarRapido) {
    btnCancelarRapido.addEventListener('click', () => toggleModalCadastroRapido(false));
  }

  if (formRapido) {
    formRapido.addEventListener('submit', handleCadastroRapidoSubmit);
  }

  if (btnExportarCsv) {
    btnExportarCsv.addEventListener('click', () => {
      if (state.participantes.length === 0) {
        notify('Não há participantes para exportar.', 'warning');
        return;
      }
      exportarParticipantesCSV(state.participantes, state.eventoInfo.nome);
      notify('Planilha CSV exportada com sucesso!', 'success');
    });
  }

  sincronizarFiltroCoffeeBreak();
  renderStats();
  renderTabelaInscritos();
}