import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createSpellingDictionaryFromTrieFile } from 'cspell-dictionary';
import { hasValidAffixDecomposition, isKnownRoot } from './eyd/morphology.service.js';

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

let indonesianDictionary = null;
let englishDictionary = null;

function loadTrieDictionary({ packageConfig, relativeParts, gzipped, name, locale }) {
  const extConfigPath = require.resolve(packageConfig);
  const triePath = path.join(path.dirname(extConfigPath), ...relativeParts);
  const rawBuffer = readFileSync(triePath);
  const trieData = gzipped ? gunzipSync(rawBuffer).toString('utf8') : rawBuffer.toString('utf8');
  return createSpellingDictionaryFromTrieFile(trieData, name, triePath, { locale });
}

function loadIndonesianDictionary() {
  if (!indonesianDictionary) {
    indonesianDictionary = loadTrieDictionary({
      packageConfig: '@cspell/dict-id-id/cspell-ext.json',
      relativeParts: ['dict', 'id-id.trie'],
      gzipped: false,
      name: 'id-id',
      locale: 'id-ID',
    });
  }
  return indonesianDictionary;
}

function loadEnglishDictionary() {
  if (!englishDictionary) {
    englishDictionary = loadTrieDictionary({
      packageConfig: '@cspell/dict-en_us/cspell-ext.json',
      relativeParts: ['en_US.trie.gz'],
      gzipped: true,
      name: 'en-us',
      locale: 'en-US',
    });
  }
  return englishDictionary;
}

/**
 * Hitung jarak Damerau-Levenshtein (insert, delete, substitusi, atau tukar 2 huruf bersebelahan = 1).
 * Digunakan untuk menolak saran kamus yang terlalu jauh dan berisiko mengubah makna kata.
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
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);

      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }

  return dp[lenA][lenB];
}

export function initSpellchecker() {
  loadEnglishDictionary();
  return loadIndonesianDictionary();
}

export function isEnglishWord(word) {
  if (!word || typeof word !== 'string' || word.length < 3) return false;
  return loadEnglishDictionary().has(word.toLowerCase(), { ignoreCase: true });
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

  const idDict = loadIndonesianDictionary();
  const lower = word.toLowerCase();

  if (idDict.has(word, { ignoreCase: true }) || idDict.has(lower, { ignoreCase: true })) {
    return { correct: true, suggestions: [] };
  }

  if (hasValidAffixDecomposition(idDict, lower, whitelistLower)) {
    return { correct: true, suggestions: [] };
  }

  const rawSuggestions = idDict.suggest(lower, { numSuggestions: 8 });
  const isCapitalized = /^\p{Lu}/u.test(word);
  const maxAllowedDistance = lower.length <= 4 ? 1 : 2;
  const ranked = [];
  const seen = new Set();

  // Tangani preposisi "di"/"ke" yang menempel pada kata benda/tempat (mis. "dimeja", "kebandung")
  if ((lower.startsWith('di') || lower.startsWith('ke')) && lower.length >= 5) {
    const rest = lower.slice(2);
    if (rest.length >= 3 && !/(?:kan|i)$/.test(rest) && isKnownRoot(idDict, rest, whitelistLower)) {
      let splitCandidate = `${lower.slice(0, 2)} ${rest}`;
      if (isCapitalized) {
        splitCandidate = splitCandidate.charAt(0).toUpperCase() + splitCandidate.slice(1);
      }
      seen.add(splitCandidate.toLowerCase());
      ranked.push({ candidate: splitCandidate, dist: 1 });
    }
  }

  for (const item of rawSuggestions) {
    const rawCandidate = item.word;
    if (!rawCandidate) continue;

    const candLower = rawCandidate.toLowerCase();
    const dist = damerauLevenshtein(lower, candLower);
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
  return { correct: false, suggestions: ranked.slice(0, 5).map((r) => r.candidate) };
}
