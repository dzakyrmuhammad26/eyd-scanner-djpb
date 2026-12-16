import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createSpellingDictionaryFromTrieFile } from 'cspell-dictionary';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const whitelistPath = path.join(__dirname, '../data/djpb-whitelist.json');
const nonstandardPath = path.join(__dirname, '../data/nonstandard-words.json');

const whitelistRaw = JSON.parse(readFileSync(whitelistPath, 'utf8'));
const nonstandardRaw = JSON.parse(readFileSync(nonstandardPath, 'utf8'));

const whitelistExact = new Set(whitelistRaw);
const whitelistLower = new Set(whitelistRaw.map((term) => term.toLowerCase()));

for (const target of Object.values(nonstandardRaw.words || {})) {
  for (const part of target.split(/\s+/)) {
    whitelistLower.add(part.toLowerCase());
  }
}
for (const target of Object.values(nonstandardRaw.phrases || {})) {
  for (const part of target.split(/\s+/)) {
    whitelistLower.add(part.toLowerCase());
  }
}

let dictionary = null;
let englishDictionary = null;

function loadDictionary() {
  if (dictionary) return dictionary;

  const extConfigPath = require.resolve('@cspell/dict-id-id/cspell-ext.json');
  const triePath = path.join(path.dirname(extConfigPath), 'dict', 'id-id.trie');
  const trieData = readFileSync(triePath, 'utf8');
  dictionary = createSpellingDictionaryFromTrieFile(trieData, 'id-id', triePath, {
    locale: 'id-ID',
  });
  return dictionary;
}

function loadEnglishDictionary() {
  if (englishDictionary) return englishDictionary;

  const extConfigPath = require.resolve('@cspell/dict-en_us/cspell-ext.json');
  const triePath = path.join(path.dirname(extConfigPath), 'en_US.trie.gz');
  const trieData = gunzipSync(readFileSync(triePath)).toString('utf8');
  englishDictionary = createSpellingDictionaryFromTrieFile(trieData, 'en-us', triePath, {
    locale: 'en-US',
  });
  return englishDictionary;
}

const ENCLITICS = ['nya', 'lah', 'kah', 'pun', 'ku', 'mu'];
const SUFFIXES = ['', 'kan', 'an', 'i'];

/**
 * Aturan morfologi Bahasa Indonesia termasuk Peluluhan K-T-S-P:
 * - meng- / peng- + [k]onfigurasi -> mengonfigurasi / pengonfigurasian
 * - men-  / pen-  + [t]indak      -> menindak / penindakan
 * - meny- / peny- + [s]osialisasi -> menyosialisasikan / penyosialisasian
 * - mem-  / pem-  + [p]ublikasi   -> memublikasikan / pemublikasian
 * - menge-/ penge-+ kata 1 suku   -> mengecek / pengesahan
 */
const PREFIX_RULES = [
  { prefix: 'menge', restore: [''], minRoot: 3 },
  { prefix: 'penge', restore: [''], minRoot: 3 },
  { prefix: 'meng', restore: ['', 'k', 'g', 'h'], minRoot: 4 },
  { prefix: 'peng', restore: ['', 'k', 'g', 'h'], minRoot: 4 },
  { prefix: 'meny', restore: ['s'], minRoot: 4 },
  { prefix: 'peny', restore: ['s'], minRoot: 4 },
  { prefix: 'mem', restore: ['', 'p'], minRoot: 4 },
  { prefix: 'pem', restore: ['', 'p'], minRoot: 4 },
  { prefix: 'men', restore: ['', 't'], minRoot: 4 },
  { prefix: 'pen', restore: ['', 't'], minRoot: 4 },
  { prefix: 'me', restore: [''], minRoot: 4 },
  { prefix: 'pe', restore: [''], minRoot: 4 },
  { prefix: 'diper', restore: [''], minRoot: 4 },
  { prefix: 'memper', restore: [''], minRoot: 4 },
  { prefix: 'keber', restore: [''], minRoot: 4 },
  { prefix: 'keter', restore: [''], minRoot: 4 },
  { prefix: 'ber', restore: [''], minRoot: 4 },
  { prefix: 'ter', restore: [''], minRoot: 4 },
  { prefix: 'per', restore: [''], minRoot: 4 },
  { prefix: 'di', restore: [''], minRoot: 4 },
  { prefix: 'ke', restore: [''], minRoot: 4 },
  { prefix: 'se', restore: [''], minRoot: 4 },
];

function isKnownRoot(dict, candidate) {
  return dict.has(candidate, { ignoreCase: true }) || whitelistLower.has(candidate);
}

