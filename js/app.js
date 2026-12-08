/**
 * ==========================================================================
 * HOLOC Eventos — Controlador Principal, Navegação, Modais e Autenticação
 * Arquivo: js/app.js (10 de 11)
 * ==========================================================================
 */

import {
  validarSenhaNivel1,
  autenticarAdminEmailSenha,
  observarAuthAdmin,
  logoutAdmin,
  observarEventoAtivo
} from './services/firebase-service.js';
import {
  initInscricaoModule,
  updateInscricaoEventoInfo,
  updateInscricaoParticipantes
} from './modules/inscricao.js';
import {
  initInscritosModule,
  updateInscritosEventoInfo,
  updateInscritosParticipantes
} from './modules/inscritos.js';
import {
  initSorteioModule,
  updateSorteioEventoInfo,
  updateSorteioDados
} from './modules/sorteio.js';
import {
  initOrganizacaoModule,
  updateOrganizacaoEventoInfo,
  updateOrganizacaoDados
} from './modules/organizacao.js';

const SVG_LOCKS = Object.freeze({
  locked:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>',
  unlocked:
    '<svg class="icon-svg icon-svg-sm" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"></rect><path d="M7 11V7a5 5 0 0 1 9.9-1"></path></svg>'
});

const SESSION_KEY_LEVEL_1 = 'holoc_eventos_auth_l1';

const TAB_ACCESS_LEVEL = Object.freeze({
  inscricao: 0,
  inscritos: 1,
  sorteio: 1,
  organizacao: 2
});

const appState = {
  activeTab: 'inscricao',
  auth: {
    level1: false,
    level2: false,
    adminUser: null
  },
  eventoInfo: null,
  participantes: [],
  sorteios: [],
  pendingAuth: null,
  pendingConfirm: null
};

/**
 * Carrega a permissão de Nível 1 (Equipe) da sessão atual do navegador
 */
function carregarSessaoNivel1() {
  try {
    appState.auth.level1 = sessionStorage.getItem(SESSION_KEY_LEVEL_1) === 'true';
  } catch {
    // Ignora restrições de storage em navegação privada estrita
  }
}

function salvarSessaoNivel1() {
  try {
    sessionStorage.setItem(SESSION_KEY_LEVEL_1, 'true');
  } catch {
    // Ignora restrições de storage
  }
}

/**
 * Verifica se o usuário possui permissão para o nível solicitado
 * (Administrador autenticado no Nível 2 também possui acesso automático ao Nível 1)
 */
function possuiPermissaoNivel(nivel) {
  if (nivel <= 0) return true;
  if (nivel === 1) return Boolean(appState.auth.level1 || appState.auth.level2);
  if (nivel === 2) return Boolean(appState.auth.level2);
  return false;
}

/**
 * Atualiza os ícones vetoriais de cadeado nas abas protegidas
 */
function atualizarIconesCadeado() {
  const tabs = document.querySelectorAll('.nav-tab[data-tab]');
  tabs.forEach((tabBtn) => {
    const tabName = tabBtn.dataset.tab;
    const nivelNecessario = TAB_ACCESS_LEVEL[tabName] ?? 0;
    const lockIcon = tabBtn.querySelector('.tab-lock-icon');

    if (!lockIcon || nivelNecessario === 0) return;

    const desbloqueado = possuiPermissaoNivel(nivelNecessario);
    lockIcon.innerHTML = desbloqueado ? SVG_LOCKS.unlocked : SVG_LOCKS.locked;
    lockIcon.title = desbloqueado ? 'Acesso liberado' : 'Acesso restrito';
  });

  const adminBar = document.getElementById('org-admin-session-bar');
  const adminEmailLabel = document.getElementById('org-admin-email-label');
  if (adminBar) {
    adminBar.classList.toggle('hidden', !appState.auth.level2);
  }
  if (adminEmailLabel && appState.auth.adminUser) {
    adminEmailLabel.textContent = appState.auth.adminUser.email || 'Administrador HOLOC';
  }
}

/**
 * Exibe notificações flutuantes (Toast) no canto inferior da tela
 */
export function showToast(message, type = 'info', durationMs = 4200) {
  const container = document.getElementById('toast-container');
  if (!container || !message) return;

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');
  toast.textContent = String(message);

  container.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(8px)';
    toast.style.transition = 'opacity 0.22s ease, transform 0.22s ease';
    setTimeout(() => {
      if (toast.parentNode === container) {
        container.removeChild(toast);
      }
    }, 230);
  }, durationMs);
}

