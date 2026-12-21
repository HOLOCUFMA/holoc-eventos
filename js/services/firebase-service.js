/**
 * ==========================================================================
 * HOLOC Eventos v2.0.0 — Serviço Firebase (Auth Google + RTDB Real)
 * Arquivo: js/services/firebase-service.js
 * ==========================================================================
 */

import {
  ref,
  get,
  set,
  push,
  update,
  remove,
  onValue
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import {
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  deleteUser,
  reauthenticateWithPopup
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  db,
  auth,
  googleProvider,
  FIREBASE_PATHS
} from '../config/firebase-config.js';
import {
  isEmailInstitucional,
  gerarCodigoCurto,
  PAPEIS_CERT,
  TEXTO_CERT_PADRAO
} from '../utils/helpers.js';

export function observarSessao(callback) {
  return onAuthStateChanged(auth, (user) => {
    if (typeof callback === 'function') callback(user || null);
  });
}

export async function loginComGoogle() {
  const cred = await signInWithPopup(auth, googleProvider);
  const perfil = await sincronizarPerfilUsuario(cred.user);
  return { user: cred.user, perfil };
}

export async function sairDaConta() {
  await signOut(auth);
}

export async function obterPapelUsuario(uid) {
  if (!uid) return 'participante';
  try {
    const snap = await get(ref(db, `${FIREBASE_PATHS.roles}/${uid}`));
    if (!snap.exists()) return 'participante';
    const val = snap.val();
    return ['super_admin', 'organizer'].includes(val) ? val : 'participante';
  } catch {
    return 'participante';
  }
}

export async function sincronizarPerfilUsuario(user) {
  if (!user?.uid) return null;
  const userRef = ref(db, `${FIREBASE_PATHS.usuarios}/${user.uid}`);
  const snap = await get(userRef);
  const atual = snap.exists() ? snap.val() : {};

  const perfil = {
    nome: atual.nome || user.displayName || 'Participante',
    email: user.email || atual.email || '',
    fotoUrl: user.photoURL || atual.fotoUrl || '',
    institucional: isEmailInstitucional(user.email || atual.email),
    documento: atual.documento || '',
    vinculo: atual.vinculo || '',
    atualizadoEm: new Date().toISOString()
  };

  await update(userRef, perfil);
  return perfil;
}

export async function salvarDadosPerfil(uid, { nome, documento, vinculo, genero, dataNascimento }) {
  if (!uid) throw new Error('Faça login para salvar seu perfil.');
  await update(ref(db, `${FIREBASE_PATHS.usuarios}/${uid}`), {
    nome: String(nome || '').trim(),
    documento: String(documento || '').trim(),
    vinculo: String(vinculo || '').trim(),
    genero: String(genero || '').trim(),
    dataNascimento: String(dataNascimento || '').trim(),
    atualizadoEm: new Date().toISOString()
  });
}

export async function carregarEventosTodos() {
  const snap = await get(ref(db, FIREBASE_PATHS.eventos));
  if (!snap.exists()) return [];
  const raw = snap.val() || {};
  return Object.entries(raw).map(([id, node]) => ({
    id,
    ...(node?.info || {}),
    totalInscritos: node?.inscricoes ? Object.values(node.inscricoes).filter((i) => !i?.cancelado).length : 0,
    tiposCertificado: node?.tiposCertificado || {},
    sorteios: node?.sorteios ? Object.values(node.sorteios) : []
  }));
}

export async function carregarMeusEventosInscritos(uid, eventos, email = '') {
  if (!uid || !Array.isArray(eventos) || !eventos.length) return [];
  const emailLow = String(email || '').trim().toLowerCase();
  const resultados = [];
  for (const ev of eventos) {
    try {
      const snap = await get(ref(db, `${FIREBASE_PATHS.eventos}/${ev.id}/inscricoes/${uid}`));
      if (snap.exists()) {
        resultados.push({ evento: ev, inscricao: { id: uid, ...snap.val() } });
        continue;
      }
      if (emailLow) {
        const allSnap = await get(ref(db, `${FIREBASE_PATHS.eventos}/${ev.id}/inscricoes`));
        if (allSnap.exists()) {
          const all = allSnap.val() || {};
          const match = Object.entries(all).find(([, v]) => String(v?.email || '').trim().toLowerCase() === emailLow);
          if (match) {
            resultados.push({ evento: ev, inscricao: { id: match[0], ...match[1], vinculadoPorEmail: true } });
          }
        }
      }
    } catch {
      // ignora caso sem permissão de leitura
    }
  }
  return resultados;
}

export async function definirAcessoEquipeEvento(eventoId, uid, permitido) {
  const r = ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/info/equipe/${uid}`);
  if (permitido) await set(r, true);
  else await remove(r);
}

export async function limparSorteiosEvento(eventoId) {
  await remove(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/sorteios`));
}