function matchesPrefixAndSuffix(dict, word) {
  // Cek hanya akhiran (-kan, -an, -i) tanpa awalan
  for (const suffix of SUFFIXES) {
    if (!suffix) continue;
    if (word.endsWith(suffix) && word.length - suffix.length >= 4) {
      const stem = word.slice(0, -suffix.length);
      if (isKnownRoot(dict, stem)) return true;
    }
  }

  // Cek kombinasi awalan (+ pemulihan huruf luluh K-T-S-P) dan akhiran
  for (const rule of PREFIX_RULES) {
    if (!word.startsWith(rule.prefix)) continue;
    const afterPrefix = word.slice(rule.prefix.length);
    if (afterPrefix.length < 2) continue;

    for (const restoredChar of rule.restore) {
      const restoredStem = restoredChar + afterPrefix;

      for (const suffix of SUFFIXES) {
        if (suffix && !restoredStem.endsWith(suffix)) continue;
        const root = suffix ? restoredStem.slice(0, -suffix.length) : restoredStem;
        if (root.length >= rule.minRoot && isKnownRoot(dict, root)) {
          return true;
        }
      }
    }
  }

  return false;
}

function hasValidAffixDecomposition(dict, lowerWord) {
  if (matchesPrefixAndSuffix(dict, lowerWord)) {
    return true;
  }

  // Kupas enklitik (-nya, -lah, -kah, dll.) terlebih dahulu, lalu cek kata dasar atau imbuhannya
  for (const enc of ENCLITICS) {
    if (lowerWord.endsWith(enc) && lowerWord.length - enc.length >= 3) {
      const withoutEnclitic = lowerWord.slice(0, -enc.length);
      if (isKnownRoot(dict, withoutEnclitic)) {
        return true;
      }
      if (matchesPrefixAndSuffix(dict, withoutEnclitic)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Hitung jarak Damerau-Levenshtein (insert, delete, substitusi, atau tukar 2 huruf bersebelahan = 1).
 * Digunakan untuk menolak saran kamus yang terlalu jauh dan berisiko mengubah makna kata!
 */
export function damerauLevenshtein(a, b) {
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > 3) return Math.abs(lenA - lenB);

  const dp = Array.from({ length: lenA + 1 }, () => new Array(lenB + 1).fill(0));
  for (let i = 0; i <= lenA; i += 1) dp[i][0] = i;
  for (let j = 0; j <= lenB; j += 1) dp[0][j] = j;

  for (let i = 1; i <= lenA; i += 1) {
    for (let j = 1; j <= lenB; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );

      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }

  return dp[lenA][lenB];
}

export function initSpellchecker() {
  loadEnglishDictionary();
  return loadDictionary();
}

export function isEnglishWord(word) {
  if (!word || typeof word !== 'string' || word.length < 3) return false;
  const enDict = loadEnglishDictionary();
  return enDict.has(word.toLowerCase(), { ignoreCase: true });
}

export function isWhitelisted(word) {
  if (!word) return false;
  return whitelistExact.has(word) || whitelistLower.has(word.toLowerCase());
}

export function checkWord(word) {
  if (!word || typeof word !== 'string') {
    return { correct: true, suggestions: [] };
  }

  if (isWhitelisted(word)) {
    return { correct: true, suggestions: [] };
  }

  const dict = loadDictionary();
  const lower = word.toLowerCase();

  // Jika kata ini memang bentuk TIDAK BAKU yang tidak luluh (mis. "mengkonfigurasi"), jangan lolosin di sini
  // (Lapisan 1 sudah menangani nonstandard-words.json; kata luluh baku seperti "mengonfigurasi" lolos via K-T-S-P)
  if (dict.has(word, { ignoreCase: true }) || dict.has(lower, { ignoreCase: true })) {
    return { correct: true, suggestions: [] };
  }

  if (hasValidAffixDecomposition(dict, lower)) {
    return { correct: true, suggestions: [] };
  }

  const rawSuggestions = dict.suggest(lower, { numSuggestions: 8 });
  const isCapitalized = /^\p{Lu}/u.test(word);
  const maxAllowedDistance = lower.length <= 4 ? 1 : 2;

  const ranked = [];
  const seen = new Set();

  for (const item of rawSuggestions) {
    const rawCandidate = item.word;
    if (!rawCandidate) continue;

    const candLower = rawCandidate.toLowerCase();
    const dist = damerauLevenshtein(lower, candLower);

    // Tolak saran yang jarak editnya > 2 agar tidak pernah mengusulkan kata berbeda makna!
    if (dist > maxAllowedDistance) continue;

    let candidate = rawCandidate;
    if (isCapitalized && !/^\p{Lu}/u.test(candidate)) {
      candidate = candidate.charAt(0).toUpperCase() + candidate.slice(1);
    }

    if (!seen.has(candLower) && candidate !== word) {
      seen.add(candLower);
      ranked.push({ candidate, dist });
    }
  }

  ranked.sort((a, b) => a.dist - b.dist);
  const suggestions = ranked.slice(0, 5).map((r) => r.candidate);

  return { correct: false, suggestions };
}

export function getDictionarySummary() {
  const dict = loadDictionary();
  const enDict = loadEnglishDictionary();
  return {
    dictionaryName: '@cspell/dict-id-id',
    dictionaryWordCount: dict.size,
    englishDictionaryName: '@cspell/dict-en_us',
    englishDictionaryWordCount: enDict.size,
    djpbWhitelistCount: whitelistRaw.length,
    nonstandardWordCount: Object.keys(nonstandardRaw.words || {}).length,
    nonstandardPhraseCount: Object.keys(nonstandardRaw.phrases || {}).length,
  };
}