/**
 * Alterna visualmente a aba ativa
 */
function ativarAbaVisual(tabName) {
  appState.activeTab = tabName;

  const navButtons = document.querySelectorAll('.nav-tab[data-tab]');
  navButtons.forEach((btn) => {
    const isCurrent = btn.dataset.tab === tabName;
    btn.classList.toggle('active', isCurrent);
    btn.setAttribute('aria-selected', isCurrent ? 'true' : 'false');
  });

  const panels = document.querySelectorAll('.tab-panel');
  panels.forEach((panel) => {
    const isCurrent = panel.id === `tab-${tabName}`;
    panel.classList.toggle('active', isCurrent);
  });
}

/**
 * Solicita navegação para uma aba, exigindo autenticação Nível 1 ou Nível 2 quando necessário
 */
function navegarParaAba(tabName) {
  const nivelNecessario = TAB_ACCESS_LEVEL[tabName] ?? 0;

  if (possuiPermissaoNivel(nivelNecessario)) {
    ativarAbaVisual(tabName);
    return;
  }

  abrirModalAutenticacao(nivelNecessario, () => {
    ativarAbaVisual(tabName);
  });
}

/**
 * Abre o modal de autenticação:
 * - Nível 2: Acesso Administrativo (E-mail + Senha via Firebase Auth, igual ao Sistema de Ponto)
 * - Nível 1: Acesso da Equipe de Credenciamento (Senha de Segurança do HOLOC)
 */
function abrirModalAutenticacao(nivel, onAuthorized) {
  if (possuiPermissaoNivel(nivel)) {
    if (typeof onAuthorized === 'function') onAuthorized();
    return;
  }

  const modal = document.getElementById('modal-auth');
  const titleEl = document.getElementById('modal-auth-title');
  const descEl = document.getElementById('modal-auth-desc');
  const emailGroupEl = document.getElementById('auth-email-group');
  const emailInputEl = document.getElementById('auth-email-input');
  const passInputEl = document.getElementById('auth-password-input');
  const errorEl = document.getElementById('auth-error-msg');
  const submitBtn = document.getElementById('btn-auth-submit');

  if (!modal) return;

  appState.pendingAuth = {
    nivel,
    onAuthorized
  };

  const isNivel2 = nivel === 2;

  if (titleEl) {
    titleEl.textContent = isNivel2 ? 'Acesso Administrativo' : 'Acesso da Equipe';
  }

  if (descEl) {
    descEl.textContent = isNivel2
      ? 'Entre com as credenciais autorizadas do HOLOC.'
      : 'Informe a senha de segurança da equipe de credenciamento do HOLOC.';
  }

  if (emailGroupEl) {
    emailGroupEl.classList.toggle('hidden', !isNivel2);
  }

  if (emailInputEl) {
    emailInputEl.required = isNivel2;
    emailInputEl.value = '';
  }

  if (passInputEl) {
    passInputEl.value = '';
  }

  if (submitBtn) {
    submitBtn.textContent = isNivel2 ? 'Entrar' : 'Desbloquear';
  }

  if (errorEl) {
    errorEl.classList.add('hidden');
    errorEl.textContent = '';
  }

  modal.classList.remove('hidden');

  setTimeout(() => {
    if (isNivel2 && emailInputEl) {
      emailInputEl.focus();
    } else {
      passInputEl?.focus();
    }
  }, 50);
}

function fecharModalAutenticacao() {
  const modal = document.getElementById('modal-auth');
  const emailInputEl = document.getElementById('auth-email-input');
  const passInputEl = document.getElementById('auth-password-input');
  const errorEl = document.getElementById('auth-error-msg');

  if (modal) modal.classList.add('hidden');
  if (emailInputEl) emailInputEl.value = '';
  if (passInputEl) passInputEl.value = '';
  if (errorEl) {
    errorEl.classList.add('hidden');
    errorEl.textContent = '';
  }
  appState.pendingAuth = null;
}

/**
 * Processa a submissão do modal de autenticação (Nível 1 ou Nível 2)
 */