export async function excluirMinhaContaCompleta(user, eventos) {
  if (!user?.uid) throw new Error('Usuário não autenticado.');
  const uid = user.uid;
  const updates = {};
  updates[`${FIREBASE_PATHS.usuarios}/${uid}`] = null;
  for (const ev of eventos || []) {
    updates[`${FIREBASE_PATHS.eventos}/${ev.id}/inscricoes/${uid}`] = null;
  }
  await update(ref(db), updates);
  try {
    await deleteUser(user);
  } catch (err) {
    if (err?.code === 'auth/requires-recent-login') {
      await reauthenticateWithPopup(user, googleProvider);
      await deleteUser(user);
    } else {
      throw err;
    }
  }
}

export async function criarNovoEvento(dados, user, papel) {
  const eventosRef = ref(db, FIREBASE_PATHS.eventos);
  const novoRef = push(eventosRef);
  const status = papel === 'super_admin' ? 'publicado' : 'pendente_aprovacao';

  const info = {
    titulo: String(dados.titulo || '').trim(),
    categoria: String(dados.categoria || 'Palestras'),
    descricao: String(dados.descricao || '').trim(),
    dataInicio: String(dados.dataInicio || '').trim(),
    inscricoesEncerramEm: String(dados.inscricoesEncerramEm || '').trim(),
    local: String(dados.local || '').trim(),
    mapsUrl: String(dados.mapsUrl || '').trim(),
    bannerUrl: String(dados.bannerUrl || '').trim(),
    vagasMaximas: Math.max(0, Number(dados.vagasMaximas) || 0),
    temCoffeeBreak: Boolean(dados.temCoffeeBreak),
    coffeeBreakLiberado: false,
    isPago: Boolean(dados.isPago),
    valorInscricao: String(dados.valorInscricao || '').trim(),
    pixChave: String(dados.pixChave || '').trim(),
    pagamentoLink: String(dados.pagamentoLink || '').trim(),
    pagamentoInstrucoes: String(dados.pagamentoInstrucoes || '').trim(),
    inscricoesAbertas: true,
    certificadosLiberados: false,
    destaque: false,
    arquivado: false,
    signatarioNome: 'Coordenação HOLOC',
    signatarioCargo: 'Laboratório de Hospitalidade e Lazer • UFMA',
    assinaturaUrl: '',
    ownerUid: user.uid,
    ownerEmail: user.email || '',
    status,
    criadoEm: new Date().toISOString()
  };

  const tiposCertificado = {};
  Object.entries(PAPEIS_CERT).forEach(([k, v]) => {
    tiposCertificado[k] = { ativo: true, horas: v.horas, texto: TEXTO_CERT_PADRAO };
  });

  await set(ref(db, `${FIREBASE_PATHS.eventos}/${novoRef.key}/info`), info);
  await set(ref(db, `${FIREBASE_PATHS.eventos}/${novoRef.key}/tiposCertificado`), tiposCertificado);
  return { id: novoRef.key, ...info, tiposCertificado };
}

export async function atualizarInfoEvento(eventoId, patch) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/info`), {
    ...patch,
    atualizadoEm: new Date().toISOString()
  });
}

export async function atualizarTipoCertificado(eventoId, papelKey, dados) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/tiposCertificado/${papelKey}`), dados);
}

