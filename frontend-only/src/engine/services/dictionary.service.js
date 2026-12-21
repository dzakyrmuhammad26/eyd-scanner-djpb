import {
  CompoundWordsMethod,
  decodeTrie,
  impersonateCollector,
  suggestionCollector,
} from 'cspell-trie-lib';
import { AppError } from '../utils/appError.js';

function isAsciiOnly(word) {
  for (let i = 0; i < word.length; i += 1) {
    if (word.charCodeAt(i) > 0x7f) return false;
  }
  return true;
}

function collectOuterForms(word) {
  const forms = [word];
  if (isAsciiOnly(word)) return forms;
  const nfc = word.normalize('NFC');
  if (nfc !== word) forms.push(nfc);
  const nfd = word.normalize('NFD');
  if (nfd !== word && nfd !== nfc) forms.push(nfd);
  return forms;
}

function collectAlternateSearchForms(word, ignoreCase, locale) {
  const nfc = word.normalize('NFC');
  const wordLc = nfc.toLowerCase();
  const wordLcLocale = locale ? nfc.toLocaleLowerCase(locale) : wordLc;
  if (nfc === wordLcLocale) return [];
  if (ignoreCase) {
    return wordLcLocale === wordLc ? [wordLcLocale] : [wordLcLocale, wordLc];
  }
  return [wordLcLocale];
}

/**
 * Wrapper kamus berbasis Trie (cspell-trie-lib) yang berjalan 100% di browser
 * tanpa dependensi modul Node.js.
 */
export function createTrieDictionary(rawTrieData, locale = 'id-ID') {
  const trie = decodeTrie(rawTrieData);
  const optsCaseSensitive = { caseSensitive: true };
  const optsIgnoreCase = { caseSensitive: false };

  return {
    has(word, options = {}) {
      if (!word || typeof word !== 'string') return false;
      const ignoreCase = options.ignoreCase ?? true;
      const findOpts = ignoreCase ? optsIgnoreCase : optsCaseSensitive;

      for (const form of collectOuterForms(word)) {
        const direct = trie.findWord(form, findOpts);
        if (direct.found !== false) {
          return !direct.forbidden;
        }
        for (const alt of collectAlternateSearchForms(form, ignoreCase, locale)) {
          const altResult = trie.findWord(alt, findOpts);
          if (altResult.found !== false) {
            return !altResult.forbidden;
          }
        }
      }
      return false;
    },

    suggest(word, options = {}) {
      if (!word || typeof word !== 'string') return [];
      const numSuggestions = options.numSuggestions ?? 10;
      const collector = suggestionCollector(word, { numSuggestions });

      const nfc = word.normalize('NFC');
      const forms = new Set([nfc, nfc.toLowerCase()]);
      for (const form of forms) {
        trie.genSuggestions(impersonateCollector(collector, form), CompoundWordsMethod.NONE);
      }
      return collector.suggestions.map((entry) => ({ ...entry, word: entry.word }));
    },
  };
}

async function decodeTrieResponse(response) {
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  const isGzipped = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;

  if (isGzipped) {
    if (typeof DecompressionStream !== 'function') {
      throw new AppError(
        500,
        'BROWSER_UNSUPPORTED',
        'Browser Anda tidak mendukung DecompressionStream untuk membaca kamus lokal. Gunakan browser modern (Chrome, Edge, Firefox, atau Safari terbaru).'
      );
    }
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text();
  }

  return new TextDecoder('utf-8').decode(bytes);
}

async function fetchDictionaryAsset(relativePath, explicitBaseUrl = null) {
  const base = (explicitBaseUrl || import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
  const url = `${base}${relativePath.replace(/^\/+/, '')}`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new AppError(
      500,
      'DICTIONARY_LOAD_FAILED',
      `Gagal memuat berkas kamus lokal (${relativePath}, HTTP ${response.status}).`
    );
  }
  return decodeTrieResponse(response);
}

let indonesianDictionary = null;
let englishDictionary = null;
let loadPromise = null;

/**
 * Memuat kamus Bahasa Indonesia dan Bahasa Inggris ke memori browser (dipanggil sekali).
 * Menerima parameter opsional `idTrieText` dan `enTrieText` untuk kebutuhan pengujian lokal.
 */
export async function initDictionaries({
  idTrieText = null,
  enTrieText = null,
  baseUrl = null,
} = {}) {
  if (idTrieText && enTrieText) {
    indonesianDictionary = createTrieDictionary(idTrieText, 'id-ID');
    englishDictionary = createTrieDictionary(enTrieText, 'en-US');
    return { indonesianDictionary, englishDictionary };
  }

  if (indonesianDictionary && englishDictionary) {
    return { indonesianDictionary, englishDictionary };
  }

  if (!loadPromise) {
    loadPromise = Promise.all([
      fetchDictionaryAsset('dict/id-id.trie', baseUrl),
      fetchDictionaryAsset('dict/en-us.trie.gz', baseUrl),
    ])
      .then(([idRaw, enRaw]) => {
        indonesianDictionary = createTrieDictionary(idRaw, 'id-ID');
        englishDictionary = createTrieDictionary(enRaw, 'en-US');
        return { indonesianDictionary, englishDictionary };
      })
      .catch((error) => {
        loadPromise = null;
        throw error;
      });
  }

  return loadPromise;
}

export function areDictionariesReady() {
  return Boolean(indonesianDictionary && englishDictionary);
}

export function getIndonesianDictionary() {
  if (!indonesianDictionary) {
    throw new AppError(
      500,
      'DICTIONARY_NOT_INITIALIZED',
      'Kamus Bahasa Indonesia belum dimuat. Panggil initSpellchecker() terlebih dahulu.'
    );
  }
  return indonesianDictionary;
}

export function getEnglishDictionary() {
  if (!englishDictionary) {
    throw new AppError(
      500,
      'DICTIONARY_NOT_INITIALIZED',
      'Kamus Bahasa Inggris belum dimuat. Panggil initSpellchecker() terlebih dahulu.'
    );
  }
  return englishDictionary;
}
