/**
 * ==========================================================================
 * HOLOC Eventos — Serviço de Persistência, Autenticação e Tempo Real (Firebase)
 * Arquivo: js/services/firebase-service.js (9 de 11)
 * ==========================================================================
 */

import {
  ref,
  get,
  push,
  update,
  remove,
  onValue
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  db,
  auth,
  FIREBASE_PATHS,
  DEFAULT_SENHA_NIVEL_1
} from '../config/firebase-config.js';
import { CLOUDINARY_CONFIG } from '../config/cloudinary-config.js';

function normalizarEmailChave(email) {
  return String(email ?? '').trim().toLowerCase();
}

function normalizarDocumentoChave(doc) {
  return String(doc ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/**
 * Converte um snapshot de mapa { id: objeto } do Realtime Database em array
 */
function snapshotParaLista(snapshot) {
  if (!snapshot || !snapshot.exists()) return [];
  const raw = snapshot.val() || {};
  return Object.entries(raw).map(([id, dados]) => ({
    id,
    ...(dados || {})
  }));
}

/**
 * Valida a senha Nível 1 (Equipe de Credenciamento / Sorteio)
 * Consulta `configuracoes/senhaPonto` com fallback para `holocufma`.
 */
export async function validarSenhaNivel1(senhaDigitada) {
  const tentativa = String(senhaDigitada ?? '').trim();
  if (!tentativa) return false;

  try {
    const snap = await get(ref(db, FIREBASE_PATHS.senhaNivel1));
    const senhaBanco = snap.exists() ? String(snap.val() ?? '').trim() : '';
    const senhaValida = senhaBanco || DEFAULT_SENHA_NIVEL_1;
    return tentativa === senhaValida;
  } catch (error) {
    console.warn('[Firebase] Fallback na verificação de senha Nível 1:', error);
    return tentativa === DEFAULT_SENHA_NIVEL_1;
  }
}

/**
 * Autentica o administrador (Nível 2) via Firebase Authentication (E-mail e Senha),
 * seguindo o mesmo padrão de acesso administrativo do Sistema de Chamada e Ponto.
 */
export async function autenticarAdminEmailSenha(email, senha) {
  const emailLimpo = String(email ?? '').trim();
  const senhaLimpa = String(senha ?? '');

  if (!emailLimpo || !senhaLimpa) {
    throw new Error('Informe o e-mail e a senha administrativa.');
  }

  try {
    const credencial = await signInWithEmailAndPassword(auth, emailLimpo, senhaLimpa);
    return credencial.user;
  } catch (error) {
    const code = error?.code || '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found'
    ) {
      throw new Error('E-mail ou senha administrativa incorretos.');
    }
    if (code === 'auth/invalid-email') {
      throw new Error('O formato do e-mail informado é inválido.');
    }
    if (code === 'auth/too-many-requests') {
      throw new Error('Muitas tentativas seguidas. Aguarde alguns instantes e tente novamente.');
    }
    if (code === 'auth/network-request-failed') {
      throw new Error('Falha de conexão ao autenticar. Verifique sua internet.');
    }
    throw new Error('Não foi possível validar as credenciais administrativas.');
  }
}

/**
 * Observa o estado da sessão administrativa no Firebase Authentication
 */
export function observarAuthAdmin(callback) {
  return onAuthStateChanged(auth, (user) => {
    if (typeof callback === 'function') {
      callback(user || null);
    }
  });
}

/**
 * Encerra a sessão administrativa no Firebase Authentication
 */
export async function logoutAdmin() {
  await signOut(auth);
}

/**
 * Escuta em tempo real as informações do evento, participantes e sorteios
 * dentro do nó isolado `holoc_credenciamento/evento_ativo`.
 */
export function observarEventoAtivo({
  onInfoChange,
  onParticipantesChange,
  onSorteiosChange,
  onError
} = {}) {
  const infoRef = ref(db, FIREBASE_PATHS.eventoInfo);
  const participantesRef = ref(db, FIREBASE_PATHS.participantes);
  const sorteiosRef = ref(db, FIREBASE_PATHS.sorteios);

  const infoPadrao = {
    nome: 'Evento HOLOC / UFMA',
    descricao: 'Credenciamento oficial e sorteio auditável.',
    data: '',
    local: 'UFMA — São Luís, MA',
    bannerUrl: CLOUDINARY_CONFIG.fallbackImage,
    inscricoesAbertas: true
  };

  const unsubInfo = onValue(
    infoRef,
    (snapshot) => {
      const dados = snapshot.exists() ? snapshot.val() : {};
      if (typeof onInfoChange === 'function') {
        onInfoChange({
          ...infoPadrao,
          ...(dados || {})
        });
      }
    },
    (error) => {
      console.error('[Firebase] Erro ao observar info do evento:', error);
      if (typeof onError === 'function') onError(error);
    }
  );

  const unsubParticipantes = onValue(
    participantesRef,
    (snapshot) => {
      if (typeof onParticipantesChange === 'function') {
        onParticipantesChange(snapshotParaLista(snapshot));
      }
    },
    (error) => {
      console.error('[Firebase] Erro ao observar participantes:', error);
      if (typeof onError === 'function') onError(error);
    }
  );

  const unsubSorteios = onValue(
    sorteiosRef,
    (snapshot) => {
      if (typeof onSorteiosChange === 'function') {
        onSorteiosChange(snapshotParaLista(snapshot));
      }
    },
    (error) => {
      console.error('[Firebase] Erro ao observar sorteios:', error);
      if (typeof onError === 'function') onError(error);
    }
  );

  return () => {
    unsubInfo();
    unsubParticipantes();
    unsubSorteios();
  };
}

/**
 * Cadastra um participante verificando duplicidade por e-mail ou documento
 */
export async function cadastrarParticipante({
  nome,
  email,
  documento,
  origem = 'site',
  presente = false
}) {
  const participantesRef = ref(db, FIREBASE_PATHS.participantes);
  const snap = await get(participantesRef);
  const existentes = snapshotParaLista(snap);

  const emailChave = normalizarEmailChave(email);
  const docChave = normalizarDocumentoChave(documento);

  const duplicado = existentes.find((p) => {
    const emailMatch = emailChave && normalizarEmailChave(p.email) === emailChave;
    const docMatch = docChave.length >= 5 && normalizarDocumentoChave(p.documento) === docChave;
    return emailMatch || docMatch;
  });

  if (duplicado) {
    return {
      status: 'duplicate',
      participante: duplicado
    };
  }

  const novoRef = push(participantesRef);
  const agoraIso = new Date().toISOString();

  const novoParticipante = {
    id: novoRef.key,
    nome: String(nome ?? '').trim(),
    email: emailChave,
    documento: docChave,
    origem: origem === 'forms' ? 'forms' : 'site',
    presente: Boolean(presente),
    checkinEm: presente ? agoraIso : null,
    sorteado: false,
    sorteadoEm: null,
    criadoEm: agoraIso
  };

  await update(ref(db, `${FIREBASE_PATHS.participantes}/${novoRef.key}`), novoParticipante);

  return {
    status: 'created',
    participante: novoParticipante
  };
}

/**
 * Importa múltiplos participantes validados do Google Forms em uma única operação atômica
 */
export async function importarParticipantesEmLote(listaParticipantes) {
  if (!Array.isArray(listaParticipantes) || listaParticipantes.length === 0) {
    return { inseridos: 0 };
  }

  const participantesRef = ref(db, FIREBASE_PATHS.participantes);
  const snapAtual = await get(participantesRef);
  const existentes = snapshotParaLista(snapAtual);

  const emailsExistentes = new Set(
    existentes.map((p) => normalizarEmailChave(p.email)).filter(Boolean)
  );
  const docsExistentes = new Set(
    existentes.map((p) => normalizarDocumentoChave(p.documento)).filter((d) => d.length >= 5)
  );

  const updates = {};
  const agoraIso = new Date().toISOString();
  let inseridos = 0;

  for (const item of listaParticipantes) {
    const emailChave = normalizarEmailChave(item.email);
    const docChave = normalizarDocumentoChave(item.documento);

    if ((emailChave && emailsExistentes.has(emailChave)) || (docChave && docsExistentes.has(docChave))) {
      continue;
    }

    const novoRef = push(participantesRef);
    const key = novoRef.key;

    updates[key] = {
      id: key,
      nome: String(item.nome ?? '').trim(),
      email: emailChave,
      documento: docChave,
      origem: 'forms',
      presente: false,
      checkinEm: null,
      sorteado: false,
      sorteadoEm: null,
      criadoEm: agoraIso
    };

    if (emailChave) emailsExistentes.add(emailChave);
    if (docChave) docsExistentes.add(docChave);
    inseridos += 1;
  }

  if (inseridos > 0) {
    await update(participantesRef, updates);
  }

  return { inseridos };
}

/**
 * Confirma ou desfaz o check-in (presença) de um participante
 */
export async function alternarPresencaParticipante(id, presente) {
  if (!id) throw new Error('ID do participante inválido.');

  const statusPresente = Boolean(presente);
  await update(ref(db, `${FIREBASE_PATHS.participantes}/${id}`), {
    presente: statusPresente,
    checkinEm: statusPresente ? new Date().toISOString() : null
  });
}

/**
 * Remove um participante específico do evento ativo
 */
export async function removerParticipante(id) {
  if (!id) throw new Error('ID do participante inválido.');
  await remove(ref(db, `${FIREBASE_PATHS.participantes}/${id}`));
}

/**
 * Atualiza os metadados e configurações do evento ativo
 */
export async function salvarEventoInfo(info) {
  await update(ref(db, FIREBASE_PATHS.eventoInfo), {
    nome: String(info.nome ?? '').trim(),
    descricao: String(info.descricao ?? '').trim(),
    data: String(info.data ?? '').trim(),
    local: String(info.local ?? '').trim(),
    bannerUrl: String(info.bannerUrl ?? '').trim() || CLOUDINARY_CONFIG.fallbackImage,
    inscricoesAbertas: info.inscricoesAbertas !== false,
    atualizadoEm: new Date().toISOString()
  });
}

/**
 * Grava o registro auditável de um sorteio realizado
 */
export async function registrarSorteio(registroAuditoria) {
  const sorteiosRef = ref(db, FIREBASE_PATHS.sorteios);
  const novoRef = push(sorteiosRef);

  const registroCompleto = {
    ...registroAuditoria,
    id: novoRef.key
  };

  await update(ref(db, `${FIREBASE_PATHS.sorteios}/${novoRef.key}`), registroCompleto);
  return registroCompleto;
}

/**
 * Marca ou desmarca um participante como já contemplado em sorteio
 */
export async function marcarParticipanteSorteado(id, sorteado = true) {
  if (!id) throw new Error('ID do participante inválido.');

  const status = Boolean(sorteado);
  await update(ref(db, `${FIREBASE_PATHS.participantes}/${id}`), {
    sorteado: status,
    sorteadoEm: status ? new Date().toISOString() : null
  });
}

/**
 * Reinicia o marcador `sorteado` de todos os participantes sem apagar o histórico SHA-256
 */
export async function resetarStatusSorteados(participantes) {
  if (!Array.isArray(participantes) || participantes.length === 0) return;

  const updates = {};
  for (const p of participantes) {
    if (p && p.id && p.sorteado) {
      updates[`${p.id}/sorteado`] = false;
      updates[`${p.id}/sorteadoEm`] = null;
    }
  }

  if (Object.keys(updates).length > 0) {
    await update(ref(db, FIREBASE_PATHS.participantes), updates);
  }
}

/**
 * Encerra o evento atual apagando SOMENTE o nó `holoc_credenciamento/evento_ativo`.
 * Os demais nós do Firebase (ponto, membros, IA, configurações) permanecem intactos.
 */
export async function encerrarELimparEvento() {
  await remove(ref(db, FIREBASE_PATHS.eventoAtivo));
}