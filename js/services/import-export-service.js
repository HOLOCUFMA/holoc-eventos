/**
 * ==========================================================================
 * HOLOC Eventos — Serviço de Validação, Importação Google Forms e Exportação
 * Arquivo: js/services/import-export-service.js (11 de 15)
 * ==========================================================================
 */

const PREPOSICOES_NOME = new Set(['da', 'de', 'do', 'das', 'dos', 'e']);

/**
 * Padroniza nomes próprios mantendo preposições brasileiras em minúsculo
 * Ex.: "  maria   da silva  " -> "Maria da Silva"
 */
export function formatarNomeProprio(nome) {
  const limpo = String(nome ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!limpo) return '';

  return limpo
    .split(' ')
    .map((palavra, index) => {
      const lower = palavra.toLowerCase();
      if (index > 0 && PREPOSICOES_NOME.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Normaliza e-mails removendo espaços e convertendo para minúsculo
 */
export function normalizarEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

/**
 * Verifica se o texto possui formato válido de e-mail
 */
export function validarEmail(email) {
  const norm = normalizarEmail(email);
  if (!norm || norm.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(norm);
}

/**
 * Normaliza CPF ou matrícula removendo pontos, traços, barras e espaços
 */
export function normalizarDocumento(documento) {
  return String(documento ?? '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();
}

/**
 * Formata CPF ou matrícula para exibição na tela (com opção de mascaramento público)
 * @param {string} documento Documento já normalizado ou bruto
 * @param {boolean} mascarar Quando true, oculta dígitos sensíveis para telas públicas/telão
 */
export function formatarDocumentoExibicao(documento, mascarar = false) {
  const norm = normalizarDocumento(documento);
  if (!norm) return '—';

  const apenasDigitos = /^\d+$/.test(norm);

  // Caso seja CPF (11 dígitos numéricos)
  if (apenasDigitos && norm.length === 11) {
    if (mascarar) {
      return `***.${norm.slice(3, 6)}.${norm.slice(6, 9)}-**`;
    }
    return `${norm.slice(0, 3)}.${norm.slice(3, 6)}.${norm.slice(6, 9)}-${norm.slice(9, 11)}`;
  }

  // Caso seja Matrícula ou outro código identificador
  if (mascarar) {
    if (norm.length <= 4) return '****';
    const visivel = norm.slice(-4);
    return `${'*'.repeat(Math.max(4, norm.length - 4))}${visivel}`;
  }

  return norm;
}

/**
 * Remove acentos e converte para minúsculo para comparação flexível de cabeçalhos
 */
function normalizarCabecalho(texto) {
  return String(texto ?? '')
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detecta automaticamente se o CSV usa vírgula (Google Forms padrão) ou ponto e vírgula (Excel PT-BR)
 */
function detectarDelimitadorCSV(primeiraLinha) {
  let emAspas = false;
  let virgulas = 0;
  let pontoVirgulas = 0;

  for (let i = 0; i < primeiraLinha.length; i += 1) {
    const ch = primeiraLinha[i];
    if (ch === '"') {
      emAspas = !emAspas;
    } else if (!emAspas) {
      if (ch === ',') virgulas += 1;
      else if (ch === ';') pontoVirgulas += 1;
    }
  }

  return pontoVirgulas > virgulas ? ';' : ',';
}

/**
 * Faz o parse completo de uma string CSV respeitando aspas duplas e quebras de linha internas
 */
function parseCSV(conteudoTexto) {
  const texto = String(conteudoTexto ?? '').replace(/^\uFEFF/, '');
  const linhas = [];
  let linhaAtual = [];
  let campoAtual = '';
  let emAspas = false;

  const primeiraQuebra = texto.indexOf('\n');
  const amostraCabecalho =
    primeiraQuebra >= 0 ? texto.slice(0, primeiraQuebra) : texto;
  const delimitador = detectarDelimitadorCSV(amostraCabecalho);

  for (let i = 0; i < texto.length; i += 1) {
    const char = texto[i];
    const proximo = texto[i + 1];

    if (char === '"') {
      if (emAspas && proximo === '"') {
        campoAtual += '"';
        i += 1;
      } else {
        emAspas = !emAspas;
      }
    } else if (char === delimitador && !emAspas) {
      linhaAtual.push(campoAtual.trim());
      campoAtual = '';
    } else if ((char === '\n' || (char === '\r' && proximo === '\n')) && !emAspas) {
      if (char === '\r') i += 1;
      linhaAtual.push(campoAtual.trim());
      if (linhaAtual.some((celula) => celula !== '')) {
        linhas.push(linhaAtual);
      }
      linhaAtual = [];
      campoAtual = '';
    } else {
      campoAtual += char;
    }
  }

  if (campoAtual.length > 0 || linhaAtual.length > 0) {
    linhaAtual.push(campoAtual.trim());
    if (linhaAtual.some((celula) => celula !== '')) {
      linhas.push(linhaAtual);
    }
  }

  return linhas;
}

/**
 * Identifica dinamicamente os índices das colunas de Nome, E-mail e Documento
 * independentemente da ordem das perguntas no Google Forms.
 */
function mapearColunasForms(cabecalhosOriginais, linhasDados) {
  const normHeaders = cabecalhosOriginais.map(normalizarCabecalho);

  let idxNome = -1;
  let idxEmail = -1;
  let idxDocumento = -1;

  // 1. Detecção por palavras-chave nos títulos das colunas
  normHeaders.forEach((h, idx) => {
    if (!h) return;

    // E-mail
    if (
      idxEmail === -1 &&
      (h.includes('e-mail') || h.includes('email') || h.includes('correio eletronico'))
    ) {
      idxEmail = idx;
      return;
    }

    // CPF ou Matrícula
    if (
      idxDocumento === -1 &&
      (h.includes('cpf') ||
        h.includes('matricula') ||
        h.includes('registro academico') ||
        h.includes('discente') ||
        h.includes('documento') ||
        h === 'ra')
    ) {
      idxDocumento = idx;
      return;
    }

    // Nome completo (evita confundir com "nome do curso" ou "nome da instituicao")
    const ehNomeParticipante =
      h === 'nome' ||
      h.includes('nome completo') ||
      h.includes('seu nome') ||
      h.includes('participante') ||
      (h.includes('nome') && !h.includes('curso') && !h.includes('evento') && !h.includes('instituicao'));

    if (idxNome === -1 && ehNomeParticipante) {
      idxNome = idx;
    }
  });

  // 2. Fallback por conteúdo das primeiras linhas caso o formulário use perguntas atípicas
  const amostra = linhasDados.slice(0, 10);
  if (idxEmail === -1 && amostra.length > 0) {
    for (let col = 0; col < cabecalhosOriginais.length; col += 1) {
      const temEmail = amostra.some((row) => validarEmail(row[col]));
      if (temEmail) {
        idxEmail = col;
        break;
      }
    }
  }

  if (idxNome === -1 || idxEmail === -1 || idxDocumento === -1) {
    const faltando = [];
    if (idxNome === -1) faltando.push('Nome');
    if (idxEmail === -1) faltando.push('E-mail');
    if (idxDocumento === -1) faltando.push('CPF ou Matrícula');
    throw new Error(
      `Não foi possível identificar a(s) coluna(s) obrigatória(s) no CSV: ${faltando.join(', ')}.`
    );
  }

  return {
    idxNome,
    idxEmail,
    idxDocumento,
    colunasDetectadas: {
      nome: cabecalhosOriginais[idxNome] || `Coluna ${idxNome + 1}`,
      email: cabecalhosOriginais[idxEmail] || `Coluna ${idxEmail + 1}`,
      documento: cabecalhosOriginais[idxDocumento] || `Coluna ${idxDocumento + 1}`
    }
  };
}

/**
 * Lê um arquivo .csv exportado do Google Forms, valida os campos e filtra duplicidades
 * tanto internas quanto em relação aos participantes já cadastrados no evento.
 */
export async function processarArquivoGoogleForms(file, participantesExistentes = []) {
  if (!file) {
    throw new Error('Selecione um arquivo .csv exportado do Google Forms.');
  }

  const nomeArquivo = String(file.name || '').toLowerCase();
  if (!nomeArquivo.endsWith('.csv') && file.type && !file.type.includes('csv') && !file.type.includes('text')) {
    throw new Error('Formato inválido. Exporte as respostas do Google Forms como arquivo .CSV.');
  }

  const conteudo = await file.text();
  const matriz = parseCSV(conteudo);

  if (matriz.length < 2) {
    throw new Error('O arquivo CSV está vazio ou não possui linhas de respostas.');
  }

  const cabecalhos = matriz[0];
  const linhasDados = matriz.slice(1);
  const { idxNome, idxEmail, idxDocumento, colunasDetectadas } = mapearColunasForms(
    cabecalhos,
    linhasDados
  );

  const emailsConhecidos = new Set(
    participantesExistentes.map((p) => normalizarEmail(p.email)).filter(Boolean)
  );
  const docsConhecidos = new Set(
    participantesExistentes
      .map((p) => normalizarDocumento(p.documento))
      .filter((d) => d.length >= 5)
  );

  const novosParticipantes = [];
  let duplicadosIgnorados = 0;
  let linhasInvalidas = 0;

  for (const row of linhasDados) {
    const nome = formatarNomeProprio(row[idxNome] || '');
    const email = normalizarEmail(row[idxEmail] || '');
    const documento = normalizarDocumento(row[idxDocumento] || '');

    const nomeValido = nome.split(/\s+/).filter(Boolean).length >= 2 && nome.length >= 5;
    const emailOk = validarEmail(email);
    const docOk = documento.length >= 5;

    if (!nomeValido || !emailOk || !docOk) {
      linhasInvalidas += 1;
      continue;
    }

    if (emailsConhecidos.has(email) || docsConhecidos.has(documento)) {
      duplicadosIgnorados += 1;
      continue;
    }

    emailsConhecidos.add(email);
    docsConhecidos.add(documento);

    novosParticipantes.push({
      nome,
      email,
      documento
    });
  }

  return {
    totalLinhasLidas: linhasDados.length,
    novosParticipantes,
    duplicadosIgnorados,
    linhasInvalidas,
    colunasDetectadas
  };
}

/**
 * Gera slug limpo para nomes de arquivo de download
 */
function gerarSlugArquivo(texto) {
  const base = String(texto ?? 'evento-holoc')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  return base || 'evento-holoc';
}

function dispararDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escaparCelulaCSV(valor) {
  const str = String(valor ?? '');
  if (str.includes(';') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Exporta a lista completa de inscritos e presenças em planilha CSV (padrão Excel PT-BR)
 */
export function exportarParticipantesCSV(participantes = [], nomeEvento = 'Evento HOLOC') {
  const cabecalho = [
    'Nome Completo',
    'E-mail',
    'CPF / Matrícula',
    'Origem',
    'Presença',
    'Horário Check-in',
    'Contemplado no Sorteio'
  ];

  const ordenados = [...participantes].sort((a, b) =>
    String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR')
  );

  const linhas = ordenados.map((p) => [
    p.nome || '',
    p.email || '',
    formatarDocumentoExibicao(p.documento, false),
    p.origem === 'forms' ? 'Google Forms' : 'Credenciamento',
    p.presente ? 'Presente' : 'Ausente',
    p.checkinEm ? new Date(p.checkinEm).toLocaleString('pt-BR') : '',
    p.sorteado ? 'Sim' : 'Não'
  ]);

  const conteudoCSV =
    '\uFEFF' +
    [cabecalho, ...linhas]
      .map((linha) => linha.map(escaparCelulaCSV).join(';'))
      .join('\r\n');

  const dataHoje = new Date().toISOString().slice(0, 10);
  const filename = `inscritos-${gerarSlugArquivo(nomeEvento)}-${dataHoje}.csv`;

  const blob = new Blob([conteudoCSV], { type: 'text/csv;charset=utf-8;' });
  dispararDownloadBlob(blob, filename);
}

/**
 * Exporta backup integral (metadados, inscritos e auditoria SHA-256 dos sorteios) em JSON
 */
export function exportarBackupCompletoJSON({ info = {}, participantes = [], sorteios = [] } = {}) {
  const payload = {
    sistema: 'HOLOC Eventos / UFMA',
    exportadoEm: new Date().toISOString(),
    evento: info,
    estatisticas: {
      totalInscritos: participantes.length,
      totalPresentes: participantes.filter((p) => Boolean(p.presente)).length,
      totalSorteios: sorteios.length
    },
    participantes,
    sorteios
  };

  const dataHoje = new Date().toISOString().slice(0, 10);
  const filename = `backup-${gerarSlugArquivo(info.nome)}-${dataHoje}.json`;

  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8;'
  });
  dispararDownloadBlob(blob, filename);
}