async function handleAuthFormSubmit(event) {
  event.preventDefault();

  const pending = appState.pendingAuth;
  if (!pending) return;

  const emailInputEl = document.getElementById('auth-email-input');
  const passInputEl = document.getElementById('auth-password-input');
  const errorEl = document.getElementById('auth-error-msg');
  const submitBtn = document.getElementById('btn-auth-submit');

  const isNivel2 = pending.nivel === 2;
  const emailDigitado = emailInputEl?.value || '';
  const senhaDigitada = passInputEl?.value || '';

  const exibirErro = (msg) => {
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.classList.remove('hidden');
    }
  };

  if (isNivel2 && !emailDigitado.trim()) {
    exibirErro('Informe o e-mail administrativo autorizado.');
    emailInputEl?.focus();
    return;
  }

  if (!senhaDigitada.trim()) {
    exibirErro('Informe a senha de acesso.');
    passInputEl?.focus();
    return;
  }

  const originalText = submitBtn ? submitBtn.textContent : '';
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.textContent = 'Autenticando...';
  }

  try {
    if (isNivel2) {
      const user = await autenticarAdminEmailSenha(emailDigitado, senhaDigitada);
      appState.auth.adminUser = user;
      appState.auth.level2 = true;
      appState.auth.level1 = true;
      salvarSessaoNivel1();
    } else {
      const valida = await validarSenhaNivel1(senhaDigitada);
      if (!valida) {
        exibirErro('Senha de segurança incorreta. Verifique e tente novamente.');
        if (passInputEl) {
          passInputEl.value = '';
          passInputEl.focus();
        }
        return;
      }
      appState.auth.level1 = true;
      salvarSessaoNivel1();
    }

    atualizarIconesCadeado();

    const callback = pending.onAuthorized;
    fecharModalAutenticacao();

    showToast(
      isNivel2
        ? 'Acesso Administrativo liberado com sucesso!'
        : 'Acesso da equipe de credenciamento liberado!',
      'success'
    );

    if (typeof callback === 'function') {
      callback();
    }
  } catch (error) {
    console.error('[HOLOC Eventos] Falha na autenticação:', error);
    exibirErro(error.message || 'Credenciais inválidas ou erro de conexão.');
    if (passInputEl) {
      passInputEl.value = '';
      passInputEl.focus();
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText || (isNivel2 ? 'Entrar' : 'Desbloquear');
    }
  }
}

/**
 * Abre o modal reutilizável de confirmação para ações críticas
 */
export function openConfirmModal({
  title = 'Confirmar Ação',
  message = 'Deseja continuar?',
  confirmText = 'Confirmar',
  danger = false,
  onConfirm = null
} = {}) {
  const modal = document.getElementById('modal-confirm');
  const titleEl = document.getElementById('modal-confirm-title');
  const msgEl = document.getElementById('modal-confirm-message');
  const okBtn = document.getElementById('btn-confirm-ok');

  if (!modal) {
    if (window.confirm(message) && typeof onConfirm === 'function') {
      onConfirm();
    }
    return;
  }

  appState.pendingConfirm = typeof onConfirm === 'function' ? onConfirm : null;

  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (okBtn) {
    okBtn.textContent = confirmText;
    okBtn.className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
  }

  modal.classList.remove('hidden');
}

function fecharModalConfirmacao() {
  const modal = document.getElementById('modal-confirm');
  if (modal) modal.classList.add('hidden');
  appState.pendingConfirm = null;
}

/**
 * Atualiza o indicador pulsante ao vivo no cabeçalho
 */
function atualizarStatusConexao(conectado) {
  const pill = document.getElementById('live-status-pill');
  const textEl = document.getElementById('live-status-text');
  if (!pill || !textEl) return;

  pill.classList.toggle('online', Boolean(conectado));
  textEl.textContent = conectado ? 'Sincronizado ao vivo' : 'Conectando...';
}

/**
 * Configura ouvintes globais de navegação, modais e sessão administrativa
 */
