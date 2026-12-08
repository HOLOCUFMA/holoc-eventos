/**
 * ==========================================================================
 * HOLOC Eventos — Serviço de Upload de Imagens para o Cloudinary
 * Arquivo: js/services/cloudinary-service.js (9 de 15)
 * ==========================================================================
 */

import { CLOUDINARY_CONFIG } from '../config/cloudinary-config.js';

/**
 * Valida o arquivo de imagem antes de enviá-lo ao Cloudinary
 * @param {File} file
 */
function validarArquivoImagem(file) {
  if (!file || !(file instanceof Blob)) {
    throw new Error('Nenhum arquivo de imagem válido foi selecionado.');
  }

  const mimeValido = CLOUDINARY_CONFIG.allowedMimeTypes.includes(file.type);
  const extensaoValida = /\.(jpe?g|png|webp|gif)$/i.test(file.name || '');

  if (!mimeValido && !extensaoValida) {
    throw new Error('Formato não suportado. Envie uma imagem JPG, PNG, WEBP ou GIF.');
  }

  if (file.size > CLOUDINARY_CONFIG.maxFileSizeBytes) {
    const limiteMb = Math.round(CLOUDINARY_CONFIG.maxFileSizeBytes / (1024 * 1024));
    throw new Error(`A imagem ultrapassa o limite máximo de ${limiteMb} MB.`);
  }
}

/**
 * Realiza o upload Unsigned da arte/banner do evento para o Cloudinary
 * O preset `holoc_eventos` já direciona automaticamente para a pasta `holoc-eventos`.
 *
 * @param {File} file Arquivo de imagem selecionado no formulário
 * @returns {Promise<{secureUrl: string, publicId: string, width: number|null, height: number|null}>}
 */
export async function uploadEventoBanner(file) {
  validarArquivoImagem(file);

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_CONFIG.uploadPreset);

  let response;
  try {
    response = await fetch(CLOUDINARY_CONFIG.uploadUrl, {
      method: 'POST',
      body: formData
    });
  } catch (networkError) {
    console.error('[Cloudinary] Falha de rede no upload:', networkError);
    throw new Error('Falha de conexão ao enviar a imagem. Verifique sua internet.');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || !data || !data.secure_url) {
    const motivoApi = data?.error?.message ? ` (${data.error.message})` : '';
    throw new Error(`O Cloudinary recusou o envio da imagem${motivoApi}.`);
  }

  return {
    secureUrl: data.secure_url,
    publicId: data.public_id || '',
    width: data.width || null,
    height: data.height || null
  };
}