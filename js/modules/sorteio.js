/**
 * ==========================================================================
 * HOLOC Eventos — Módulo de Sorteio Criptográfico e Auditoria SHA-256 (Nível 1)
 * Arquivo: js/modules/sorteio.js
 * ==========================================================================
 */

import {
  registrarSorteio,
  marcarParticipanteSorteado,
  resetarStatusSorteados
} from '../services/firebase-service.js';
import { formatarDocumentoExibicao } from '../services/import-export-service.js';
import { selecionarAleatorioCriptografico } from '../utils/crypto-random.js';
import {
  gerarProvaAuditoriaSorteio,
  gerarComprovanteTextoSorteio
} from '../utils/audit-hash.js';

const SVG_ICONS = Object.freeze({
  award:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="7"></circle><polyline points="8.21 13.89 7 23 12 20 17 23 15.79 13.88"></polyline></svg>',
  copy:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>',
  shieldCheck:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path><polyline points="9 12 11 14 15 10"></polyline></svg>',
  shuffle:
    '<svg class="icon-svg" viewBox="0 0 24 24" aria-hidden="true"><polyline points="16 3 21 3 21 8"></polyline><line x1="4" y1="20" x2="21" y2="3"></line><polyline points="21 16 21 21 16 21"></polyline><line x1="15" y1="15" x2="21" y2="21"></line><line x1="4" y1="4" x2="9" y2="9"></line></svg>',
  monitor:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>',
  close:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>'
});

