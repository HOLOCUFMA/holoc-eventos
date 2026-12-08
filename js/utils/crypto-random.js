/**
 * ==========================================================================
 * HOLOC Eventos — Gerador de Aleatoriedade Criptográfica (CSPRNG)
 * Arquivo: js/utils/crypto-random.js (13 de 15)
 * ==========================================================================
 */

const UINT32_RANGE = 0x100000000; // 2^32 = 4.294.967.296

/**
 * Obtém a interface Web Crypto do ambiente atual com validação explícita.
 * @returns {Crypto}
 */
function getWebCrypto() {
  const cryptoApi =
    typeof globalThis !== 'undefined' && globalThis.crypto
      ? globalThis.crypto
      : typeof window !== 'undefined' && window.crypto
      ? window.crypto
      : null;

  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error(
      'A API criptográfica (crypto.getRandomValues) não está disponível neste navegador.'
    );
  }

  return cryptoApi;
}

/**
 * Retorna um número inteiro aleatório criptograficamente seguro no intervalo [0, max - 1],
 * utilizando `crypto.getRandomValues()` com amostragem por rejeição (rejection sampling)
 * para eliminar qualquer viés de módulo (modulo bias).
 *
 * @param {number} max Limite superior exclusivo (inteiro positivo >= 1 e <= 2^32)
 * @returns {number} Inteiro uniforme em [0, max - 1]
 */
export function selecionarAleatorioCriptografico(max) {
  if (!Number.isInteger(max) || max < 1 || max > UINT32_RANGE) {
    throw new RangeError(
      `O parâmetro "max" deve ser um inteiro entre 1 e ${UINT32_RANGE}. Recebido: ${max}`
    );
  }

  if (max === 1) {
    return 0;
  }

  const cryptoApi = getWebCrypto();
  const buffer = new Uint32Array(1);
  const limiteAceitacao = UINT32_RANGE - (UINT32_RANGE % max);

  let valorAleatorio = 0;
  do {
    cryptoApi.getRandomValues(buffer);
    valorAleatorio = buffer[0];
  } while (valorAleatorio >= limiteAceitacao);

  return valorAleatorio % max;
}

/**
 * Embaralha uma cópia de um array usando o algoritmo Fisher-Yates alimentado
 * por entropia criptográfica (sem modificar o array original).
 *
 * @template T
 * @param {T[]} lista
 * @returns {T[]}
 */
export function embaralharCriptografico(lista) {
  if (!Array.isArray(lista)) {
    return [];
  }

  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i -= 1) {
    const j = selecionarAleatorioCriptografico(i + 1);
    const temp = copia[i];
    copia[i] = copia[j];
    copia[j] = temp;
  }

  return copia;
}