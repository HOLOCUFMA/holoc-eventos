/**
 * ==========================================================================
 * HOLOC Eventos — Serviço de Persistência, Autenticação e Tempo Real (Firebase)
 * Arquivo: js/services/firebase-service.js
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
  FIREBASE_PATHS
} from '../config/firebase-config.js';
import { CLOUDINARY_CONFIG } from '../config/cloudinary-config.js';

function normalizarEmailChave(email) {
  return String(email ?? '').trim().toLowerCase();
}

/**
 * Codifica o e-mail para uso seguro como chave no Firebase Realtime Database
 * (substitui '.' por ',' e caracteres proibidos por '_').
 */
function codificarChaveEmail(email) {
  return normalizarEmailChave(email)
    .replace(/\./g, ',')
    .replace(/[$#[\]/]/g, '_');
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
 * Autentica a equipe / administração via Firebase Authentication (E-mail e Senha)
 */
export async function autenticarAdminEmailSenha(email, senha) {
  const emailLimpo = String(email ?? '').trim();
  const senhaLimpa = String(senha ?? '');

  if (!emailLimpo || !senhaLimpa) {
    throw new Error('Informe o e-mail e a senha de acesso.');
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
      throw new Error('E-mail ou senha incorretos.');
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
    throw new Error('Não foi possível validar as credenciais de acesso.');
  }
}

/**
 * Observa o estado da sessão autenticada no Firebase Authentication
 */
export function observarAuthAdmin(callback) {
  return onAuthStateChanged(auth, (user) => {
    if (typeof callback === 'function') {
      callback(user || null);
    }
  });
}

/**
 * Encerra a sessão autenticada no Firebase Authentication
 */
export async function logoutAdmin() {
  await signOut(auth);
}

/**
 * Escuta apenas as informações públicas do evento ativo (`evento_ativo/info`),
 * sem expor a lista de participantes para visitantes não autenticados.
 */
export function observarEventoInfoPublico({ onInfoChange, onError } = {}) {
  const infoRef = ref(db, FIREBASE_PATHS.eventoInfo);

  const infoPadrao = {
    nome: 'Evento HOLOC / UFMA',
    descricao: 'Credenciamento oficial e sorteio auditável.',
    data: '',
    local: 'UFMA — São Luís, MA',
    bannerUrl: CLOUDINARY_CONFIG.fallbackImage,
    inscricoesAbertas: true,
    temCoffeeBreak: false,
    coffeeBreakLiberado: false,
    inscricaoInicio: '',
    inscricaoFim: '',
    vagasMaximas: 0,
    totalInscritos: 0
  };

  const unsubInfo = onValue(
    infoRef,
    (snapshot) => {
      const dados = snapshot.exists() ? snapshot.val() || {} : {};
      const temCoffeeBreak =
        typeof dados.temCoffeeBreak === 'boolean'
          ? dados.temCoffeeBreak
          : Boolean(dados.coffeeBreakLiberado);

      if (typeof onInfoChange === 'function') {
        onInfoChange({
          ...infoPadrao,
          ...dados,
          temCoffeeBreak,
          coffeeBreakLiberado: temCoffeeBreak && Boolean(dados.coffeeBreakLiberado)
        });
      }
    },
    (error) => {
      console.error('[Firebase] Erro ao observar info do evento:', error);
      if (typeof onError === 'function') onError(error);
    }
  );

  return () => {
    unsubInfo();
  };
}

/**
 * Observa a contagem pública de inscritos (caso permitida nas regras do nó de status),
 * sem expor dados sensíveis. Ignora silenciosamente se restrito.
 */
export function observarContagemPublicaInscritos(onCountChange) {
  const statusRef = ref(db, FIREBASE_PATHS.participantesStatus);

  const unsub = onValue(
    statusRef,
    (snapshot) => {
      const total = snapshot.exists() ? Object.keys(snapshot.val() || {}).length : 0;
      if (typeof onCountChange === 'function') {
        onCountChange(total);
      }
    },
    () => {
      // Fallback silencioso quando apenas consulta individual por ID é habilitada nas regras
    }
  );

  return () => {
    unsub();
  };
}

/**
 * Sincroniza a contagem total de inscritos nos metadados públicos do evento
 * quando uma sessão autenticada da equipe está ativa.
 */
export async function sincronizarContagemInscritosInfo(total) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  await update(ref(db, FIREBASE_PATHS.eventoInfo), {
    totalInscritos: count
  });
}

/**
 * Escuta em tempo real os dados restritos (lista completa de participantes, status de retirada
 * do Coffee Break e sorteios). Deve ser chamado apenas após login confirmado.
 */
export function observarDadosRestritos({
  onParticipantesChange,
  onSorteiosChange,
  onError
} = {}) {
  const participantesRef = ref(db, FIREBASE_PATHS.participantes);
  const statusRef = ref(db, FIREBASE_PATHS.participantesStatus);
  const sorteiosRef = ref(db, FIREBASE_PATHS.sorteios);

  let listaBase = [];
  let mapaStatus = {};
  let carregouBase = false;

  const emitirParticipantesMesclados = () => {
    if (!carregouBase || typeof onParticipantesChange !== 'function') return;

    const mesclados = listaBase.map((p) => {
      const st = mapaStatus[p.id] || {};
      const coffeeRetirado =
        typeof st.coffeeRetirado === 'boolean'
          ? st.coffeeRetirado
          : Boolean(p.coffeeRetirado);
      const coffeeRetiradoEm = coffeeRetirado
        ? st.coffeeRetiradoEm || p.coffeeRetiradoEm || null
        : null;

      return {
        ...p,
        coffeeRetirado,
        coffeeRetiradoEm
      };
    });

    onParticipantesChange(mesclados);
  };

  const unsubParticipantes = onValue(
    participantesRef,
    (snapshot) => {
      listaBase = snapshotParaLista(snapshot);
      carregouBase = true;
      emitirParticipantesMesclados();
    },
    (error) => {
      console.error('[Firebase] Erro ao observar participantes:', error);
      if (typeof onError === 'function') onError(error);
    }
  );

  const unsubStatus = onValue(
    statusRef,
    (snapshot) => {
      mapaStatus = snapshot.exists() ? snapshot.val() || {} : {};
      emitirParticipantesMesclados();
    },
    (error) => {
      console.error('[Firebase] Erro ao observar status público:', error);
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
    unsubParticipantes();
    unsubStatus();
    unsubSorteios();
  };
}

/**
 * Consulta pública individual por E-mail, CPF ou Matrícula usando índices,
 * retornando apenas o status público (nome, presença, sorteio e retirada do coffee break),
 * sem expor CPF completo ou e-mail.
 */
export async function consultarInscricaoPublica(termo) {
  const raw = String(termo ?? '').trim();
  if (!raw) return null;

  const emailIdxKey = codificarChaveEmail(raw);
  const docIdxKey = normalizarDocumentoChave(raw);

  let participanteId = null;

  if (emailIdxKey && raw.includes('@')) {
    const snapEmail = await get(ref(db, `${FIREBASE_PATHS.participantesIdxEmail}/${emailIdxKey}`));
    if (snapEmail.exists()) {
      participanteId = snapEmail.val();
    }
  }

  if (!participanteId && docIdxKey.length >= 5) {
    const snapDoc = await get(ref(db, `${FIREBASE_PATHS.participantesIdxDocumento}/${docIdxKey}`));
    if (snapDoc.exists()) {
      participanteId = snapDoc.val();
    }
  }

  if (!participanteId) return null;

  const snapStatus = await get(ref(db, `${FIREBASE_PATHS.participantesStatus}/${participanteId}`));
  if (!snapStatus.exists()) return null;

  return {
    id: participanteId,
    ...(snapStatus.val() || {})
  };
}

/**
 * Registra a retirada única do Coffee Break no nó público de status do participante
 * (protegido pelas regras do Firebase para permitir apenas 1 baixa quando presente == true).
 */
export async function confirmarRetiradaCoffeeBreak(id) {
  if (!id) throw new Error('ID do participante inválido.');

  const agoraIso = new Date().toISOString();

  await update(ref(db, `${FIREBASE_PATHS.participantesStatus}/${id}`), {
    coffeeRetirado: true,
    coffeeRetiradoEm: agoraIso
  });

  return agoraIso;
}

/**
 * Reativa o ticket do Coffee Break (uso exclusivo da equipe autenticada
 * caso algum participante tenha confirmado a retirada por engano).
 */
export async function liberarTicketCoffeeBreak(id) {
  if (!id) throw new Error('ID do participante inválido.');

  const updates = {};
  updates[`${FIREBASE_PATHS.participantes}/${id}/coffeeRetirado`] = false;
  updates[`${FIREBASE_PATHS.participantes}/${id}/coffeeRetiradoEm`] = null;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}/coffeeRetirado`] = false;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}/coffeeRetiradoEm`] = null;

  await update(ref(db), updates);
}

/**
 * Cadastra um participante verificando duplicidade pelos índices públicos
 * e gravando atomicamente o registro completo, os índices e o status público.
 */
export async function cadastrarParticipante({
  nome,
  email,
  documento,
  origem = 'site',
  presente = false
}) {
  const emailChave = normalizarEmailChave(email);
  const emailIdxKey = codificarChaveEmail(emailChave);
  const docChave = normalizarDocumentoChave(documento);
  const origensValidas = new Set(['site', 'portaria', 'forms']);
  const origemNormalizada = origensValidas.has(origem) ? origem : 'site';

  // Verifica duplicidade via índices sem baixar a lista completa
  let idExistente = null;

  if (emailIdxKey) {
    const snapEmail = await get(ref(db, `${FIREBASE_PATHS.participantesIdxEmail}/${emailIdxKey}`));
    if (snapEmail.exists()) {
      idExistente = snapEmail.val();
    }
  }

  if (!idExistente && docChave.length >= 5) {
    const snapDoc = await get(ref(db, `${FIREBASE_PATHS.participantesIdxDocumento}/${docChave}`));
    if (snapDoc.exists()) {
      idExistente = snapDoc.val();
    }
  }

  if (idExistente) {
    const snapStatus = await get(ref(db, `${FIREBASE_PATHS.participantesStatus}/${idExistente}`));
    const statusData = snapStatus.exists() ? snapStatus.val() : {};
    return {
      status: 'duplicate',
      participante: {
        id: idExistente,
        nome: statusData.nome || String(nome ?? '').trim(),
        documento: docChave,
        presente: Boolean(statusData.presente),
        sorteado: Boolean(statusData.sorteado),
        coffeeRetirado: Boolean(statusData.coffeeRetirado)
      }
    };
  }

  const novoRef = push(ref(db, FIREBASE_PATHS.participantes));
  const agoraIso = new Date().toISOString();

  const novoParticipante = {
    id: novoRef.key,
    nome: String(nome ?? '').trim(),
    email: emailChave,
    documento: docChave,
    origem: origemNormalizada,
    presente: Boolean(presente),
    checkinEm: presente ? agoraIso : null,
    sorteado: false,
    sorteadoEm: null,
    coffeeRetirado: false,
    coffeeRetiradoEm: null,
    criadoEm: agoraIso
  };

  const updates = {};
  updates[`${FIREBASE_PATHS.participantes}/${novoRef.key}`] = novoParticipante;

  if (emailIdxKey) {
    updates[`${FIREBASE_PATHS.participantesIdxEmail}/${emailIdxKey}`] = novoRef.key;
  }
  if (docChave.length >= 5) {
    updates[`${FIREBASE_PATHS.participantesIdxDocumento}/${docChave}`] = novoRef.key;
  }

  updates[`${FIREBASE_PATHS.participantesStatus}/${novoRef.key}`] = {
    nome: novoParticipante.nome,
    presente: novoParticipante.presente,
    checkinEm: novoParticipante.checkinEm,
    sorteado: false,
    sorteadoEm: null,
    coffeeRetirado: false,
    coffeeRetiradoEm: null
  };

  try {
    await update(ref(db), updates);
  } catch (error) {
    // Caso dois cadastros simultâneos colidam na regra !data.exists(), trata como duplicado
    const code = error?.code || '';
    if (code === 'PERMISSION_DENIED' || String(error?.message || '').includes('PERMISSION_DENIED')) {
      return {
        status: 'duplicate',
        participante: {
          nome: novoParticipante.nome,
          documento: docChave,
          presente: false,
          sorteado: false,
          coffeeRetirado: false
        }
      };
    }
    throw error;
  }

  return {
    status: 'created',
    participante: novoParticipante
  };
}

/**
 * Importa múltiplos participantes validados do Google Forms em uma única operação atômica,
 * atualizando também os índices de busca e o nó de status público.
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
    const emailIdxKey = codificarChaveEmail(emailChave);
    const docChave = normalizarDocumentoChave(item.documento);

    if ((emailChave && emailsExistentes.has(emailChave)) || (docChave && docsExistentes.has(docChave))) {
      continue;
    }

    const novoRef = push(participantesRef);
    const key = novoRef.key;
    const nomeLimpo = String(item.nome ?? '').trim();

    updates[`${FIREBASE_PATHS.participantes}/${key}`] = {
      id: key,
      nome: nomeLimpo,
      email: emailChave,
      documento: docChave,
      origem: 'forms',
      presente: false,
      checkinEm: null,
      sorteado: false,
      sorteadoEm: null,
      coffeeRetirado: false,
      coffeeRetiradoEm: null,
      criadoEm: agoraIso
    };

    if (emailIdxKey) {
      updates[`${FIREBASE_PATHS.participantesIdxEmail}/${emailIdxKey}`] = key;
    }
    if (docChave.length >= 5) {
      updates[`${FIREBASE_PATHS.participantesIdxDocumento}/${docChave}`] = key;
    }

    updates[`${FIREBASE_PATHS.participantesStatus}/${key}`] = {
      nome: nomeLimpo,
      presente: false,
      checkinEm: null,
      sorteado: false,
      sorteadoEm: null,
      coffeeRetirado: false,
      coffeeRetiradoEm: null
    };

    if (emailChave) emailsExistentes.add(emailChave);
    if (docChave) docsExistentes.add(docChave);
    inseridos += 1;
  }

  if (inseridos > 0) {
    await update(ref(db), updates);
  }

  return { inseridos };
}

/**
 * Confirma ou desfaz o check-in (presença) no registro completo e no status público
 */
export async function alternarPresencaParticipante(id, presente) {
  if (!id) throw new Error('ID do participante inválido.');

  const statusPresente = Boolean(presente);
  const checkinEm = statusPresente ? new Date().toISOString() : null;

  const updates = {};
  updates[`${FIREBASE_PATHS.participantes}/${id}/presente`] = statusPresente;
  updates[`${FIREBASE_PATHS.participantes}/${id}/checkinEm`] = checkinEm;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}/presente`] = statusPresente;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}/checkinEm`] = checkinEm;

  await update(ref(db), updates);
}

