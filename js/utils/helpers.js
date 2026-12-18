/**
 * ==========================================================================
 * HOLOC Eventos v2.0.0 — Utilitários (XSS, CSPRNG, SHA-256, CSV/JSON/PDF)
 * Arquivo: js/utils/helpers.js
 * ==========================================================================
 */

export const CATEGORIAS = [
  'Todos',
  'Palestras',
  'Oficinas',
  'Seminários',
  'Extensão',
  'Pesquisa',
  'Com Coffee Break'
];

export const PLACEHOLDERS_CERT = [
  'nome',
  'documento',
  'evento',
  'horas',
  'data',
  'local',
  'funcao',
  'atividade'
];

export const PAPEIS_CERT = {
  participante: { label: 'Participante', horas: 4 },
  palestrante: { label: 'Palestrante', horas: 2 },
  monitor: { label: 'Monitor', horas: 8 },
  organizacao: { label: 'Organização', horas: 12 }
};

export const TEXTO_CERT_PADRAO =
  'Certificamos que {nome}, portador(a) do documento {documento}, participou como {funcao} do evento {evento}, com carga horária de {horas} horas, realizado em {data}, em {local}.';

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatarHoraCurta(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function formatarDataEventoCurta(dataIso, hora = '') {
  if (!dataIso) return 'Data a definir';
  const partes = String(dataIso).split('T');
  const data = partes[0];
  const h = hora || (partes[1] ? partes[1].slice(0, 5) : '');
  const dt = new Date(`${data}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dataIso;
  const fmt = dt.toLocaleDateString('pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: 'short'
  });
  return h ? `${fmt} · ${h}` : fmt;
}

export function formatarDataExtenso(dataIso) {
  if (!dataIso) return 'Data a definir';
  const data = String(dataIso).split('T')[0];
  const dt = new Date(`${data}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dataIso;
  return dt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function isEmailInstitucional(email = '') {
  const lower = String(email).trim().toLowerCase();
  return lower.endsWith('@discente.ufma.br') || lower.endsWith('@ufma.br');
}

export function formatarDocumentoMascarado(doc) {
  const clean = String(doc ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (!clean) return 'Não informado';
  if (/^\d{11}$/.test(clean)) {
    return `${clean.slice(0, 3)}.${clean.slice(3, 6)}.${clean.slice(6, 9)}-${clean.slice(9)}`;
  }
  return clean;
}

/**
 * CSPRNG uniforme com amostragem por rejeição (sem viés de módulo)
 */
export function sortearIndiceSeguro(max) {
  const UINT32_RANGE = 0x100000000;
  if (!Number.isInteger(max) || max < 1) throw new RangeError('max inválido');
  if (max === 1) return 0;
  const buf = new Uint32Array(1);
  const limite = UINT32_RANGE - (UINT32_RANGE % max);
  let val = 0;
  do {
    crypto.getRandomValues(buf);
    val = buf[0];
  } while (val >= limite);
  return val % max;
}

export async function calcularSha256(mensagem) {
  const bytes = new TextEncoder().encode(String(mensagem ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function gerarCodigoCurto(prefixo = 'HOL') {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const arr = new Uint8Array(8);
  crypto.getRandomValues(arr);
  let out = '';
  for (let i = 0; i < arr.length; i += 1) {
    out += chars[arr[i] % chars.length];
  }
  return `${prefixo}-${new Date().getFullYear()}-${out}`;
}

export function preencherTextoCertificado(template, dados) {
  return String(template || TEXTO_CERT_PADRAO)
    .replace(/\{nome\}/g, dados.nome || 'Participante')
    .replace(/\{documento\}/g, formatarDocumentoMascarado(dados.documento))
    .replace(/\{evento\}/g, dados.evento || 'Evento HOLOC / UFMA')
    .replace(/\{horas\}/g, String(dados.horas ?? 4))
    .replace(/\{data\}/g, dados.data || '—')
    .replace(/\{local\}/g, dados.local || 'UFMA — São Luís, MA')
    .replace(/\{funcao\}/g, dados.funcao || 'Participante')
    .replace(/\{atividade\}/g, dados.atividade || '');
}

export function baixarArquivoTexto(nomeArquivo, conteudo, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([conteudo], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nomeArquivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportarInscritosCSV(evento, inscritos) {
  const header = ['Nome', 'E-mail', 'Documento', 'Função', 'Presente', 'Check-in', 'Coffee Break', 'Token QR'];
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = inscritos.map((p) => [
    esc(p.nome),
    esc(p.email),
    esc(p.documento || ''),
    esc(PAPEIS_CERT[p.papelCertificado]?.label || 'Participante'),
    esc(p.presente ? 'Sim' : 'Não'),
    esc(p.checkinEm || ''),
    esc(p.coffeeRetirado ? 'Sim' : 'Não'),
    esc(p.tokenQr || '')
  ].join(','));
  const csv = '\uFEFF' + [header.join(','), ...rows].join('\n');
  baixarArquivoTexto(`inscritos-${evento.id}.csv`, csv, 'text/csv;charset=utf-8');
}

export async function carregarImagemComoDataUrl(url) {
  if (!url) return null;
  try {
    const resp = await fetch(url);
    const blob = await resp.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function gerarPdfListaPresenca(evento, inscritos) {
  const jsPDF = window.jspdf?.jsPDF;
  if (!jsPDF) throw new Error('Biblioteca PDF ainda carregando. Tente novamente em instantes.');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFontSize(14);
  doc.setTextColor(13, 148, 136);
  doc.text('HOLOC / UFMA — Lista de Presença (Contingência Offline)', 14, 18);
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text(`Evento: ${evento.titulo}`, 14, 26);
  doc.text(`Data: ${formatarDataExtenso(evento.dataInicio)} | Local: ${evento.local || 'UFMA'} | Total: ${inscritos.length}`, 14, 32);

  let y = 42;
  doc.setFontSize(8.5);
  doc.setFont(undefined, 'bold');
  doc.text('#', 14, y);
  doc.text('Nome', 22, y);
  doc.text('Documento', 98, y);
  doc.text('Função', 130, y);
  doc.text('Assinatura', 155, y);
  doc.setFont(undefined, 'normal');
  y += 3;
  doc.line(14, y, 196, y);
  y += 6;

  inscritos
    .slice()
    .sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))
    .forEach((p, idx) => {
      if (y > 280) {
        doc.addPage();
        y = 18;
      }
      doc.text(String(idx + 1), 14, y);
      doc.text(String(p.nome || '').slice(0, 40), 22, y);
      doc.text(String(p.documento || '—').slice(0, 16), 98, y);
      doc.text(PAPEIS_CERT[p.papelCertificado]?.label || 'Participante', 130, y);
      doc.line(155, y + 0.5, 196, y + 0.5);
      y += 8;
    });

  doc.save(`lista-presenca-${evento.id}.pdf`);
}

export async function gerarPdfCertificado({
  textoFinal,
  signatarioNome = 'Coordenação HOLOC',
  signatarioCargo = 'HOLOC / UFMA',
  assinaturaUrl = '',
  logoEsqUrl = '',
  logoDirUrl = '',
  codigoValidacao = 'PRÉVIA'
}) {
  const jsPDF = window.jspdf?.jsPDF;
  if (!jsPDF) throw new Error('Biblioteca PDF ainda carregando. Tente novamente em instantes.');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const w = 297;
  const h = 210;

  // Fundo creme institucional + moldura dupla teal HOLOC
  doc.setFillColor(255, 253, 247);
  doc.rect(0, 0, w, h, 'F');
  doc.setDrawColor(13, 148, 136);
  doc.setLineWidth(2.2);
  doc.rect(10, 10, w - 20, h - 20);
  doc.setLineWidth(0.6);
  doc.rect(13.5, 13.5, w - 27, h - 27);

  // Logos opcionais no topo (esquerda ex.: UFMA | direita ex.: evento/HOLOC)
  if (logoEsqUrl) {
    const dE = await carregarImagemComoDataUrl(logoEsqUrl);
    if (dE) {
      const fmtE = dE.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(dE, fmtE, 22, 18, 38, 18, undefined, 'FAST');
    }
  }
  if (logoDirUrl) {
    const dD = await carregarImagemComoDataUrl(logoDirUrl);
    if (dD) {
      const fmtD = dD.startsWith('data:image/jpeg') ? 'JPEG' : 'PNG';
      doc.addImage(dD, fmtD, w - 60, 18, 38, 18, undefined, 'FAST');
    }
  }

  // Cabeçalho
  doc.setTextColor(13, 148, 136);
  doc.setFont(undefined, 'bold');
  doc.setFontSize(13);
  doc.text('UNIVERSIDADE FEDERAL DO MARANHÃO • HOLOC', w / 2, 34, { align: 'center' });
  doc.setFontSize(30);
  doc.setTextColor(15, 23, 42);
  doc.text('CERTIFICADO', w / 2, 52, { align: 'center' });

  // Corpo
  doc.setFont(undefined, 'normal');
  doc.setFontSize(14);
  doc.setTextColor(30, 41, 59);
  const linhas = doc.splitTextToSize(textoFinal, 225);
  doc.text(linhas, w / 2, 82, { align: 'center', lineHeightFactor: 1.55 });

  // Assinatura opcional (PNG do Cloudinary)
  if (assinaturaUrl) {
    const imgData = await carregarImagemComoDataUrl(assinaturaUrl);
    if (imgData) {
      doc.addImage(imgData, 'PNG', w / 2 - 28, 132, 56, 22, undefined, 'FAST');
    }
  }
  doc.setDrawColor(100, 116, 139);
  doc.setLineWidth(0.4);
  doc.line(w / 2 - 48, 156, w / 2 + 48, 156);
  doc.setFont(undefined, 'bold');
  doc.setFontSize(11);
  doc.text(signatarioNome || 'Coordenação HOLOC', w / 2, 162, { align: 'center' });
  doc.setFont(undefined, 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(signatarioCargo || 'Laboratório de Hospitalidade e Lazer • UFMA', w / 2, 167.5, { align: 'center' });

  // Rodapé de validação pública
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Código de validação: ${codigoValidacao}`, w / 2, 184, { align: 'center' });
  doc.text(`Valide em: https://holoc-eventos.vercel.app/?validar=${codigoValidacao}`, w / 2, 189, { align: 'center' });

  doc.save(`certificado-${codigoValidacao}.pdf`);
}
