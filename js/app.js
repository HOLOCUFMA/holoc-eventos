/**
 * ==========================================================================
 * HOLOC Eventos — Controlador Principal, Navegação, Modais e Autenticação
 * Arquivo: js/app.js
 * ==========================================================================
 */

import {
  autenticarAdminEmailSenha,
  observarAuthAdmin,
  logoutAdmin,
  observarEventoInfoPublico,
  observarContagemPublicaInscritos,
  sincronizarContagemInscritosInfo,
  observarDadosRestritos
} from './services/firebase-service.js';
import {
  initInscricaoModule,
  updateInscricaoEventoInfo,
  updateInscricaoContagemPublica
} from './modules/inscricao.js';
import {
  initCoffeeBreakModule,
  updateCoffeeBreakEventoInfo
} from './modules/coffee-break.js';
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

// Opcional: caso queira restringir a e-mails específicos, liste-os em minúsculo abaixo.
// Deixando vazio ([]), qualquer conta cadastrada por você no Firebase Authentication terá acesso.
const EMAILS_AUTORIZADOS = [];

const PROTECTED_TABS = new Set(['inscritos', 'sorteio', 'organizacao']);

const appState = {
  activeTab: 'inscricao',
  auth: {
    authenticated: false,
    user: null
  },
  eventoInfo: null,
  participantes: [],
  sorteios: [],
  unsubscribeRestritos: null,
  pendingAuthCallback: null,
  pendingConfirm: null
};

function usuarioAutorizado(user) {
  if (!user || !user.email) return false;
  if (EMAILS_AUTORIZADOS.length === 0) return true;
  return EMAILS_AUTORIZADOS.includes(user.email.toLowerCase());
}

/**
 * Atualiza os ícones de cadeado nas abas protegidas e a barra de sessão ativa
 */
function atualizarIconesCadeado() {
  const tabs = document.querySelectorAll('.nav-tab[data-tab]');
  tabs.forEach((tabBtn) => {
    const tabName = tabBtn.dataset.tab;
    if (!PROTECTED_TABS.has(tabName)) return;

    const lockIcon = tabBtn.querySelector('.tab-lock-icon');
    if (!lockIcon) return;

    const desbloqueado = Boolean(appState.auth.authenticated);
    lockIcon.innerHTML = desbloqueado ? SVG_LOCKS.unlocked : SVG_LOCKS.locked;
    lockIcon.title = desbloqueado ? 'Acesso liberado' : 'Acesso restrito';
  });

  const adminBar = document.getElementById('org-admin-session-bar');
  const adminEmailLabel = document.getElementById('org-admin-email-label');
  if (adminBar) {
    adminBar.classList.toggle('hidden', !appState.auth.authenticated);
  }
  if (adminEmailLabel && appState.auth.user) {
    adminEmailLabel.textContent = appState.auth.user.email || 'Equipe HOLOC';
  }
}

/**
 * Exibe ou oculta a aba pública Coffee Break conforme a configuração do evento ativo
 */
