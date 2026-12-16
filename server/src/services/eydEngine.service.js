import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkWord, isEnglishWord, isWhitelisted } from './spellchecker.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nonstandardPath = path.join(__dirname, '../data/nonstandard-words.json');
const nameMarkersPath = path.join(__dirname, '../data/name-markers.json');
const nonstandardData = JSON.parse(readFileSync(nonstandardPath, 'utf8'));
const nameMarkersData = JSON.parse(readFileSync(nameMarkersPath, 'utf8'));

const NONSTANDARD_WORDS = nonstandardData.words || {};
const NONSTANDARD_PHRASES = Object.entries(nonstandardData.phrases || {}).sort(
  ([a], [b]) => b.length - a.length
);
const NAME_MARKERS = new Set((nameMarkersData.markers || []).map((m) => m.toLowerCase()));
// Penanda tempat umum yang hanya menskip nama diri jika kata sesudahnya diawali huruf kapital
const GENERIC_PLACE_MARKERS = new Set(['jalan', 'kabupaten', 'kecamatan', 'kelurahan', 'desa']);

const ABBREVIATIONS_BEFORE_DOT = new Set([
  'a.n',
  'u.b',
  's.d',
  'dll',
  'dst',
  'dkk',
  'no',
  'tgl',
  'yth',
  'dr',
  'drs',
  'ir',
  'rp',
  'hal',
  'lamp',
  'kep',
  'thn',
  'bpk',
  'ibu',
  'sdr',
  'sdri',
  'prof',
  'hj',
  'h',
  'st',
  'sh',
  'se',
  'mm',
  'ak',
  'ca',
  'm.si',
  'jl',
  'jln',
]);

const ROMAN_NUMERAL_REGEX = /^(?=[MDCLXVI]+$)M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/;

