import {
  BOUND_COMPOUND_PREFIXES,
  COMPOUND_AFFIX_STEMS,
  ENCLITICS,
  PREFIX_RULES,
  SUFFIXES,
} from '../../constants/eyd.constants.js';

export function isKnownRoot(dict, candidate, whitelistLower) {
  return dict.has(candidate, { ignoreCase: true }) || whitelistLower.has(candidate);
}

function isKnownAffixRoot(dict, candidate, whitelistLower, hasSuffix = false) {
  if (isKnownRoot(dict, candidate, whitelistLower)) return true;
  return hasSuffix && COMPOUND_AFFIX_STEMS.has(candidate);
}

function hasActiveCounterpartInDict(dict, baseStem) {
  const candidates = [
    `me${baseStem}`,
    `mem${baseStem}`,
    `men${baseStem}`,
    `meng${baseStem}`,
    `meny${baseStem}`,
  ];
  const first = baseStem[0];
  const rest = baseStem.slice(1);
  if (first === 'k') candidates.push(`meng${rest}`, `meng${rest}kan`, `meng${rest}i`);
  if (first === 'p') candidates.push(`mem${rest}`, `mem${rest}kan`, `mem${rest}i`);
  if (first === 's') candidates.push(`meny${rest}`, `meny${rest}kan`, `meny${rest}i`);
  if (first === 't') candidates.push(`men${rest}`, `men${rest}kan`, `men${rest}i`);
  return candidates.some((c) => dict.has(c, { ignoreCase: true }));
}

function matchesPrefixAndSuffix(dict, word, whitelistLower) {
  if (word.includes('-')) return false;

  // Cek hanya akhiran (-kan, -an, -i) untuk kata serapan/panjang (>= 6 huruf) atau whitelist DJPb
  for (const suffix of SUFFIXES) {
    if (!suffix) continue;
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      if (
        (stem.length >= 6 || whitelistLower.has(stem)) &&
        isKnownRoot(dict, stem, whitelistLower)
      ) {
        return true;
      }
    }
  }

  // Konfiks ketidak-... pada nomina berimbuhan -an yang sudah ada di kamus (mis. ketidakberkelanjutan)
  if (word.startsWith('ketidak') && word.endsWith('an') && word.length >= 12) {
    const afterKetidak = word.slice(7);
    if (isKnownRoot(dict, afterKetidak, whitelistLower)) {
      return true;
    }
  }

  // Bentuk terikat serangkai sesuai EYD V (mis. nontunai, subkomponen, antarsatker, pascabayar)
  for (const boundPrefix of BOUND_COMPOUND_PREFIXES) {
    if (!word.startsWith(boundPrefix)) continue;
    const afterBound = word.slice(boundPrefix.length);
    if (afterBound.length >= 4 && isKnownRoot(dict, afterBound, whitelistLower)) {
      return true;
    }
  }

  // Awalan pasif di-: hanya sah jika menghasilkan kata kerja transitif (-kan/-i berakar >= 6)
  // atau memiliki pasangan aktif meN- di kamus (mencegah "dijalan"/"dirumah" lolos)
  if (word.startsWith('di') && word.length >= 8) {
    const afterDi = word.slice(2);
    for (const suffix of ['kan', 'i']) {
      if (afterDi.endsWith(suffix)) {
        const root = afterDi.slice(0, -suffix.length);
        if (
          (root.length >= 6 || whitelistLower.has(root)) &&
          isKnownAffixRoot(dict, root, whitelistLower, true)
        ) {
          return true;
        }
      }
    }
    if (
      (afterDi.length >= 6 || whitelistLower.has(afterDi)) &&
      isKnownRoot(dict, afterDi, whitelistLower) &&
      hasActiveCounterpartInDict(dict, afterDi)
    ) {
      return true;
    }
  }

  // Cek kombinasi awalan (+ pemulihan huruf luluh K-T-S-P) dan akhiran
  for (const rule of PREFIX_RULES) {
    if (!word.startsWith(rule.prefix)) continue;
    const afterPrefix = word.slice(rule.prefix.length);
    if (afterPrefix.length < 2) continue;

    for (const restoredChar of rule.restore) {
      if (rule.enforceKtsp && restoredChar === '' && /^[ktsp][aiueo]/i.test(afterPrefix)) {
        continue;
      }

      const restoredStem = restoredChar + afterPrefix;

      for (const suffix of SUFFIXES) {
        if (rule.requiredSuffix && suffix !== rule.requiredSuffix) continue;
        if (suffix && !restoredStem.endsWith(suffix)) continue;
        const root = suffix ? restoredStem.slice(0, -suffix.length) : restoredStem;
        if (rule.maxRoot && root.length > rule.maxRoot && !whitelistLower.has(root)) continue;
        if (
          (root.length >= rule.minRoot || whitelistLower.has(root)) &&
          isKnownAffixRoot(dict, root, whitelistLower, Boolean(suffix))
        ) {
          return true;
        }
      }
    }
  }

  return false;
}