export async function excluirEvento(eventoId) {
  await remove(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}`));
}

export async function inscreverNoEvento(eventoId, user, perfil, isPago = false) {
  const insRef = ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${user.uid}`);
  const snap = await get(insRef);
  if (snap.exists()) return { status: 'already', data: snap.val() };

  const agora = new Date().toISOString();
  const tokenQr = gerarCodigoCurto('QR');
  const registro = {
    uid: user.uid,
    nome: perfil?.nome || user.displayName || 'Participante',
    email: user.email || '',
    documento: perfil?.documento || '',
    tokenQr,
    papelCertificado: 'participante',
    presente: false,
    checkinEm: null,
    coffeeRetirado: false,
    coffeeRetiradoEm: null,
    pagamentoStatus: isPago ? 'pendente' : 'pago',
    pagoEm: isPago ? null : agora,
    inscritoEm: agora
  };

  await set(insRef, registro);
  return { status: 'created', data: registro };
}

export async function cadastrarNaPortaria(eventoId, { nome, email, documento }) {
  const key = `walkin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const agora = new Date().toISOString();
  const registro = {
    uid: key,
    nome: String(nome || '').trim(),
    email: String(email || '').trim().toLowerCase(),
    documento: String(documento || '').trim(),
    tokenQr: gerarCodigoCurto('QR'),
    papelCertificado: 'participante',
    presente: true,
    checkinEm: agora,
    coffeeRetirado: false,
    coffeeRetiradoEm: null,
    pagamentoStatus: 'pago',
    pagoEm: agora,
    origem: 'portaria',
    inscritoEm: agora
  };
  await set(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${key}`), registro);
  return registro;
}

export async function registrarCheckin(eventoId, uid, presente = true) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${uid}`), {
    presente: Boolean(presente),
    checkinEm: presente ? new Date().toISOString() : null
  });
}

export async function registrarCoffeeBreak(eventoId, uid, retirado = true) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${uid}`), {
    coffeeRetirado: Boolean(retirado),
    coffeeRetiradoEm: retirado ? new Date().toISOString() : null
  });
}

export async function registrarPagamento(eventoId, uid, pago = true) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${uid}`), {
    pagamentoStatus: pago ? 'pago' : 'pendente',
    pagoEm: pago ? new Date().toISOString() : null
  });
}

export async function cancelarMinhaInscricao(eventoId, uid) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${uid}`), {
    cancelado: true,
    canceladoEm: new Date().toISOString()
  });
}

export async function alterarPapelCertificadoInscrito(eventoId, uid, papelCertificado) {
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${uid}`), {
    papelCertificado
  });
}

export async function emitirCertificadosEvento(evento, inscritos) {
  const updates = {};
  const presentes = inscritos.filter((i) => i.presente);
  for (const p of presentes) {
    const codigo = p.codigoCertificado || gerarCodigoCurto('HOL');
    const papelKey = p.papelCertificado || 'participante';
    const tipo = evento.tiposCertificado?.[papelKey] || PAPEIS_CERT[papelKey] || PAPEIS_CERT.participante;
    updates[`${FIREBASE_PATHS.eventos}/${evento.id}/inscricoes/${p.uid || p.id}/codigoCertificado`] = codigo;
    updates[`${FIREBASE_PATHS.certificados}/${codigo}`] = {
      codigo,
      eventoId: evento.id,
      eventoTitulo: evento.titulo,
      nome: p.nome,
      funcao: PAPEIS_CERT[papelKey]?.label || 'Participante',
      horas: tipo.horas || 4,
      data: evento.dataInicio || '',
      emitidoEm: new Date().toISOString()
    };
  }
  updates[`${FIREBASE_PATHS.eventos}/${evento.id}/info/certificadosLiberados`] = true;
  await update(ref(db), updates);
  return presentes.length;
}

export async function validarCertificadoPublico(codigo) {
  const clean = String(codigo || '').trim().toUpperCase();
  if (!clean) return null;
  const snap = await get(ref(db, `${FIREBASE_PATHS.certificados}/${clean}`));
  return snap.exists() ? snap.val() : null;
}

export async function salvarSorteio(eventoId, registro) {
  const r = push(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/sorteios`));
  const completo = { ...registro, id: r.key };
  await set(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/sorteios/${r.key}`), completo);
  return completo;
}

export async function carregarUsuariosAdmin() {
  const snapU = await get(ref(db, FIREBASE_PATHS.usuarios));
  const snapR = await get(ref(db, FIREBASE_PATHS.roles));
  const usuarios = snapU.exists() ? snapU.val() || {} : {};
  const roles = snapR.exists() ? snapR.val() || {} : {};
  return Object.entries(usuarios).map(([uid, info]) => ({
    uid,
    ...info,
    papel: roles[uid] || 'participante'
  }));
}

export async function definirPapelUsuario(uid, papel) {
  if (papel === 'participante') {
    await remove(ref(db, `${FIREBASE_PATHS.roles}/${uid}`));
  } else {
    await set(ref(db, `${FIREBASE_PATHS.roles}/${uid}`), papel);
  }
}

export function observarInscricoesPortaria(eventoId, onUpdate, onError) {
  const r = ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes`);
  return onValue(
    r,
    (snap) => {
      const raw = snap.exists() ? snap.val() || {} : {};
      const lista = Object.entries(raw).map(([id, item]) => ({ id, ...item }));
      onUpdate(lista);
    },
    (err) => {
      if (typeof onError === 'function') onError(err);
    }
  );
}