/**
 * Remove um participante específico e limpa suas entradas nos índices e status público
 */
export async function removerParticipante(id) {
  if (!id) throw new Error('ID do participante inválido.');

  const snap = await get(ref(db, `${FIREBASE_PATHS.participantes}/${id}`));
  const dados = snap.exists() ? snap.val() : null;

  const updates = {};
  updates[`${FIREBASE_PATHS.participantes}/${id}`] = null;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}`] = null;

  if (dados?.email) {
    const emailIdxKey = codificarChaveEmail(dados.email);
    if (emailIdxKey) {
      updates[`${FIREBASE_PATHS.participantesIdxEmail}/${emailIdxKey}`] = null;
    }
  }

  if (dados?.documento) {
    const docIdxKey = normalizarDocumentoChave(dados.documento);
    if (docIdxKey.length >= 5) {
      updates[`${FIREBASE_PATHS.participantesIdxDocumento}/${docIdxKey}`] = null;
    }
  }

  await update(ref(db), updates);
}

/**
 * Atualiza os metadados, prazos, vagas e configurações do evento ativo
 */
export async function salvarEventoInfo(info) {
  const vagasMaximas = Math.max(0, parseInt(info.vagasMaximas, 10) || 0);
  const temCoffeeBreak = Boolean(info.temCoffeeBreak);

  const payload = {
    nome: String(info.nome ?? '').trim(),
    descricao: String(info.descricao ?? '').trim(),
    data: String(info.data ?? '').trim(),
    local: String(info.local ?? '').trim(),
    bannerUrl: String(info.bannerUrl ?? '').trim() || CLOUDINARY_CONFIG.fallbackImage,
    inscricoesAbertas: info.inscricoesAbertas !== false,
    temCoffeeBreak,
    coffeeBreakLiberado: temCoffeeBreak && Boolean(info.coffeeBreakLiberado),
    inscricaoInicio: String(info.inscricaoInicio ?? '').trim(),
    inscricaoFim: String(info.inscricaoFim ?? '').trim(),
    vagasMaximas,
    atualizadoEm: new Date().toISOString()
  };

  if (typeof info.totalInscritos === 'number' && !Number.isNaN(info.totalInscritos)) {
    payload.totalInscritos = Math.max(0, Math.floor(info.totalInscritos));
  }

  await update(ref(db, FIREBASE_PATHS.eventoInfo), payload);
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
 * Marca ou desmarca um participante como já contemplado em sorteio (completo + público)
 */
export async function marcarParticipanteSorteado(id, sorteado = true) {
  if (!id) throw new Error('ID do participante inválido.');

  const status = Boolean(sorteado);
  const sorteadoEm = status ? new Date().toISOString() : null;

  const updates = {};
  updates[`${FIREBASE_PATHS.participantes}/${id}/sorteado`] = status;
  updates[`${FIREBASE_PATHS.participantes}/${id}/sorteadoEm`] = sorteadoEm;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}/sorteado`] = status;
  updates[`${FIREBASE_PATHS.participantesStatus}/${id}/sorteadoEm`] = sorteadoEm;

  await update(ref(db), updates);
}

/**
 * Reinicia o marcador `sorteado` de todos os participantes sem apagar o histórico SHA-256
 */
export async function resetarStatusSorteados(participantes) {
  if (!Array.isArray(participantes) || participantes.length === 0) return;

  const updates = {};
  for (const p of participantes) {
    if (p && p.id && p.sorteado) {
      updates[`${FIREBASE_PATHS.participantes}/${p.id}/sorteado`] = false;
      updates[`${FIREBASE_PATHS.participantes}/${p.id}/sorteadoEm`] = null;
      updates[`${FIREBASE_PATHS.participantesStatus}/${p.id}/sorteado`] = false;
      updates[`${FIREBASE_PATHS.participantesStatus}/${p.id}/sorteadoEm`] = null;
    }
  }

  if (Object.keys(updates).length > 0) {
    await update(ref(db), updates);
  }
}

/**
 * Encerra o evento atual apagando SOMENTE o nó `holoc_credenciamento/evento_ativo`
 * (incluindo participantes, índices, status público, sorteios e info).
 */
export async function encerrarELimparEvento() {
  await remove(ref(db, FIREBASE_PATHS.eventoAtivo));
}