const REDUPLICATION_PREFIX_PATTERNS = [
  { prefix: '', restore: [''] },
  { prefix: 'se', restore: [''], requiredSuffixes: ['nya'] },
  { prefix: 'ke', restore: [''], requiredSuffixes: ['an'] },
  { prefix: 'per', restore: [''], requiredSuffixes: ['an'] },
  { prefix: 'ber', restore: [''] },
  { prefix: 'ter', restore: [''] },
  { prefix: 'di', restore: [''] },
  { prefix: 'meng', restore: ['', 'k', 'g', 'h'] },
  { prefix: 'meny', restore: ['s'] },
  { prefix: 'mem', restore: ['', 'p'] },
  { prefix: 'men', restore: ['', 't'] },
  { prefix: 'me', restore: [''] },
];

const REDUPLICATION_SUFFIXES = ['', 'nya', 'an', 'kan', 'i', 'kannya'];

function extractReduplicationRootCandidates(part, allowPrefix, allowSuffix, allowedSuffixes = null) {
  const roots = new Set();
  const prefixes = allowPrefix ? REDUPLICATION_PREFIX_PATTERNS : [{ prefix: '', restore: [''] }];
  const suffixes = allowSuffix ? allowedSuffixes || REDUPLICATION_SUFFIXES : [''];

  for (const pRule of prefixes) {
    if (pRule.prefix && !part.startsWith(pRule.prefix)) continue;
    const afterPrefix = part.slice(pRule.prefix.length);
    if (afterPrefix.length < 3) continue;

    for (const restored of pRule.restore) {
      const withRestore = restored + afterPrefix;
      for (const sfx of suffixes) {
        if (sfx && !withRestore.endsWith(sfx)) continue;
        const candidate = sfx ? withRestore.slice(0, -sfx.length) : withRestore;
        if (candidate.length >= 3) {
          roots.add({ root: candidate, requiredSuffixes: pRule.requiredSuffixes || null });
        }
      }
    }
  }

  return roots;
}

/**
 * Memeriksa kata ulang (reduplikasi) Bahasa Indonesia berimbuhan, seperti:
 * - se-benar-benarnya, se-jelas-jelasnya, se-kurang-kurangnya (wajib -nya)
 * - per-undang-undangan, ke-merah-merahan (wajib -an), di-besar-besarkan, buah-buahan
 * - tolong-menolong, hormat-menghormati, kejar-mengejar
 */
export function isValidReduplication(dict, lowerWord, whitelistLower) {
  const parts = lowerWord.split('-');
  if (parts.length !== 2) return false;

  const [left, right] = parts;
  if (left.length < 3 || right.length < 3) return false;

  // Pola umum: [awalan+]root - root[+akhiran] (mis. perundang-undangan, sebenar-benarnya, dibesar-besarkan)
  const leftCandidates = extractReduplicationRootCandidates(left, true, false);
  for (const { root, requiredSuffixes } of leftCandidates) {
    const rightCandidates = extractReduplicationRootCandidates(right, false, true, requiredSuffixes);
    for (const rightEntry of rightCandidates) {
      if (rightEntry.root === root && isKnownRoot(dict, root, whitelistLower)) {
        return true;
      }
    }
  }

  // Pola resiprokal: root - meN+root[+i/kan] (mis. tolong-menolong, hormat-menghormati)
  const reciprocalRightCandidates = extractReduplicationRootCandidates(right, true, true);
  for (const entry of reciprocalRightCandidates) {
    if (entry.root === left && !entry.requiredSuffixes && isKnownRoot(dict, left, whitelistLower)) {
      return true;
    }
  }

  return false;
}

const REQUIRED_REDUPLICATION_SUFFIX_MAP = [
  { prefix: 'se', suffix: 'nya' },
  { prefix: 'ke', suffix: 'an' },
  { prefix: 'per', suffix: 'an' },
];

/**
 * Menghasilkan saran perbaikan untuk kata ulang berimbuhan yang kurang akhiran wajib
 * (mis. "sebenar-benar" -> "sebenar-benarnya") atau salah ketik pada salah satu belahannya
 * (mis. "sebenr-benarnya" -> "sebenar-benarnya", "perundag-undangan" -> "perundang-undangan").
 */