/* --------------------------------------------------------------------------
   Pesquisa nativa do evento (v2.2.0)
   -------------------------------------------------------------------------- */
export async function carregarPesquisaEvento(eventoId) {
  const snap = await get(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/pesquisa`));
  if (!snap.exists()) return { anonima: false, perguntas: [] };
  const val = snap.val() || {};
  const perguntas = Array.isArray(val.perguntas) ? val.perguntas : Object.values(val.perguntas || {});
  return {
    anonima: Boolean(val.config?.anonima),
    atualizadoEm: val.config?.atualizadoEm || '',
    perguntas: perguntas.filter(Boolean)
  };
}

export async function salvarPesquisaEvento(eventoId, { anonima = false, perguntas = [] }) {
  const limpas = (Array.isArray(perguntas) ? perguntas : []).slice(0, 30).map((q, idx) => ({
    id: String(q.id || `q${idx + 1}`),
    tipo: ['nota', 'unica', 'multipla', 'texto'].includes(q.tipo) ? q.tipo : 'nota',
    titulo: String(q.titulo || '').trim().slice(0, 220),
    opcoes: Array.isArray(q.opcoes)
      ? q.opcoes.map((o) => String(o || '').trim().slice(0, 120)).filter(Boolean).slice(0, 12)
      : [],
    obrigatoria: Boolean(q.obrigatoria)
  })).filter((q) => q.titulo);

  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/pesquisa`), {
    config: { anonima: Boolean(anonima), atualizadoEm: new Date().toISOString() },
    perguntas: limpas
  });
  return { anonima: Boolean(anonima), perguntas: limpas };
}

export async function carregarRespostasPesquisa(eventoId, anonima = false) {
  const node = anonima ? 'respostasAnonimas' : 'respostas';
  const snap = await get(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/pesquisa/${node}`));
  if (!snap.exists()) return [];
  return Object.entries(snap.val() || {}).map(([id, v]) => ({ id, ...(v || {}) }));
}

export async function enviarRespostaPesquisa(eventoId, uid, { respostas, anonima = false, genero = '', faixaEtaria = '', nome = '', email = '' }) {
  const agora = new Date().toISOString();
  if (anonima) {
    const rid = `a_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    await set(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/pesquisa/respostasAnonimas/${rid}`), {
      genero: genero || 'Prefiro não informar',
      faixaEtaria: faixaEtaria || 'Prefiro não informar',
      respostas,
      respondidoEm: agora
    });
  } else {
    await set(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/pesquisa/respostas/${uid}`), {
      nome: String(nome || '').trim(),
      email: String(email || '').trim().toLowerCase(),
      genero: genero || 'Prefiro não informar',
      faixaEtaria: faixaEtaria || 'Prefiro não informar',
      respostas,
      respondidoEm: agora
    });
  }
  await update(ref(db, `${FIREBASE_PATHS.eventos}/${eventoId}/inscricoes/${uid}`), {
    pesquisaRespondida: true,
    pesquisaRespondidaEm: agora
  });
}
