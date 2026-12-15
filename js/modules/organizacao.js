/**
 * ==========================================================================
 * HOLOC Eventos — Módulo de Organização, Prazos, Importação Forms e Backup
 * Arquivo: js/modules/organizacao.js
 * ==========================================================================
 */

import { CLOUDINARY_CONFIG } from '../config/cloudinary-config.js';
import { uploadEventoBanner } from '../services/cloudinary-service.js';
import {
  salvarEventoInfo,
  importarParticipantesEmLote,
  encerrarELimparEvento
} from '../services/firebase-service.js';
import {
  processarArquivoGoogleForms,
  exportarParticipantesCSV,
  exportarBackupCompletoJSON
} from '../services/import-export-service.js';

let state = {
  eventoInfo: {
    nome: 'Evento HOLOC / UFMA',
    descricao: 'Credenciamento oficial e sorteio auditável.',
    data: '',
    local: '',
    bannerUrl: CLOUDINARY_CONFIG.fallbackImage,
    inscricoesAbertas: true,
    temCoffeeBreak: false,
    coffeeBreakLiberado: false,
    inscricaoInicio: '',
    inscricaoFim: '',
    vagasMaximas: 0
  },
  participantes: [],
  sorteios: [],
  importacaoPendente: null,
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

function notify(message, type = 'info') {
  if (typeof state.showToast === 'function') {
    state.showToast(message, type);
  }
}

/**
 * Atualiza a pré-visualização da arte/banner na aba Organização
 */
function updateBannerPreview(url) {
  const previewImg = document.getElementById('org-banner-preview');
  if (!previewImg) return;

  const finalUrl = (url || '').trim() || CLOUDINARY_CONFIG.fallbackImage;
  previewImg.onerror = () => {
    previewImg.onerror = null;
    previewImg.src = CLOUDINARY_CONFIG.fallbackImage;
  };
  previewImg.src = finalUrl;
}

/**
 * Exibe ou oculta o controle de liberação do Coffee Break conforme a chave principal do evento
 */
function sincronizarVisibilidadeCoffeeBreak() {
  const temCoffeeCheckbox = document.getElementById('org-tem-coffee');
  const coffeeLiberadoWrapper = document.getElementById('org-coffee-liberado-wrapper');
  const coffeeLiberadoCheckbox = document.getElementById('org-coffee-liberado');

  if (!temCoffeeCheckbox || !coffeeLiberadoWrapper) return;

  const possuiCoffee = Boolean(temCoffeeCheckbox.checked);
  coffeeLiberadoWrapper.classList.toggle('hidden', !possuiCoffee);

  if (!possuiCoffee && coffeeLiberadoCheckbox) {
    coffeeLiberadoCheckbox.checked = false;
  }
}

/**
 * Sincroniza os dados atuais do evento ativo nos campos do painel Organização
 */
export function updateOrganizacaoEventoInfo(info) {
  state.eventoInfo = {
    ...state.eventoInfo,
    ...(info || {})
  };

  const nomeInput = document.getElementById('org-evento-nome');
  const descInput = document.getElementById('org-evento-descricao');
  const dataInput = document.getElementById('org-evento-data');
  const localInput = document.getElementById('org-evento-local');
  const inicioInput = document.getElementById('org-inscricao-inicio');
  const fimInput = document.getElementById('org-inscricao-fim');
  const vagasInput = document.getElementById('org-evento-vagas');
  const bannerUrlInput = document.getElementById('org-evento-banner-url');
  const abertasCheckbox = document.getElementById('org-evento-abertas');
  const temCoffeeCheckbox = document.getElementById('org-tem-coffee');
  const coffeeLiberadoCheckbox = document.getElementById('org-coffee-liberado');

  if (nomeInput) nomeInput.value = state.eventoInfo.nome || '';
  if (descInput) descInput.value = state.eventoInfo.descricao || '';
  if (dataInput) dataInput.value = state.eventoInfo.data || '';
  if (localInput) localInput.value = state.eventoInfo.local || '';
  if (inicioInput) inicioInput.value = state.eventoInfo.inscricaoInicio || '';
  if (fimInput) fimInput.value = state.eventoInfo.inscricaoFim || '';
  if (vagasInput) {
    const vagasVal = Number(state.eventoInfo.vagasMaximas) || 0;
    vagasInput.value = vagasVal > 0 ? String(vagasVal) : '';
  }
  if (bannerUrlInput) {
    bannerUrlInput.value =
      state.eventoInfo.bannerUrl &&
      state.eventoInfo.bannerUrl !== CLOUDINARY_CONFIG.fallbackImage
        ? state.eventoInfo.bannerUrl
        : '';
  }
  if (abertasCheckbox) {
    abertasCheckbox.checked = state.eventoInfo.inscricoesAbertas !== false;
  }

  const temCoffeeBreak = Boolean(state.eventoInfo.temCoffeeBreak);
  if (temCoffeeCheckbox) {
    temCoffeeCheckbox.checked = temCoffeeBreak;
  }
  if (coffeeLiberadoCheckbox) {
    coffeeLiberadoCheckbox.checked = temCoffeeBreak && Boolean(state.eventoInfo.coffeeBreakLiberado);
  }

  sincronizarVisibilidadeCoffeeBreak();
  updateBannerPreview(state.eventoInfo.bannerUrl);
}

/**
 * Sincroniza participantes e sorteios em memória para exportação de backup
 */
export function updateOrganizacaoDados({ participantes, sorteios } = {}) {
  if (Array.isArray(participantes)) {
    state.participantes = participantes;
  }
  if (Array.isArray(sorteios)) {
    state.sorteios = sorteios;
  }

  const resumoPartEl = document.getElementById('org-resumo-participantes');
  const resumoSortEl = document.getElementById('org-resumo-sorteios');

  if (resumoPartEl) {
    resumoPartEl.textContent = String(state.participantes.length);
  }
  if (resumoSortEl) {
    resumoSortEl.textContent = String(state.sorteios.length);
  }
}

/**
 * Faz upload imediato da arte escolhida para o Cloudinary (preset Unsigned)
 */
async function handleBannerFileChange(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const statusEl = document.getElementById('org-upload-status');
  const bannerUrlInput = document.getElementById('org-evento-banner-url');
  const saveBtn = document.getElementById('btn-salvar-evento');

  if (statusEl) {
    statusEl.textContent = 'Enviando arte para o Cloudinary...';
    statusEl.style.color = 'var(--primary)';
  }
  if (saveBtn) saveBtn.disabled = true;

  try {
    const result = await uploadEventoBanner(file);
    if (bannerUrlInput) {
      bannerUrlInput.value = result.secureUrl;
    }
    updateBannerPreview(result.secureUrl);

    const dimensoesTexto =
      result.width && result.height ? ` (${result.width} x ${result.height} px)` : '';

    if (statusEl) {
      statusEl.textContent = `Arte enviada com sucesso${dimensoesTexto}. Clique em "Salvar Configurações do Evento" para publicar.`;
      statusEl.style.color = 'var(--emerald)';
    }
    notify('Arte do evento enviada ao Cloudinary!', 'success');
  } catch (error) {
    console.error('[HOLOC Eventos] Erro no upload para Cloudinary:', error);
    if (statusEl) {
      statusEl.textContent = error.message || 'Falha no envio da imagem.';
      statusEl.style.color = 'var(--danger)';
    }
    notify(error.message || 'Erro ao enviar imagem para o Cloudinary.', 'error');
    event.target.value = '';
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

/**
 * Salva as informações gerais, cronograma automático, limite de vagas e status do Coffee Break no Firebase
 */
async function handleSalvarEventoSubmit(event) {
  event.preventDefault();

  const nomeInput = document.getElementById('org-evento-nome');
  const descInput = document.getElementById('org-evento-descricao');
  const dataInput = document.getElementById('org-evento-data');
  const localInput = document.getElementById('org-evento-local');
  const inicioInput = document.getElementById('org-inscricao-inicio');
  const fimInput = document.getElementById('org-inscricao-fim');
  const vagasInput = document.getElementById('org-evento-vagas');
  const bannerUrlInput = document.getElementById('org-evento-banner-url');
  const abertasCheckbox = document.getElementById('org-evento-abertas');
  const temCoffeeCheckbox = document.getElementById('org-tem-coffee');
  const coffeeLiberadoCheckbox = document.getElementById('org-coffee-liberado');
  const saveBtn = document.getElementById('btn-salvar-evento');

  const nome = (nomeInput?.value || '').trim();
  if (!nome) {
    notify('Informe o nome do evento.', 'warning');
    nomeInput?.focus();
    return;
  }

  const inscricaoInicio = (inicioInput?.value || '').trim();
  const inscricaoFim = (fimInput?.value || '').trim();

  if (inscricaoInicio && inscricaoFim) {
    const dtInicio = new Date(inscricaoInicio);
    const dtFim = new Date(inscricaoFim);
    if (!Number.isNaN(dtInicio.getTime()) && !Number.isNaN(dtFim.getTime()) && dtFim <= dtInicio) {
      notify('A data/hora de encerramento deve ser posterior à data/hora de abertura.', 'warning');
      fimInput?.focus();
      return;
    }
  }

  const vagasMaximas = Math.max(0, parseInt(vagasInput?.value || '0', 10) || 0);
  const bannerUrl =
    (bannerUrlInput?.value || '').trim() || CLOUDINARY_CONFIG.fallbackImage;
  const temCoffeeBreak = temCoffeeCheckbox ? Boolean(temCoffeeCheckbox.checked) : false;
  const coffeeBreakLiberado =
    temCoffeeBreak && coffeeLiberadoCheckbox ? Boolean(coffeeLiberadoCheckbox.checked) : false;

  const payload = {
    nome,
    descricao: (descInput?.value || '').trim(),
    data: (dataInput?.value || '').trim(),
    local: (localInput?.value || '').trim(),
    inscricaoInicio,
    inscricaoFim,
    vagasMaximas,
    totalInscritos: state.participantes.length,
    bannerUrl,
    inscricoesAbertas: abertasCheckbox ? Boolean(abertasCheckbox.checked) : true,
    temCoffeeBreak,
    coffeeBreakLiberado
  };

  const originalHtml = saveBtn ? saveBtn.innerHTML : '';
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Salvando...';
  }

  try {
    await salvarEventoInfo(payload);
    notify('Configurações do evento salvas com sucesso!', 'success');
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao salvar configurações do evento:', error);
    notify('Erro ao salvar configurações no banco de dados.', 'error');
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.innerHTML = originalHtml || 'Salvar Configurações do Evento';
    }
  }
}

/**
 * Lê e analisa o arquivo CSV exportado do Google Forms antes de gravar no banco
 */
async function handleFormsFileSelect(event) {
  const file = event.target.files?.[0];
  const previewBox = document.getElementById('org-import-preview');
  state.importacaoPendente = null;

  if (!file || !previewBox) {
    if (previewBox) previewBox.classList.add('hidden');
    return;
  }

  previewBox.classList.remove('hidden');
  previewBox.innerHTML = '<p class="form-help">Analisando planilha do Google Forms...</p>';

  try {
    const analise = await processarArquivoGoogleForms(file, state.participantes);
    state.importacaoPendente = analise;

    const {
      totalLinhasLidas,
      novosParticipantes,
      duplicadosIgnorados,
      linhasInvalidas,
      colunasDetectadas
    } = analise;

    const colunasResumo = [
      colunasDetectadas.nome ? `Nome: "${colunasDetectadas.nome}"` : null,
      colunasDetectadas.email ? `E-mail: "${colunasDetectadas.email}"` : null,
      colunasDetectadas.documento ? `Documento: "${colunasDetectadas.documento}"` : null
    ]
      .filter(Boolean)
      .join(' | ');

    previewBox.innerHTML = `
      <div style="margin-bottom:0.65rem;">
        <strong style="color:var(--primary);">Prévia da Importação (${escapeHtml(file.name)})</strong>
        <p class="form-help" style="margin-top:0.2rem;">
          Colunas identificadas: ${escapeHtml(colunasResumo || 'Padrão')}
        </p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.9rem;">
        <span class="badge badge-neutral">Linhas lidas: ${totalLinhasLidas}</span>
        <span class="badge badge-success">Novos válidos: ${novosParticipantes.length}</span>
        <span class="badge badge-warning">Duplicados ignorados: ${duplicadosIgnorados}</span>
        ${
          linhasInvalidas > 0
            ? `<span class="badge badge-danger">Incompletos ignorados: ${linhasInvalidas}</span>`
            : ''
        }
      </div>
      <div style="display:flex;gap:0.6rem;flex-wrap:wrap;">
        <button
          type="button"
          id="btn-confirmar-importacao-forms"
          class="btn btn-success btn-sm"
          ${novosParticipantes.length === 0 ? 'disabled' : ''}
        >
          Importar ${novosParticipantes.length} Participante(s)
        </button>
        <button type="button" id="btn-cancelar-importacao-forms" class="btn btn-secondary btn-sm">
          Cancelar
        </button>
      </div>
    `;

    const btnConfirmar = document.getElementById('btn-confirmar-importacao-forms');
    const btnCancelar = document.getElementById('btn-cancelar-importacao-forms');

    if (btnConfirmar) {
      btnConfirmar.addEventListener('click', handleConfirmarImportacaoForms);
    }
    if (btnCancelar) {
      btnCancelar.addEventListener('click', () => {
        state.importacaoPendente = null;
        event.target.value = '';
        previewBox.classList.add('hidden');
        previewBox.innerHTML = '';
      });
    }
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao ler CSV do Google Forms:', error);
    previewBox.innerHTML = `
      <p style="color:var(--danger);font-weight:600;">
        ${escapeHtml(error.message || 'Não foi possível ler o arquivo CSV informado.')}
      </p>
    `;
    notify(error.message || 'Erro ao processar arquivo CSV.', 'error');
  }
}

/**
 * Grava no Firebase os participantes validados da planilha do Google Forms
 */
async function handleConfirmarImportacaoForms() {
  const pendente = state.importacaoPendente;
  if (!pendente || !Array.isArray(pendente.novosParticipantes) || pendente.novosParticipantes.length === 0) {
    notify('Nenhum participante novo para importar.', 'warning');
    return;
  }

  const btnConfirmar = document.getElementById('btn-confirmar-importacao-forms');
  const fileInput = document.getElementById('org-forms-file');
  const previewBox = document.getElementById('org-import-preview');

  if (btnConfirmar) {
    btnConfirmar.disabled = true;
    btnConfirmar.textContent = 'Importando para o banco...';
  }

  try {
    const resultado = await importarParticipantesEmLote(pendente.novosParticipantes);
    notify(
      `${resultado.inseridos} participante(s) importado(s) do Google Forms com sucesso!`,
      'success'
    );

    state.importacaoPendente = null;
    if (fileInput) fileInput.value = '';
    if (previewBox) {
      previewBox.classList.add('hidden');
      previewBox.innerHTML = '';
    }
  } catch (error) {
    console.error('[HOLOC Eventos] Erro ao gravar importação em lote:', error);
    notify('Erro ao salvar participantes importados no Firebase.', 'error');
    if (btnConfirmar) {
      btnConfirmar.disabled = false;
      btnConfirmar.textContent = `Importar ${pendente.novosParticipantes.length} Participante(s)`;
    }
  }
}

/**
 * Encerra o evento atual e limpa apenas o nó holoc_credenciamento/evento_ativo
 */
function handleEncerrarEventoClick() {
  const executarLimpeza = async () => {
    const btnEncerrar = document.getElementById('btn-encerrar-evento');
    if (btnEncerrar) {
      btnEncerrar.disabled = true;
      btnEncerrar.textContent = 'Encerrando e limpando...';
    }

    try {
      await encerrarELimparEvento();
      const fileInput = document.getElementById('org-forms-file');
      const bannerFileInput = document.getElementById('org-evento-banner-file');
      const previewBox = document.getElementById('org-import-preview');
      const uploadStatus = document.getElementById('org-upload-status');

      if (fileInput) fileInput.value = '';
      if (bannerFileInput) bannerFileInput.value = '';
      if (previewBox) {
        previewBox.classList.add('hidden');
        previewBox.innerHTML = '';
      }
      if (uploadStatus) {
        uploadStatus.textContent = 'Formatos aceitos: JPG, PNG, WEBP ou GIF (tamanho máximo: 5 MB).';
        uploadStatus.style.color = '';
      }

      notify('Evento encerrado! Os dados de credenciamento foram limpos com segurança.', 'success');
    } catch (error) {
      console.error('[HOLOC Eventos] Erro ao encerrar evento:', error);
      notify('Erro ao encerrar o evento. Tente novamente.', 'error');
    } finally {
      if (btnEncerrar) {
        btnEncerrar.disabled = false;
        btnEncerrar.textContent = 'Encerrar Evento e Limpar Dados';
      }
    }
  };

  if (typeof state.openConfirmModal === 'function') {
    state.openConfirmModal({
      title: 'Encerrar Evento e Limpar Dados',
      message:
        'Tem certeza que deseja encerrar o evento atual? Todos os inscritos, presenças e sorteios deste evento serão apagados permanentemente (os demais sistemas do HOLOC permanecem intactos). Recomendamos baixar o backup antes.',
      confirmText: 'Sim, Encerrar e Limpar',
      danger: true,
      onConfirm: executarLimpeza
    });
  } else if (
    window.confirm(
      'ATENÇÃO: Isso apagará todos os inscritos e sorteios do evento atual. Deseja continuar?'
    )
  ) {
    executarLimpeza();
  }
}

/**
 * Inicializa os ouvintes da aba Organização
 */
export function initOrganizacaoModule({ showToast, openConfirmModal } = {}) {
  state.showToast = showToast || null;
  state.openConfirmModal = openConfirmModal || null;

  const formEvento = document.getElementById('form-org-evento');
  const bannerFileInput = document.getElementById('org-evento-banner-file');
  const bannerUrlInput = document.getElementById('org-evento-banner-url');
  const btnResetBanner = document.getElementById('btn-reset-banner');
  const temCoffeeCheckbox = document.getElementById('org-tem-coffee');
  const formsFileInput = document.getElementById('org-forms-file');
  const btnExportarCsv = document.getElementById('btn-org-exportar-csv');
  const btnExportarJson = document.getElementById('btn-org-exportar-json');
  const btnEncerrarEvento = document.getElementById('btn-encerrar-evento');

  if (formEvento) {
    formEvento.addEventListener('submit', handleSalvarEventoSubmit);
  }

  if (bannerFileInput) {
    bannerFileInput.addEventListener('change', handleBannerFileChange);
  }

  if (bannerUrlInput) {
    bannerUrlInput.addEventListener('input', (e) => {
      updateBannerPreview(e.target.value);
    });
  }

  if (btnResetBanner) {
    btnResetBanner.addEventListener('click', () => {
      if (bannerUrlInput) bannerUrlInput.value = '';
      if (bannerFileInput) bannerFileInput.value = '';
      const uploadStatus = document.getElementById('org-upload-status');
      if (uploadStatus) {
        uploadStatus.textContent = 'Formatos aceitos: JPG, PNG, WEBP ou GIF (tamanho máximo: 5 MB).';
        uploadStatus.style.color = '';
      }
      updateBannerPreview(CLOUDINARY_CONFIG.fallbackImage);
    });
  }

  if (temCoffeeCheckbox) {
    temCoffeeCheckbox.addEventListener('change', sincronizarVisibilidadeCoffeeBreak);
  }

  if (formsFileInput) {
    formsFileInput.addEventListener('change', handleFormsFileSelect);
  }

  if (btnExportarCsv) {
    btnExportarCsv.addEventListener('click', () => {
      if (state.participantes.length === 0) {
        notify('Não há participantes cadastrados para exportar.', 'warning');
        return;
      }
      exportarParticipantesCSV(state.participantes, state.eventoInfo.nome);
      notify('Planilha CSV de inscritos baixada!', 'success');
    });
  }

  if (btnExportarJson) {
    btnExportarJson.addEventListener('click', () => {
      exportarBackupCompletoJSON({
        info: state.eventoInfo,
        participantes: state.participantes,
        sorteios: state.sorteios
      });
      notify('Backup completo (JSON) baixado com sucesso!', 'success');
    });
  }

  if (btnEncerrarEvento) {
    btnEncerrarEvento.addEventListener('click', handleEncerrarEventoClick);
  }

  updateOrganizacaoEventoInfo(state.eventoInfo);
}