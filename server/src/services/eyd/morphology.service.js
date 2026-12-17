import { ENCLITICS, PREFIX_RULES, SUFFIXES } from '../../constants/eyd.constants.js';

export function isKnownRoot(dict, candidate, whitelistLower) {
  return dict.has(candidate, { ignoreCase: true }) || whitelistLower.has(candidate);
}

function hasActiveCounterpartInDict(dict, baseStem) {
  const candidates = [`me${baseStem}`, `mem${baseStem}`, `men${baseStem}`, `meng${baseStem}`, `meny${baseStem}`];
  const first = baseStem[0];
  const rest = baseStem.slice(1);
  if (first === 'k') candidates.push(`meng${rest}`, `meng${rest}kan`, `meng${rest}i`);
  if (first === 'p') candidates.push(`mem${rest}`, `mem${rest}kan`, `mem${rest}i`);
  if (first === 's') candidates.push(`meny${rest}`, `meny${rest}kan`, `meny${rest}i`);
  if (first === 't') candidates.push(`men${rest}`, `men${rest}kan`, `men${rest}i`);
  return candidates.some((c) => dict.has(c, { ignoreCase: true }));
}

function matchesPrefixAndSuffix(dict, word, whitelistLower) {
  // Cek hanya akhiran (-kan, -an, -i) untuk kata serapan/panjang (>= 6 huruf) atau whitelist DJPb
  for (const suffix of SUFFIXES) {
    if (!suffix) continue;
    if (word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      if ((stem.length >= 6 || whitelistLower.has(stem)) && isKnownRoot(dict, stem, whitelistLower)) {
        return true;
      }
    }
  }

  // Awalan pasif di-: hanya sah jika menghasilkan kata kerja transitif (-kan/-i berakar >= 6)
  // atau memiliki pasangan aktif meN- di kamus (mencegah "dijalan"/"dirumah" lolos)
  if (word.startsWith('di') && word.length >= 8) {
    const afterDi = word.slice(2);
    for (const suffix of ['kan', 'i']) {
      if (afterDi.endsWith(suffix)) {
        const root = afterDi.slice(0, -suffix.length);
        if ((root.length >= 6 || whitelistLower.has(root)) && isKnownRoot(dict, root, whitelistLower)) {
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
        if ((root.length >= rule.minRoot || whitelistLower.has(root)) && isKnownRoot(dict, root, whitelistLower)) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Memeriksa apakah kata berimbuhan Bahasa Indonesia valid menurut dekomposisi afiks,
 * enklitik (-nya, -lah, -kah, dll.), dan aturan peluluhan K-T-S-P.
 */
export function hasValidAffixDecomposition(dict, lowerWord, whitelistLower) {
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
