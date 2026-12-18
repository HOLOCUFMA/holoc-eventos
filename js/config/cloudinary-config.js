/**
 * ==========================================================================
 * HOLOC Eventos v2.0.0 — Configuração do Cloudinary (Upload Unsigned)
 * Arquivo: js/config/cloudinary-config.js
 * ==========================================================================
 */

export const CLOUDINARY_CONFIG = Object.freeze({
  cloudName: 'jqlkmhnj',
  uploadPreset: 'holoc_eventos',
  folder: 'holoc-eventos',
  uploadUrl: 'https://api.cloudinary.com/v1_1/jqlkmhnj/image/upload',
  fallbackImage: 'assets/img/Logo Holoc novo branco.svg',
  maxFileSizeBytes: 5 * 1024 * 1024,
  allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
});

export function otimizarUrlCloudinary(url, width = 1200) {
  if (!url || typeof url !== 'string') return CLOUDINARY_CONFIG.fallbackImage;
  if (!url.includes('res.cloudinary.com') || url.includes('/f_auto,')) return url;
  return url.replace('/upload/', `/upload/f_auto,q_auto,w_${width}/`);
}