function bindGlobalUI() {
  const navButtons = document.querySelectorAll('.nav-tab[data-tab]');
  navButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetTab = btn.dataset.tab;
      if (targetTab) {
        navegarParaAba(targetTab);
      }
    });
  });

  // Modal de Autenticação
  const formAuth = document.getElementById('form-auth');
  const btnAuthCancel = document.getElementById('btn-auth-cancel');
  const btnAuthClose = document.getElementById('btn-auth-close');
  const modalAuth = document.getElementById('modal-auth');

  if (formAuth) formAuth.addEventListener('submit', handleAuthFormSubmit);
  if (btnAuthCancel) btnAuthCancel.addEventListener('click', fecharModalAutenticacao);
  if (btnAuthClose) btnAuthClose.addEventListener('click', fecharModalAutenticacao);
  if (modalAuth) {
    modalAuth.addEventListener('click', (e) => {
      if (e.target === modalAuth) fecharModalAutenticacao();
    });
  }

  // Botão de encerrar sessão administrativa na aba Organização
  const btnAdminLogout = document.getElementById('btn-admin-logout');
  if (btnAdminLogout) {
    btnAdminLogout.addEventListener('click', async () => {
      try {
        await logoutAdmin();
        appState.auth.level2 = false;
        appState.auth.adminUser = null;
        atualizarIconesCadeado();
        ativarAbaVisual('inscricao');
        showToast('Sessão administrativa encerrada.', 'info');
      } catch (error) {
        console.error('[HOLOC Eventos] Erro ao sair da conta admin:', error);
        showToast('Não foi possível encerrar a sessão administrativa.', 'error');
      }
    });
  }

  // Modal de Confirmação
  const btnConfirmOk = document.getElementById('btn-confirm-ok');
  const btnConfirmCancel = document.getElementById('btn-confirm-cancel');
  const btnConfirmClose = document.getElementById('btn-confirm-close');
  const modalConfirm = document.getElementById('modal-confirm');

  if (btnConfirmOk) {
    btnConfirmOk.addEventListener('click', async () => {
      const action = appState.pendingConfirm;
      fecharModalConfirmacao();
      if (typeof action === 'function') {
        await action();
      }
    });
  }
  if (btnConfirmCancel) btnConfirmCancel.addEventListener('click', fecharModalConfirmacao);
  if (btnConfirmClose) btnConfirmClose.addEventListener('click', fecharModalConfirmacao);
  if (modalConfirm) {
    modalConfirm.addEventListener('click', (e) => {
      if (e.target === modalConfirm) fecharModalConfirmacao();
    });
  }

  // Fechar modais com Escape
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (modalAuth && !modalAuth.classList.contains('hidden')) {
        fecharModalAutenticacao();
      }
      if (modalConfirm && !modalConfirm.classList.contains('hidden')) {
        fecharModalConfirmacao();
      }
    }
  });
}

/**
 * Inicialização principal da aplicação HOLOC Eventos
 */
function bootstrapApp() {
  carregarSessaoNivel1();
  bindGlobalUI();
  atualizarIconesCadeado();

  // Sincroniza estado de login administrativo do Firebase Authentication
  observarAuthAdmin((user) => {
    appState.auth.adminUser = user;
    appState.auth.level2 = Boolean(user);
    if (user) {
      appState.auth.level1 = true;
      salvarSessaoNivel1();
    }
    atualizarIconesCadeado();
  });

  const requestLevel2Auth = (onAuthorized) => abrirModalAutenticacao(2, onAuthorized);

  // Inicializa os 4 módulos funcionais
  initInscricaoModule({ showToast });

  initInscritosModule({
    showToast,
    requestLevel2Auth,
    openConfirmModal
  });

  initSorteioModule({
    showToast,
    requestLevel2Auth,
    openConfirmModal
  });

  initOrganizacaoModule({
    showToast,
    openConfirmModal
  });

  // Conecta aos listeners em tempo real do nó isolado `holoc_credenciamento/evento_ativo`
  observarEventoAtivo({
    onInfoChange: (info) => {
      appState.eventoInfo = info;
      atualizarStatusConexao(true);
      updateInscricaoEventoInfo(info);
      updateInscritosEventoInfo(info);
      updateSorteioEventoInfo(info);
      updateOrganizacaoEventoInfo(info);
    },
    onParticipantesChange: (participantes) => {
      appState.participantes = participantes;
      atualizarStatusConexao(true);
      updateInscricaoParticipantes(participantes);
      updateInscritosParticipantes(participantes);
      updateSorteioDados({
        participantes,
        sorteios: appState.sorteios
      });
      updateOrganizacaoDados({
        participantes,
        sorteios: appState.sorteios
      });
    },
    onSorteiosChange: (sorteios) => {
      appState.sorteios = sorteios;
      atualizarStatusConexao(true);
      updateSorteioDados({
        participantes: appState.participantes,
        sorteios
      });
      updateOrganizacaoDados({
        participantes: appState.participantes,
        sorteios
      });
    },
    onError: () => {
      atualizarStatusConexao(false);
      showToast('Atenção: instabilidade na conexão com o banco de dados.', 'warning');
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}