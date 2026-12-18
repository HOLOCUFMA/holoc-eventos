/**
 * ==========================================================================
 * HOLOC Eventos v2.0.0 — Configuração do Firebase (Projeto dedicado)
 * Arquivo: js/config/firebase-config.js
 * ==========================================================================
 */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getDatabase } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-database.js';
import { getAuth, GoogleAuthProvider } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

export const APP_VERSION = 'v2.0.0';

export const firebaseConfig = Object.freeze({
  apiKey: 'AIzaSyBGtl1YfjtkLfjy_C8scW--8lhh8RUzv60',
  authDomain: 'holoc-eventos.firebaseapp.com',
  databaseURL: 'https://holoc-eventos-default-rtdb.firebaseio.com',
  projectId: 'holoc-eventos',
  storageBucket: 'holoc-eventos.firebasestorage.app',
  messagingSenderId: '287833915',
  appId: '1:287833915:web:42b5142b3bb533af8ec11e'
});

export const FIREBASE_PATHS = Object.freeze({
  roles: 'roles',
  usuarios: 'usuarios',
  eventos: 'eventos',
  certificados: 'certificados',
  auditoria: 'auditoria'
});

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getDatabase(app);
export const auth = getAuth(app);

// Sem restrição `hd` para aceitar @discente.ufma.br, @ufma.br e contas Google pessoais.
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