// Bentuk terikat (bound prefixes) yang sah saat dirangkai dengan tanda hubung (mis. multi-gedung, non-aktif, antar-instansi)
const BOUND_HYPHEN_PREFIXES = new Set([
  'multi',
  'non',
  'sub',
  'pra',
  'pasca',
  'antar',
  'intra',
  'ekstra',
  'ultra',
  'infra',
  'semi',
  'anti',
  'pro',
  'eks',
  'swa',
  'dwi',
  'tri',
  'panca',
  'mikro',
  'makro',
  'inter',
  'trans',
  're',
  'bi',
  'e',
]);

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchCase(original, suggestion) {
  if (!original || !suggestion) return suggestion;
  if (/^\p{Lu}/u.test(suggestion)) return suggestion;
  if (/^\p{Lu}/u.test(original)) {
    return suggestion.charAt(0).toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

function overlapsRange(ranges, start, end) {
  return ranges.some((item) => start < item.end && end > item.start);
}

function hasStyleMark(marks, start, end, predicate) {
  if (!Array.isArray(marks) || marks.length === 0) return false;
  const minOverlap = Math.max(1, Math.ceil((end - start) * 0.5));
  return marks.some((m) => {
    if (!predicate(m)) return false;
    const overlap = Math.min(m.end, end) - Math.max(m.start, start);
    return overlap >= minOverlap;
  });
}

function isFormattedAsForeignOrCode(marks, start, end) {
  return hasStyleMark(marks, start, end, (m) => Boolean(m.italic || m.monospace));
}

function isFormattedAsMonospace(marks, start, end) {
  return hasStyleMark(marks, start, end, (m) => Boolean(m.monospace));
}

function isPrecededByNameMarker(text, start, token) {
  if (start <= 0) return false;
  const before = text.slice(0, start).trimEnd();
  if (!before) return false;
  const prevMatch = before.match(/(?:^|[\s(,;:/"'-])([\p{L}.]+)$/u);
  if (!prevMatch) return false;
  const cleanPrev = prevMatch[1].replace(/\.+$/, '').toLowerCase();
  if (!cleanPrev || !NAME_MARKERS.has(cleanPrev)) return false;

  if (GENERIC_PLACE_MARKERS.has(cleanPrev)) {
    return /^\p{Lu}/u.test(token);
  }
  return true;
}

/**
 * Tandai rentang teks teknis (email, URL, domain, nomor surat ber-slash)
 * agar tidak dipotong oleh pemeriksa tanda baca atau typo.
 */
function findProtectedSpans(text) {
  const spans = [];
  const patterns = [
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    /https?:\/\/[^\s)]+|www\.[^\s)]+/gi,
    /\b[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.(?:com|id|go\.id|ac\.id|co\.id|or\.id|org|net|edu|gov|io|dev)\b/gi,
    /\b[\p{L}\p{N}.-]+(?:\/[\p{L}\p{N}.-]+)+\b/gu,
  ];

  for (const regex of patterns) {
    let match;
    while ((match = regex.exec(text)) !== null) {
      spans.push({
        start: match.index,
        end: match.index + match[0].length,
      });
    }
  }

  return spans;
}

function collectNonstandardPhraseIssues(text, issues, protectedSpans) {
  for (const [wrongPhrase, standardPhrase] of NONSTANDARD_PHRASES) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}_-])${escapeRegex(wrongPhrase)}(?![\\p{L}\\p{N}_-])`,
      'giu'
    );

    let match;
    while ((match = pattern.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      const original = match[0];
      const suggestion = matchCase(original, standardPhrase);

      if (original === suggestion) continue;
      if (overlapsRange(protectedSpans, start, end)) continue;
      if (overlapsRange(issues, start, end)) continue;

      issues.push({
        start,
        end,
        original,
        suggestions: [suggestion],
        category: 'KATA_BAKU',
        rule: 'Penulisan Kata / Imbuhan EYD',
        reason: `Penulisan "${original}" tidak sesuai kaidah EYD/KBBI. Gunakan "${suggestion}".`,
      });
    }
  }
}

function collectNonstandardWordIssues(text, issues, protectedSpans, marks = []) {
  const wordRegex = /(?<![\p{L}\p{N}_.-])([\p{L}]+(?:'[\p{L}]+)?)(?![\p{L}\p{N}_.-])/gu;
  let match;

  while ((match = wordRegex.exec(text)) !== null) {
    const original = match[1];
    const start = match.index;
    const end = start + original.length;

    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;
    if (isFormattedAsMonospace(marks, start, end)) continue;
    // Jangan tandai kata Inggris yang memang sengaja dicetak miring (mis. "gold *standard*")
    if (hasStyleMark(marks, start, end, (m) => Boolean(m.italic)) && isEnglishWord(original)) {
      continue;
    }

    const standard = NONSTANDARD_WORDS[original.toLowerCase()];
    if (!standard) continue;

    const suggestion = matchCase(original, standard);
    if (original === suggestion) continue;

    issues.push({
      start,
      end,
      original,
      suggestions: [suggestion],
      category: 'KATA_BAKU',
      rule: 'Kata Baku KBBI',
      reason: `"${original}" merupakan bentuk tidak baku. Kata baku menurut KBBI adalah "${suggestion}".`,
    });
  }
}

function collectPunctuationIssues(text, issues, protectedSpans) {
  // 1. Spasi sebelum tanda baca (, ; : ? ! .)
  const spaceBeforePunct = /(\S)( +)([,;:.?!])/gu;
  let match;
  while ((match = spaceBeforePunct.exec(text)) !== null) {
    const start = match.index + match[1].length;
    const end = match.index + match[0].length;
    const punct = match[3];
    const original = text.slice(start, end);

    if (punct === '.' && text[end] === '.') continue;
    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;

    issues.push({
      start,
      end,
      original,
      suggestions: [punct],
      category: 'EYD_TANDA_BACA',
      rule: 'Spasi Sebelum Tanda Baca',
      reason: `Menurut EYD, tidak boleh ada spasi sebelum tanda "${punct}".`,
    });
  }

  // 2. Tidak ada spasi setelah tanda baca (, ; ? !) saat diikuti huruf
  const missingSpaceAfterPunct = /([,;?!])(\p{L})/gu;
  while ((match = missingSpaceAfterPunct.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const original = match[0];
    const suggestion = `${match[1]} ${match[2]}`;

    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;

    issues.push({
      start,
      end,
      original,
      suggestions: [suggestion],
      category: 'EYD_TANDA_BACA',
      rule: 'Spasi Setelah Tanda Baca',
      reason: `Tambahkan satu spasi setelah tanda "${match[1]}" sesuai kaidah EYD.`,
    });
  }

  // 3. Spasi ganda di dalam kalimat
  const doubleSpace = /(\S)( {2,})(\S)/gu;
  while ((match = doubleSpace.exec(text)) !== null) {
    const start = match.index + match[1].length;
    const end = start + match[2].length;
    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;

    issues.push({
      start,
      end,
      original: match[2],
      suggestions: [' '],
      category: 'EYD_TANDA_BACA',
      rule: 'Spasi Ganda',
      reason: 'Gunakan satu spasi tunggal antar-kata.',
    });
  }

  // 4. Tanda baca ganda tidak sah (,, ;; ?? !! atau .. bukan ...)
  const repeatedPunct = /(,,+|;;+|\?\?+|!!+|(?<!\.)\.\.(?!\.))/gu;
  while ((match = repeatedPunct.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const original = match[0];
    const singleChar = original[0];
    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;

    issues.push({
      start,
      end,
      original,
      suggestions: [singleChar],
      category: 'EYD_TANDA_BACA',
      rule: 'Tanda Baca Ganda',
      reason: `Tanda baca "${original}" berulang secara tidak baku. Gunakan satu tanda "${singleChar}".`,
    });
  }

  // 5. Huruf pertama setelah akhir kalimat (. ? !) harus kapital
  const sentenceCapital = /([.?!])(\s+)(\p{Ll}[\p{L}-]*)/gu;
  while ((match = sentenceCapital.exec(text)) !== null) {
    const punctIndex = match.index;
    const punctChar = match[1];
    const wordStart = punctIndex + 1 + match[2].length;
    const lowerWord = match[3];

    if (overlapsRange(protectedSpans, punctIndex, wordStart + lowerWord.length)) continue;

    if (punctChar === '.') {
      const beforeText = text.slice(0, punctIndex);
      const tokenBefore = beforeText.match(/([\p{L}.]+)$/u)?.[1] || '';
      const cleanAbbr = tokenBefore.toLowerCase();

      if (
        ABBREVIATIONS_BEFORE_DOT.has(cleanAbbr) ||
        /^[\p{L}]$/u.test(tokenBefore) ||
        /\d$/.test(beforeText)
      ) {
        continue;
      }
    }

    if (/^e-\p{Lu}/u.test(lowerWord)) continue;

    const start = wordStart;
    const end = wordStart + 1;
    const originalChar = text.slice(start, end);
    const upperChar = originalChar.toUpperCase();

    if (originalChar === upperChar || overlapsRange(issues, start, end)) continue;

    issues.push({
      start,
      end,
      original: originalChar,
      suggestions: [upperChar],
      category: 'EYD_TANDA_BACA',
      rule: 'Huruf Kapital Awal Kalimat',
      reason: 'Huruf pertama pada awal kalimat harus ditulis dengan huruf kapital sesuai EYD.',
    });
  }
}

function isSentenceStartPosition(text, start) {
  if (start === 0) return true;
  const before = text.slice(0, start);
  const punctMatch = before.match(/([.?!])\s+$/);
  if (!punctMatch) return false;

  if (punctMatch[1] === '.') {
    const beforeDot = before.slice(0, punctMatch.index);
    const prevToken = beforeDot.match(/([\p{L}.]+)$/u)?.[1]?.toLowerCase() || '';
    if (
      ABBREVIATIONS_BEFORE_DOT.has(prevToken) ||
      NAME_MARKERS.has(prevToken) ||
      /^[\p{L}]$/u.test(prevToken) ||
      /\d$/.test(beforeDot)
    ) {
      return false;
    }
  }

  return true;
}

function isFollowedByCapitalizedWord(text, end) {
  const after = text.slice(end);
  return /^\s+\p{Lu}/u.test(after);
}

function isLikelySpecialToken(text, token, start, end, checkCapitalizedWords, docFreq = null) {
  if (token.length < 3) return true;

  // Akronim huruf besar semua atau angka Romawi
  if (/^[\p{Lu}-]+$/u.test(token)) return true;
  if (ROMAN_NUMERAL_REGEX.test(token)) return true;

  // Identifier CamelCase / PascalCase (contoh: GlowframeStudio, MonSAKTI, eRekon)
  if (/\p{Ll}\p{Lu}/u.test(token)) return true;

  // Menempel ke angka, slash, @, atau titik domain/email
  const prevChar = start > 0 ? text[start - 1] : '';
  const nextChar = end < text.length ? text[end] : '';
  if (/[\d/@._]/.test(prevChar) || /[\d/@_]/.test(nextChar)) {
    return true;
  }

  // L5: Didahului penanda nama diri / gelar / jalan / perusahaan (Bapak, Dr., Jl., PT, dll.)
  if (isPrecededByNameMarker(text, start, token)) {
    return true;
  }

  // Kata berhuruf kapital (Proper Noun: nama orang, jalan, kota, instansi)
  if (!checkCapitalizedWords && /^\p{Lu}/u.test(token)) {
    // Jika berada di tengah kalimat -> hampir pasti Nama Diri / Instansi / Tempat -> lewati!
    if (!isSentenceStartPosition(text, start)) {
      return true;
    }
    // Jika di awal kalimat, tetapi diikuti kata berhuruf kapital juga (Title Case / Nama Instansi) -> lewati!
    if (isFollowedByCapitalizedWord(text, end)) {
      return true;
    }
    // L5: Jika kata kapital di awal kalimat muncul >= 2 kali di dokumen -> kemungkinan besar Nama Diri
    if (docFreq && (docFreq.get(token.toLowerCase()) || 0) >= 2) {
      return true;
    }
  }

  return false;
}

function evaluateUnknownWord({
  token,
  start,
  end,
  issues,
  showForeignInfo,
  docFreq,
}) {
  const result = checkWord(token);
  if (result.correct) return;

  // L6: Deteksi kata bahasa Inggris yang belum dicetak miring (Info EYD V, bukan Typo merah)
  if (isEnglishWord(token)) {
    if (showForeignInfo) {
      issues.push({
        start,
        end,
        original: token,
        suggestions: [],
        category: 'KATA_ASING',
        severity: 'info',
        rule: 'Kata Asing (EYD V)',
        reason: `Kata bahasa Inggris "${token}" belum dicetak miring. Pertimbangkan cetak miring (italic) sesuai EYD V atau gunakan padanan bahasa Indonesia.`,
      });
    }
    return;
  }

  // L7: Konsistensi dokumen — istilah khusus yang konsisten muncul >= 3 kali bukan typo
  if (docFreq && (docFreq.get(token.toLowerCase()) || 0) >= 3) {
    return;
  }

  issues.push({
    start,
    end,
    original: token,
    suggestions: result.suggestions,
    category: 'TYPO',
    rule: 'Ejaan Kamus Bahasa Indonesia',
    reason:
      result.suggestions.length > 0
        ? `Kata "${token}" tidak ditemukan di kamus. Kemungkinan salah ketik.`
        : `Kata "${token}" tidak dikenali dalam kamus atau daftar istilah DJPb.`,
  });
}

function collectTypoIssues(text, issues, protectedSpans, options = {}) {
  const {
    checkCapitalizedWords = false,
    showForeignInfo = true,
    marks = [],
    docFreq = null,
  } = options;
  const tokenRegex = /[\p{L}]+(?:[-'][\p{L}]+)*/gu;
  let match;

  while ((match = tokenRegex.exec(text)) !== null) {
    const token = match[0];
    const start = match.index;
    const end = start + token.length;

    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;
    // L1: Skip kata yang sudah dicetak miring (italic sesuai EYD V) atau font monospace (kode)
    if (isFormattedAsForeignOrCode(marks, start, end)) continue;
    if (isLikelySpecialToken(text, token, start, end, checkCapitalizedWords, docFreq)) continue;
    if (isWhitelisted(token)) continue;

    if (token.includes('-')) {
      const parts = token.split('-');
      const allPartsValid = parts.every(
        (part, idx) =>
          part.length < 3 ||
          (idx === 0 && BOUND_HYPHEN_PREFIXES.has(part.toLowerCase())) ||
          isWhitelisted(part) ||
          checkWord(part).correct
      );
      if (allPartsValid) continue;

      let cursor = start;
      for (let idx = 0; idx < parts.length; idx += 1) {
        const part = parts[idx];
        const partStart = cursor;
        const partEnd = partStart + part.length;
        cursor = partEnd + 1;

        if (
          part.length < 3 ||
          (idx === 0 && BOUND_HYPHEN_PREFIXES.has(part.toLowerCase())) ||
          isWhitelisted(part) ||
          /^[\p{Lu}]+$/u.test(part) ||
          (!checkCapitalizedWords && /^\p{Lu}/u.test(part))
        ) {
          continue;
        }
        if (overlapsRange(issues, partStart, partEnd)) continue;

        evaluateUnknownWord({
          token: part,
          start: partStart,
          end: partEnd,
          issues,
          showForeignInfo,
          docFreq,
        });
      }
      continue;
    }

    evaluateUnknownWord({
      token,
      start,
      end,
      issues,
      showForeignInfo,
      docFreq,
    });
  }
}

export function analyzeParagraph(text, paragraphIndex = 0, options = {}) {
  if (!text || typeof text !== 'string') return [];

  const {
    checkCapitalizedWords = false,
    showForeignInfo = true,
    marks = [],
    docFreq = null,
  } = options;
  const protectedSpans = findProtectedSpans(text);
  const issues = [];

  collectNonstandardPhraseIssues(text, issues, protectedSpans);
  collectNonstandardWordIssues(text, issues, protectedSpans, marks);
  collectPunctuationIssues(text, issues, protectedSpans);
  collectTypoIssues(text, issues, protectedSpans, {
    checkCapitalizedWords,
    showForeignInfo,
    marks,
    docFreq,
  });

  issues.sort((a, b) => a.start - b.start || a.end - b.end);

  const deduplicated = [];
  let lastEnd = -1;

  for (const item of issues) {
    if (item.start < lastEnd) continue;
    const filteredSuggestions = (item.suggestions || []).filter((s) => s !== item.original);
    if (
      item.category !== 'TYPO' &&
      item.category !== 'KATA_ASING' &&
      filteredSuggestions.length === 0
    ) {
      continue;
    }

    deduplicated.push({
      id: `p${paragraphIndex}-${deduplicated.length}`,
      paragraphIndex,
      start: item.start,
      end: item.end,
      original: item.original,
      suggestions: filteredSuggestions,
      category: item.category,
      severity: item.severity || (item.category === 'KATA_ASING' ? 'info' : 'error'),
      rule: item.rule,
      reason: item.reason,
    });
    lastEnd = item.end;
  }

  return deduplicated;
}
