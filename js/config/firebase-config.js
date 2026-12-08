/**
 * ==========================================================================
 * HOLOC Eventos — Configuração e Inicialização do Firebase (DB + Auth)
 * Arquivo: js/config/firebase-config.js (4 de 11)
 * ==========================================================================
 */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

export const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyBVXgtWCflU3lcnOF0hPa_xVgzHxLRJq3I',
  authDomain: 'holocponto.firebaseapp.com',
  databaseURL: 'https://holocponto-default-rtdb.firebaseio.com',
  projectId: 'holocponto',
  storageBucket: 'holocponto.firebasestorage.app',
  messagingSenderId: '956673310647',
  appId: '1:956673310647:web:10153381174019f0a27232',
  measurementId: 'G-CED10ERX1H'
});

// Caminhos isolados no Realtime Database (sem interferir nos demais projetos do HOLOC)
export const FIREBASE_PATHS = Object.freeze({
  root: 'holoc_credenciamento',
  eventoAtivo: 'holoc_credenciamento/evento_ativo',
  eventoInfo: 'holoc_credenciamento/evento_ativo/info',
  participantes: 'holoc_credenciamento/evento_ativo/participantes',
  sorteios: 'holoc_credenciamento/evento_ativo/sorteios',
  senhaNivel1: 'configuracoes/senhaPonto'
});

export const DEFAULT_SENHA_NIVEL_1 = 'holocufma';

// Inicializa o app Firebase de forma segura (evitando duplicidade de instância)
export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);