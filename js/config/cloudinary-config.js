/**
 * ==========================================================================
 * HOLOC Eventos — Configuração do Cloudinary (Upload Unsigned)
 * Arquivo: js/config/cloudinary-config.js (3 de 11)
 * ==========================================================================
 */

export const CLOUDINARY_CONFIG = Object.freeze({
  cloudName: 'jqlkmhnj',
  uploadPreset: 'holoc_eventos',
  folder: 'holoc-eventos',
  uploadUrl: 'https://api.cloudinary.com/v1_1/jqlkmhnj/image/upload',
  fallbackImage: 'assets/img/Logo Holoc novo branco.svg',
  maxFileSizeBytes: 5 * 1024 * 1024, // 5 MB
  allowedMimeTypes: [
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif'
  ]
});