function atualizarVisibilidadeAbaCoffeeBreak(temCoffeeBreak) {
  const habilitado = Boolean(temCoffeeBreak);
  const coffeeTabBtn = document.querySelector('.nav-tab[data-tab="coffee-break"]');

  if (coffeeTabBtn) {
    coffeeTabBtn.classList.toggle('hidden', !habilitado);
    coffeeTabBtn.style.display = habilitado ? '' : 'none';
  }

  if (!habilitado && appState.activeTab === 'coffee-break') {
    ativarAbaVisual('inscricao');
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
 * Solicita navegação para uma aba, exigindo login unificado nas abas restritas
 */
function navegarParaAba(tabName) {
  if (tabName === 'coffee-break' && !appState.eventoInfo?.temCoffeeBreak) {
    ativarAbaVisual('inscricao');
    return;
  }

  if (!PROTECTED_TABS.has(tabName) || appState.auth.authenticated) {
    ativarAbaVisual(tabName);
    return;
  }

  abrirModalAutenticacao(() => {
    ativarAbaVisual(tabName);
  });
}

/**
 * Abre o modal unificado de login (E-mail e Senha via Firebase Authentication)
 */
function abrirModalAutenticacao(onAuthorized) {
  if (appState.auth.authenticated) {
    if (typeof onAuthorized === 'function') onAuthorized();
    return;
  }

  const modal = document.getElementById('modal-auth');
  const emailInputEl = document.getElementById('auth-email-input');
  const passInputEl = document.getElementById('auth-password-input');
  const errorEl = document.getElementById('auth-error-msg');
  const submitBtn = document.getElementById('btn-auth-submit');

  if (!modal) return;

  appState.pendingAuthCallback = typeof onAuthorized === 'function' ? onAuthorized : null;

  if (emailInputEl) emailInputEl.value = '';
  if (passInputEl) passInputEl.value = '';
  if (submitBtn) submitBtn.textContent = 'Entrar';
  if (errorEl) {
    errorEl.classList.add('hidden');
    errorEl.textContent = '';
  }

  modal.classList.remove('hidden');

  setTimeout(() => {
    emailInputEl?.focus();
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
  appState.pendingAuthCallback = null;
}

/**
 * Processa a submissão do modal de login unificado
 */
async function handleAuthFormSubmit(event) {
  event.preventDefault();

  const emailInputEl = document.getElementById('auth-email-input');
  const passInputEl = document.getElementById('auth-password-input');
  const errorEl = document.getElementById('auth-error-msg');
  const submitBtn = document.getElementById('btn-auth-submit');

  const emailDigitado = emailInputEl?.value || '';
  const senhaDigitada = passInputEl?.value || '';

  const exibirErro = (msg) => {
    if (errorEl) {
      errorEl.textContent = msg;
      errorEl.classList.remove('hidden');
    }
  };

  if (!emailDigitado.trim()) {
    exibirErro('Informe o e-mail autorizado.');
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
    const user = await autenticarAdminEmailSenha(emailDigitado, senhaDigitada);

    if (!usuarioAutorizado(user)) {
      await logoutAdmin();
      exibirErro('Esta conta não possui permissão para o painel de eventos.');
      return;
    }

    appState.auth.user = user;
    appState.auth.authenticated = true;
    atualizarIconesCadeado();

    const callback = appState.pendingAuthCallback;
    fecharModalAutenticacao();

    showToast('Acesso liberado com sucesso!', 'success');

    if (typeof callback === 'function') {
      callback();
    }
  } catch (error) {
    console.error('[HOLOC Eventos] Falha na autenticação:', error);
    exibirErro(error.message || 'E-mail ou senha incorretos.');
    if (passInputEl) {
      passInputEl.value = '';
      passInputEl.focus();
    }
  } finally {
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = originalText || 'Entrar';
    }
  }
}

/**
 * Ativa ou desativa a sincronização em tempo real dos dados sensíveis conforme o login
 */
function sincronizarListenersRestritos(ativar) {
  if (!ativar) {
    if (typeof appState.unsubscribeRestritos === 'function') {
      appState.unsubscribeRestritos();
      appState.unsubscribeRestritos = null;
    }
    appState.participantes = [];
    appState.sorteios = [];
    updateInscritosParticipantes([]);
    updateSorteioDados({ participantes: [], sorteios: [] });
    updateOrganizacaoDados({ participantes: [], sorteios: [] });
    return;
  }

  if (typeof appState.unsubscribeRestritos === 'function') {
    return;
  }

  appState.unsubscribeRestritos = observarDadosRestritos({
    onParticipantesChange: (participantes) => {
      appState.participantes = participantes;
      atualizarStatusConexao(true);
      updateInscricaoContagemPublica(participantes.length);
      updateInscritosParticipantes(participantes);
      updateSorteioDados({
        participantes,
        sorteios: appState.sorteios
      });
      updateOrganizacaoDados({
        participantes,
        sorteios: appState.sorteios
      });

      if (
        appState.eventoInfo &&
        Number(appState.eventoInfo.totalInscritos) !== participantes.length
      ) {
        sincronizarContagemInscritosInfo(participantes.length).catch(() => {});
      }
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
      showToast('Atenção: instabilidade ao sincronizar a lista de inscritos.', 'warning');
    }
  });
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
 * Configura ouvintes globais de navegação, modais e sessão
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

  // Botão de encerrar sessão na aba Organização
  const btnAdminLogout = document.getElementById('btn-admin-logout');
  if (btnAdminLogout) {
    btnAdminLogout.addEventListener('click', async () => {
      try {
        await logoutAdmin();
        appState.auth.authenticated = false;
        appState.auth.user = null;
        sincronizarListenersRestritos(false);
        atualizarIconesCadeado();
        ativarAbaVisual('inscricao');
        showToast('Sessão encerrada com sucesso.', 'info');
      } catch (error) {
        console.error('[HOLOC Eventos] Erro ao encerrar sessão:', error);
        showToast('Não foi possível encerrar a sessão.', 'error');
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

  // Modal de Política de Privacidade e Termos de Uso (LGPD)
  const modalLgpd = document.getElementById('modal-lgpd');
  const openLgpdTriggers = document.querySelectorAll('[data-open-lgpd]');
  const closeLgpdTriggers = document.querySelectorAll('[data-close-lgpd]');

  openLgpdTriggers.forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      if (modalLgpd) modalLgpd.classList.remove('hidden');
    });
  });

  closeLgpdTriggers.forEach((el) => {
    el.addEventListener('click', () => {
      if (modalLgpd) modalLgpd.classList.add('hidden');
    });
  });

  if (modalLgpd) {
    modalLgpd.addEventListener('click', (e) => {
      if (e.target === modalLgpd) modalLgpd.classList.add('hidden');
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
      if (modalLgpd && !modalLgpd.classList.contains('hidden')) {
        modalLgpd.classList.add('hidden');
      }
    }
  });
}

/**
 * Inicialização principal da aplicação HOLOC Eventos
 */
function bootstrapApp() {
  bindGlobalUI();
  atualizarIconesCadeado();
  atualizarVisibilidadeAbaCoffeeBreak(false);

  const requestAuth = (onAuthorized) => abrirModalAutenticacao(onAuthorized);

  // Inicializa os módulos funcionais
  initInscricaoModule({ showToast });

  initCoffeeBreakModule({
    showToast,
    openConfirmModal
  });

  initInscritosModule({
    showToast,
    requestLevel2Auth: requestAuth,
    openConfirmModal
  });

  initSorteioModule({
    showToast,
    requestLevel2Auth: requestAuth,
    openConfirmModal
  });

  initOrganizacaoModule({
    showToast,
    openConfirmModal
  });

  // Observa estado de autenticação e só carrega listas restritas quando autenticado
  observarAuthAdmin((user) => {
    const autorizado = usuarioAutorizado(user);
    appState.auth.user = autorizado ? user : null;
    appState.auth.authenticated = autorizado;
    atualizarIconesCadeado();
    sincronizarListenersRestritos(autorizado);

    if (!autorizado && PROTECTED_TABS.has(appState.activeTab)) {
      ativarAbaVisual('inscricao');
    }
  });

  // Escuta pública apenas das informações do evento ativo (`evento_ativo/info`)
  observarEventoInfoPublico({
    onInfoChange: (info) => {
      appState.eventoInfo = info;
      atualizarStatusConexao(true);
      atualizarVisibilidadeAbaCoffeeBreak(info?.temCoffeeBreak);
      updateInscricaoEventoInfo(info);
      updateCoffeeBreakEventoInfo(info);
      updateInscritosEventoInfo(info);
      updateSorteioEventoInfo(info);
      updateOrganizacaoEventoInfo(info);
    },
    onError: () => {
      atualizarStatusConexao(false);
      showToast('Atenção: instabilidade na conexão com o banco de dados.', 'warning');
    }
  });

  // Observa contagem pública para calcular vagas disponíveis em tempo real
  observarContagemPublicaInscritos((total) => {
    updateInscricaoContagemPublica(total);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapApp);
} else {
  bootstrapApp();
}