let state = {
  eventoInfo: {
    nome: 'Evento HOLOC / UFMA',
    data: '',
    local: ''
  },
  participantes: [],
  sorteios: [],
  ultimoRegistroAuditoria: null,
  isRolling: false,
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

function formatarDataHoraBR(isoString) {
  if (!isoString) return '—';
  try {
    const data = new Date(isoString);
    if (Number.isNaN(data.getTime())) return isoString;
    return data.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch {
    return isoString;
  }
}

function formatarCriterioOrigem(registro) {
  const incSite = registro?.incluirSite !== false;
  const incPortaria = registro?.incluirPortaria !== false;
  if (incSite && incPortaria) return 'Site + Portaria';
  if (incSite) return 'Apenas Site / Prévio';
  if (incPortaria) return 'Apenas Portaria';
  return 'Nenhuma origem';
}

function notify(message, type = 'info') {
  if (typeof state.showToast === 'function') {
    state.showToast(message, type);
  }
}

async function copiarTexto(texto) {
  if (!texto) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(texto);
      return true;
    }
  } catch {
    // Fallback abaixo
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = texto;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Atualiza metadados do evento para constar no comprovante de auditoria
 */
export function updateSorteioEventoInfo(info) {
  state.eventoInfo = {
    ...state.eventoInfo,
    ...(info || {})
  };
}

/**
 * Sincroniza participantes e histórico de sorteios do Firebase
 */
export function updateSorteioDados({ participantes, sorteios } = {}) {
  if (Array.isArray(participantes)) {
    state.participantes = participantes;
  }
  if (Array.isArray(sorteios)) {
    state.sorteios = sorteios;
  }

  atualizarContadorElegiveis();
  renderHistoricoSorteios();
}

/**
 * Retorna a lista ordenada de participantes elegíveis conforme os filtros marcados
 */
function getParticipantesElegiveis() {
  const apenasPresentesCheck = document.getElementById('sorteio-apenas-presentes');
  const excluirSorteadosCheck = document.getElementById('sorteio-excluir-sorteados');
  const incluirSiteCheck = document.getElementById('sorteio-incluir-site');
  const incluirPortariaCheck = document.getElementById('sorteio-incluir-portaria');

  const apenasPresentes = apenasPresentesCheck ? apenasPresentesCheck.checked : true;
  const excluirSorteados = excluirSorteadosCheck ? excluirSorteadosCheck.checked : true;
  const incluirSite = incluirSiteCheck ? incluirSiteCheck.checked : true;
  const incluirPortaria = incluirPortariaCheck ? incluirPortariaCheck.checked : true;

  return state.participantes
    .filter((p) => {
      if (apenasPresentes && !p.presente) return false;
      if (excluirSorteados && p.sorteado) return false;

      const isPortaria = p.origem === 'portaria';
      if (isPortaria && !incluirPortaria) return false;
      if (!isPortaria && !incluirSite) return false;

      return true;
    })
    .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
}

/**
 * Atualiza o mostrador de quantidade de participantes aptos ao sorteio
 */
function atualizarContadorElegiveis() {
  const elegiveis = getParticipantesElegiveis();
  const countEl = document.getElementById('sorteio-elegiveis-count');
  const btnSortear = document.getElementById('btn-realizar-sorteio');

  if (countEl) {
    countEl.textContent = String(elegiveis.length);
  }

  if (btnSortear && !state.isRolling) {
    btnSortear.disabled = elegiveis.length === 0;
  }
}

/**
 * Executa a animação visual de roleta no palco antes de revelar o vencedor
 */
function animarRoletaVisual(elegiveis, duracaoMs = 2400) {
  const stageEl = document.getElementById('raffle-stage');
  if (!stageEl || elegiveis.length <= 1) {
    return Promise.resolve();
  }

  return new Promise((resolve) => {
    stageEl.classList.add('rolling');
    const inicio = performance.now();

    const tick = (agora) => {
      const decorrido = agora - inicio;
      if (decorrido >= duracaoMs) {
        stageEl.classList.remove('rolling');
        resolve();
        return;
      }

      const idxVisual = selecionarAleatorioCriptografico(elegiveis.length);
      const candidato = elegiveis[idxVisual];

      stageEl.innerHTML = `
        <span class="winner-badge">${SVG_ICONS.shuffle}<span>Sorteando com Entropia Criptográfica...</span></span>
        <div class="winner-name">${escapeHtml(candidato.nome)}</div>
        <div class="winner-meta">Aguarde a validação SHA-256</div>
      `;

      const progresso = decorrido / duracaoMs;
      const intervalo = Math.round(55 + progresso * 165);
      setTimeout(() => requestAnimationFrame(tick), intervalo);
    };

    requestAnimationFrame(tick);
  });
}

/**
 * Exibe o vencedor e o bloco de prova criptográfica SHA-256 no palco
 */
function renderResultadoSorteio(registro) {
  const stageEl = document.getElementById('raffle-stage');
  const auditBoxEl = document.getElementById('raffle-audit-box');
  if (!stageEl) return;

  const docMascarado = formatarDocumentoExibicao(registro.vencedorDocumento, true);
  const premioTexto = registro.premio ? `Prêmio: ${registro.premio}` : 'Sorteio Oficial HOLOC';
  const origemTexto = formatarCriterioOrigem(registro);

  stageEl.innerHTML = `
    <span class="winner-badge">${SVG_ICONS.award}<span>${escapeHtml(premioTexto)}</span></span>
    <div class="winner-name">${escapeHtml(registro.vencedorNome)}</div>
    <div class="winner-meta">
      Documento: <strong>${escapeHtml(docMascarado)}</strong> •
      Sorteado entre <strong>${registro.totalElegiveis}</strong> apto(s)
    </div>
    <div class="winner-actions">
      <button type="button" id="btn-copiar-prova-atual" class="btn btn-accent btn-sm">
        ${SVG_ICONS.copy}
        <span>Copiar Comprovante Auditável</span>
      </button>
      <button type="button" id="btn-limpar-palco-sorteio" class="btn btn-secondary btn-sm">
        Preparar Próximo Sorteio
      </button>
    </div>
  `;

  const btnCopiar = document.getElementById('btn-copiar-prova-atual');
  const btnLimpar = document.getElementById('btn-limpar-palco-sorteio');

  if (btnCopiar) {
    btnCopiar.addEventListener('click', async () => {
      const texto = gerarComprovanteTextoSorteio(registro);
      const ok = await copiarTexto(texto);
      notify(
        ok
          ? 'Comprovante de auditoria copiado para a área de transferência!'
          : 'Não foi possível copiar automaticamente.',
        ok ? 'success' : 'warning'
      );
    });
  }

  if (btnLimpar) {
    btnLimpar.addEventListener('click', () => {
      resetarPalcoSorteio();
    });
  }

  if (auditBoxEl) {
    auditBoxEl.classList.remove('hidden');
    auditBoxEl.innerHTML = `
      <div class="audit-box-title">
        <span style="display:inline-flex;align-items:center;gap:0.4rem;">
          ${SVG_ICONS.shieldCheck}
          <span>Prova de Integridade Criptográfica (SHA-256)</span>
        </span>
        <span>${escapeHtml(formatarDataHoraBR(registro.realizadoEm))}</span>
      </div>
      <p>
        <strong>Critério:</strong>
        ${registro.apenasPresentes ? 'Apenas presentes' : 'Todos os inscritos'} |
        ${escapeHtml(origemTexto)} |
        ${registro.excluirSorteados ? 'Excluindo já sorteados' : 'Incluindo já sorteados'} |
        <strong>Índice CSPRNG:</strong> #${registro.indiceSorteado + 1} de ${registro.totalElegiveis}
      </p>
      <div class="hash-box" title="Hash SHA-256 verificável do sorteio">
        <strong>SHA-256:</strong> ${escapeHtml(registro.sha256)}
      </div>
    `;
  }
}

/**
 * Restaura o palco do sorteio para o estado inicial de espera
 */
function resetarPalcoSorteio() {
  const stageEl = document.getElementById('raffle-stage');
  const auditBoxEl = document.getElementById('raffle-audit-box');

  if (stageEl) {
    stageEl.classList.remove('rolling');
    stageEl.innerHTML = `
      <span class="winner-badge">${SVG_ICONS.shieldCheck}<span>Pronto para Sortear</span></span>
      <div class="winner-name" style="font-size:1.55rem;">Clique em "Realizar Sorteio"</div>
      <div class="winner-meta">
        Seleção aleatória criptográfica via <code>crypto.getRandomValues()</code> com registro SHA-256
      </div>
    `;
  }

  if (auditBoxEl) {
    auditBoxEl.classList.add('hidden');
    auditBoxEl.innerHTML = '';
  }
}

/**
 * Executa o sorteio criptográfico completo e grava no Firebase
 */
async function handleRealizarSorteio() {
  if (state.isRolling) return;

  const elegiveis = getParticipantesElegiveis();
  if (elegiveis.length === 0) {
    notify('Não há participantes elegíveis com os filtros selecionados.', 'warning');
    return;
  }

  const premioInput = document.getElementById('sorteio-premio');
  const apenasPresentesCheck = document.getElementById('sorteio-apenas-presentes');
  const excluirSorteadosCheck = document.getElementById('sorteio-excluir-sorteados');
  const incluirSiteCheck = document.getElementById('sorteio-incluir-site');
  const incluirPortariaCheck = document.getElementById('sorteio-incluir-portaria');
  const btnSortear = document.getElementById('btn-realizar-sorteio');

  const premio = (premioInput?.value || '').trim();
  const apenasPresentes = apenasPresentesCheck ? apenasPresentesCheck.checked : true;
  const excluirSorteados = excluirSorteadosCheck ? excluirSorteadosCheck.checked : true;
  const incluirSite = incluirSiteCheck ? incluirSiteCheck.checked : true;
  const incluirPortaria = incluirPortariaCheck ? incluirPortariaCheck.checked : true;

  state.isRolling = true;
  if (btnSortear) {
    btnSortear.disabled = true;
    btnSortear.textContent = 'Sorteando...';
  }

  try {
    // 1. Seleção criptográfica imparcial antes da animação visual
    const indiceSorteado = selecionarAleatorioCriptografico(elegiveis.length);
    const vencedor = elegiveis[indiceSorteado];

    // 2. Gera prova de auditoria SHA-256 com timestamp, lista de elegíveis e vencedor
    const registroAuditoria = await gerarProvaAuditoriaSorteio({
      eventoNome: state.eventoInfo.nome || 'Evento HOLOC / UFMA',
      premio,
      apenasPresentes,
      excluirSorteados,
      elegiveis,
      indiceSorteado,
      vencedor
    });

    // 3. Executa animação de suspense no palco
    await animarRoletaVisual(elegiveis, 2400);

    // 4. Persiste o resultado no Firebase e marca o participante como sorteado
    const registroSalvo = await registrarSorteio({
      ...registroAuditoria,
      incluirSite,
      incluirPortaria
    });
    await marcarParticipanteSorteado(vencedor.id, true);

    state.ultimoRegistroAuditoria = registroSalvo;
    renderResultadoSorteio(registroSalvo);

    if (premioInput) {
      premioInput.value = '';
    }

    notify(`Sorteio concluído! Vencedor(a): ${vencedor.nome}`, 'success');
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao realizar sorteio:', error);
    resetarPalcoSorteio();
    notify('Erro ao registrar o sorteio no banco de dados. Tente novamente.', 'error');
  } finally {
    state.isRolling = false;
    if (btnSortear) {
      btnSortear.innerHTML = `${SVG_ICONS.shuffle}<span>Realizar Sorteio</span>`;
    }
    atualizarContadorElegiveis();
  }
}

/**
 * Renderiza o histórico de sorteios realizados no evento atual
 */
function renderHistoricoSorteios() {
  const listEl = document.getElementById('sorteio-history-list');
  const countEl = document.getElementById('sorteio-history-count');
  if (!listEl) return;

  const ordenados = [...state.sorteios].sort((a, b) =>
    String(b.realizadoEm || '').localeCompare(String(a.realizadoEm || ''))
  );

  if (countEl) {
    countEl.textContent = `${ordenados.length} realizado(s)`;
  }

  if (ordenados.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        Nenhum sorteio realizado neste evento ainda.
      </div>
    `;
    return;
  }

  listEl.innerHTML = ordenados
    .map((item, idx) => {
      const numeroOrdem = ordenados.length - idx;
      const tituloPremio = item.premio ? ` — ${item.premio}` : '';
      const docMask = formatarDocumentoExibicao(item.vencedorDocumento, true);
      const origemTexto = formatarCriterioOrigem(item);

      return `
        <div class="history-item">
          <div class="history-item-header">
            <span class="history-item-title">
              #${numeroOrdem} • ${escapeHtml(item.vencedorNome)}${escapeHtml(tituloPremio)}
            </span>
            <span class="badge badge-primary">
              ${escapeHtml(formatarDataHoraBR(item.realizadoEm))}
            </span>
          </div>
          <div class="history-item-meta" style="margin-bottom:0.45rem;">
            Doc: ${escapeHtml(docMask)} •
            Aptos: ${item.totalElegiveis} •
            ${item.apenasPresentes ? 'Apenas presentes' : 'Todos inscritos'} •
            ${escapeHtml(origemTexto)}
          </div>
          <div class="hash-box" style="margin-bottom:0.65rem;">
            <strong>SHA-256:</strong> ${escapeHtml(item.sha256)}
          </div>
          <button
            type="button"
            class="btn btn-outline btn-sm"
            data-action="copiar-historico"
            data-id="${escapeHtml(item.id)}"
          >
            ${SVG_ICONS.copy}
            <span>Copiar Comprovante</span>
          </button>
        </div>
      `;
    })
    .join('');
}

/**
 * Alterna o Modo Telão (Projeção em tela cheia limpa para o público)
 */
function toggleProjectionMode(forceState) {
  const isProjected =
    typeof forceState === 'boolean'
      ? forceState
      : !document.body.classList.contains('projection-mode');

  document.body.classList.toggle('projection-mode', isProjected);

  const btnProj = document.getElementById('btn-toggle-projection');
  if (btnProj) {
    btnProj.innerHTML = isProjected
      ? `${SVG_ICONS.close}<span>Sair do Modo Telão</span>`
      : `${SVG_ICONS.monitor}<span>Modo Telão (Projeção)</span>`;
  }
}

/**
 * Permite reiniciar o status de "já sorteado" (protegido por Acesso Administrativo Nível 2)
 */
function handleResetarSorteadosClick() {
  const totalSorteados = state.participantes.filter((p) => Boolean(p.sorteado)).length;
  if (totalSorteados === 0) {
    notify('Nenhum participante está marcado como sorteado no momento.', 'info');
    return;
  }

  const executarReset = async () => {
    try {
      await resetarStatusSorteados(state.participantes);
      notify('Status de sorteados reiniciado! Todos voltaram a ficar aptos.', 'success');
    } catch (error) {
      console.error('[HOLOC Eventos] Erro ao resetar sorteados:', error);
      notify('Erro ao reiniciar status dos sorteados.', 'error');
    }
  };

  const confirmar = () => {
    if (typeof state.openConfirmModal === 'function') {
      state.openConfirmModal({
        title: 'Reiniciar Participantes Sorteados',
        message: `Existem ${totalSorteados} participante(s) marcados como já sorteados. Deseja liberá-los para concorrer novamente? (O histórico SHA-256 dos sorteios anteriores será mantido.)`,
        confirmText: 'Sim, Liberar Todos',
        danger: false,
        onConfirm: executarReset
      });
    } else if (window.confirm('Deseja liberar os participantes já sorteados para concorrer novamente?')) {
      executarReset();
    }
  };

  if (typeof state.requestLevel2Auth === 'function') {
    state.requestLevel2Auth(confirmar);
  } else {
    confirmar();
  }
}

/**
 * Inicializa os eventos e controles da aba Sorteio
 */
export function initSorteioModule({ showToast, requestLevel2Auth, openConfirmModal } = {}) {
  state.showToast = showToast || null;
  state.requestLevel2Auth = requestLevel2Auth || null;
  state.openConfirmModal = openConfirmModal || null;

  const apenasPresentesCheck = document.getElementById('sorteio-apenas-presentes');
  const excluirSorteadosCheck = document.getElementById('sorteio-excluir-sorteados');
  const incluirSiteCheck = document.getElementById('sorteio-incluir-site');
  const incluirPortariaCheck = document.getElementById('sorteio-incluir-portaria');
  const btnRealizarSorteio = document.getElementById('btn-realizar-sorteio');
  const btnToggleProjection = document.getElementById('btn-toggle-projection');
  const btnResetarSorteados = document.getElementById('btn-resetar-sorteados');
  const historyList = document.getElementById('sorteio-history-list');

  if (apenasPresentesCheck) {
    apenasPresentesCheck.addEventListener('change', atualizarContadorElegiveis);
  }

  if (excluirSorteadosCheck) {
    excluirSorteadosCheck.addEventListener('change', atualizarContadorElegiveis);
  }

  if (incluirSiteCheck) {
    incluirSiteCheck.addEventListener('change', atualizarContadorElegiveis);
  }

  if (incluirPortariaCheck) {
    incluirPortariaCheck.addEventListener('change', atualizarContadorElegiveis);
  }

  if (btnRealizarSorteio) {
    btnRealizarSorteio.addEventListener('click', handleRealizarSorteio);
  }

  if (btnToggleProjection) {
    btnToggleProjection.addEventListener('click', () => toggleProjectionMode());
  }

  if (btnResetarSorteados) {
    btnResetarSorteados.addEventListener('click', handleResetarSorteadosClick);
  }

  if (historyList) {
    historyList.addEventListener('click', async (e) => {
      const btn = e.target.closest('button[data-action="copiar-historico"]');
      if (!btn) return;

      const item = state.sorteios.find((s) => s.id === btn.dataset.id);
      if (!item) return;

      const texto = gerarComprovanteTextoSorteio(item);
      const ok = await copiarTexto(texto);
      notify(
        ok ? 'Comprovante copiado com sucesso!' : 'Não foi possível copiar o comprovante.',
        ok ? 'success' : 'warning'
      );
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.body.classList.contains('projection-mode')) {
      toggleProjectionMode(false);
    }
  });

  atualizarContadorElegiveis();
  renderHistoricoSorteios();
}