/**
 * ==========================================================================
 * HOLOC Eventos v2 — Serviço de Upload para Cloudinary (Banners & Assinaturas)
 * Arquivo: js/services/cloudinary-service.js
 * ==========================================================================
 */

import { CLOUDINARY_CONFIG } from '../config/cloudinary-config.js';

function validarImagem(file) {
  if (!file || !(file instanceof Blob)) {
    throw new Error('Selecione um arquivo de imagem válido.');
  }
  const mimeOk = CLOUDINARY_CONFIG.allowedMimeTypes.includes(file.type);
  const extOk = /\.(jpe?g|png|webp|gif)$/i.test(file.name || '');
  if (!mimeOk && !extOk) {
    throw new Error('Formato não suportado. Use JPG, PNG, WEBP ou GIF.');
  }
  if (file.size > CLOUDINARY_CONFIG.maxFileSizeBytes) {
    const maxMb = Math.round(CLOUDINARY_CONFIG.maxFileSizeBytes / (1024 * 1024));
    throw new Error(`A imagem ultrapassa o limite de ${maxMb} MB.`);
  }
}

export async function uploadImagemCloudinary(file) {
  validarImagem(file);

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_CONFIG.uploadPreset);

  const response = await fetch(CLOUDINARY_CONFIG.uploadUrl, {
    method: 'POST',
    body: formData
  });

  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.secure_url) {
    const detalhe = data?.error?.message ? ` (${data.error.message})` : '';
    throw new Error(`Não foi possível enviar a imagem${detalhe}.`);
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id || ''
  };
}