export function suggestReduplicationCandidates(dict, lowerWord, whitelistLower) {
  const parts = lowerWord.split('-');
  if (parts.length !== 2) return [];

  const [left, right] = parts;
  if (left.length < 3 || right.length < 3) return [];

  const suggestions = new Set();

  // 1. Cek jika belahan kanan sah berakhiran wajib (-nya/-an) -> bangun pasangan utuhnya
  for (const { prefix, suffix } of REQUIRED_REDUPLICATION_SUFFIX_MAP) {
    if (right.endsWith(suffix) && right.length - suffix.length >= 3) {
      const root = right.slice(0, -suffix.length);
      if (isKnownRoot(dict, root, whitelistLower)) {
        suggestions.add(`${prefix}${root}-${right}`);
      }
    }
    if (left.startsWith(prefix)) {
      const root = left.slice(prefix.length);
      if (root === right && isKnownRoot(dict, root, whitelistLower)) {
        suggestions.add(`${left}-${right}${suffix}`);
      }
    }
  }

  // 2. Cek jika salah satu belahan tanpa imbuhan sudah merupakan akar sah
  if (isKnownRoot(dict, right, whitelistLower)) {
    for (const pRule of REDUPLICATION_PREFIX_PATTERNS) {
      if (pRule.prefix && left.startsWith(pRule.prefix) && !pRule.requiredSuffixes) {
        suggestions.add(`${pRule.prefix}${right}-${right}`);
      }
    }
  }

  return Array.from(suggestions);
}

/**
 * Menghasilkan saran morfologis untuk konfiks ketidak-...-an yang salah ketik
 * (mis. "ketidakadiran" -> "ketidakhadiran").
 */
export function suggestCircumfixCandidates(dict, lowerWord, whitelistLower) {
  if (!lowerWord.startsWith('ketidak') || !lowerWord.endsWith('an') || lowerWord.length < 11) {
    return [];
  }

  const brokenRoot = lowerWord.slice(7, -2);
  if (brokenRoot.length < 3) return [];

  const rootCandidates = new Set();

  // Cek penyisipan 1 huruf di awal akar (menangani hilangnya 'h' pada "adir" -> "hadir")
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    const prepended = `${ch}${brokenRoot}`;
    if (isKnownRoot(dict, prepended, whitelistLower)) {
      rootCandidates.add(prepended);
    }
  }

  // Cek transposisi huruf bersebelahan (mis. "ahdir" -> "hadir")
  for (let i = 0; i < brokenRoot.length - 1; i += 1) {
    const swapped =
      brokenRoot.slice(0, i) + brokenRoot[i + 1] + brokenRoot[i] + brokenRoot.slice(i + 2);
    if (isKnownRoot(dict, swapped, whitelistLower)) {
      rootCandidates.add(swapped);
    }
  }

  // Tambahkan saran kamus untuk akar kata yang rusak
  for (const item of dict.suggest(brokenRoot, { numSuggestions: 8 })) {
    if (item.word && !item.word.includes('-') && isKnownRoot(dict, item.word, whitelistLower)) {
      rootCandidates.add(item.word.toLowerCase());
    }
  }

  // Prioritaskan akar kata produktif yang memiliki bentuk turunan di kamus (mis. "hadir" -> "kehadiran" vs "cadir")
  const scored = Array.from(rootCandidates).map((r) => {
    const probes = [`ke${r}an`, `di${r}i`, `di${r}kan`, `ber${r}`, `ter${r}`, `me${r}`, `meng${r}`];
    const score = probes.reduce((acc, p) => acc + (dict.has(p, { ignoreCase: true }) ? 1 : 0), 0);
    return { root: r, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const productive = scored.filter((item) => item.score > 0);
  const chosen = productive.length > 0 ? productive : scored;

  return chosen.map((item) => `ketidak${item.root}an`);
}

/**
 * Memeriksa apakah kata berimbuhan Bahasa Indonesia valid menurut dekomposisi afiks,
 * kata ulang berimbuhan, enklitik (-nya, -lah, -kah, dll.), dan aturan peluluhan K-T-S-P.
 */
export function hasValidAffixDecomposition(dict, lowerWord, whitelistLower) {
  if (lowerWord.includes('-') && isValidReduplication(dict, lowerWord, whitelistLower)) {
    return true;
  }

  if (matchesPrefixAndSuffix(dict, lowerWord, whitelistLower)) {
    return true;
  }

  for (const enc of ENCLITICS) {
    if (lowerWord.endsWith(enc) && lowerWord.length - enc.length >= 3) {
      const withoutEnclitic = lowerWord.slice(0, -enc.length);
      if (isKnownRoot(dict, withoutEnclitic, whitelistLower)) {
        return true;
      }
      if (matchesPrefixAndSuffix(dict, withoutEnclitic, whitelistLower)) {
        return true;
      }
    }
  }

  return false;
}
