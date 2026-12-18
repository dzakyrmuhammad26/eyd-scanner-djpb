import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ABBREVIATIONS_BEFORE_DOT,
  BOUND_HYPHEN_ENCLITICS,
  BOUND_HYPHEN_PREFIXES,
  GENERIC_PLACE_MARKERS,
  ROMAN_NUMERAL_REGEX,
} from '../../constants/eyd.constants.js';
import { overlapsRange } from '../../utils/text.utils.js';
import { checkWord, isEnglishWord, isWhitelisted } from '../spellchecker.service.js';
import { isFormattedAsForeignOrCode } from './nonstandard.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nameMarkersPath = path.join(__dirname, '../../data/name-markers.json');
const nameMarkersData = JSON.parse(readFileSync(nameMarkersPath, 'utf8'));
const NAME_MARKERS = new Set((nameMarkersData.markers || []).map((m) => m.toLowerCase()));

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
  return /^\s+\p{Lu}/u.test(text.slice(end));
}

function isLikelySpecialToken(text, token, start, end, checkCapitalizedWords, docFreq = null) {
  if (token.length < 3) return true;
  if (/^[\p{Lu}-]+$/u.test(token)) return true;
  if (ROMAN_NUMERAL_REGEX.test(token)) return true;
  // Identifier CamelCase / PascalCase (contoh: GlowframeStudio, MonSAKTI, eRekon)
  if (/\p{Ll}\p{Lu}/u.test(token)) return true;

  const prevChar = start > 0 ? text[start - 1] : '';
  const nextChar = end < text.length ? text[end] : '';
  if (/[\d/@._]/.test(prevChar) || /[\d/@_]/.test(nextChar)) {
    return true;
  }

  // L5: Didahului penanda nama diri / gelar / jalan / perusahaan (Bapak, Dr., Jl., PT, dll.)
  if (isPrecededByNameMarker(text, start, token)) {
    return true;
  }

  if (!checkCapitalizedWords && /^\p{Lu}/u.test(token)) {
    if (!isSentenceStartPosition(text, start)) return true;
    if (isFollowedByCapitalizedWord(text, end)) return true;
    if (docFreq && (docFreq.get(token.toLowerCase()) || 0) >= 2) return true;
  }

  return false;
}

function isValidHyphenPart(part, idx, totalParts) {
  return (
    part.length < 3 ||
    (idx === 0 && BOUND_HYPHEN_PREFIXES.has(part.toLowerCase())) ||
    (idx > 0 && idx === totalParts - 1 && BOUND_HYPHEN_ENCLITICS.has(part.toLowerCase())) ||
    isWhitelisted(part)
  );
}

function evaluateUnknownWord({ token, start, end, issues, showForeignInfo, docFreq }) {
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

  // L7: Konsistensi dokumen — istilah khusus tanpa saran typo kamus yang konsisten muncul >= 3 kali bukan typo
  if (result.suggestions.length === 0 && docFreq && (docFreq.get(token.toLowerCase()) || 0) >= 3) {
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

function collectHyphenatedTokenIssues(token, start, { issues, checkCapitalizedWords, showForeignInfo, docFreq }) {
  // Cek bentuk utuh terlebih dahulu (menangani kata ulang berimbuhan seperti perundang-undangan & sebenar-benarnya)
  const wholeResult = checkWord(token);
  if (wholeResult.correct) return;

  // Cek apakah seluruh token berhubung merupakan istilah Inggris utuh (mis. e-commerce, zero-trust)
  if (isEnglishWord(token)) {
    evaluateUnknownWord({
      token,
      start,
      end: start + token.length,
      issues,
      showForeignInfo,
      docFreq,
    });
    return;
  }

  const parts = token.split('-');
  const allPartsValid = parts.every(
    (part, idx) => isValidHyphenPart(part, idx, parts.length) || checkWord(part).correct
  );
  if (allPartsValid) return;

  // Jika bagian kata tidak valid dan bentuk utuh memiliki saran reduplikasi khusus (mis. "sebenar-benar" -> "sebenar-benarnya")
  if (wholeResult.suggestions.some((s) => s.includes('-'))) {
    issues.push({
      start,
      end: start + token.length,
      original: token,
      suggestions: wholeResult.suggestions,
      category: 'TYPO',
      rule: 'Ejaan Kamus Bahasa Indonesia',
      reason: `Penulisan kata ulang "${token}" kurang tepat. Kemungkinan maksud Anda adalah "${wholeResult.suggestions[0]}".`,
    });
    return;
  }

  let cursor = start;
  for (let idx = 0; idx < parts.length; idx += 1) {
    const part = parts[idx];
    const partStart = cursor;
    const partEnd = partStart + part.length;
    cursor = partEnd + 1;

    if (
      isValidHyphenPart(part, idx, parts.length) ||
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
}

/**
 * Mengumpulkan temuan typo dan kata asing (EYD V) pada level token dengan pipeline L1–L7.
 */
export function collectTypoIssues(text, issues, protectedSpans, options = {}) {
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
    if (isFormattedAsForeignOrCode(marks, start, end)) continue;
    if (isLikelySpecialToken(text, token, start, end, checkCapitalizedWords, docFreq)) continue;
    if (isWhitelisted(token)) continue;

    if (token.includes('-')) {
      collectHyphenatedTokenIssues(token, start, {
        issues,
        checkCapitalizedWords,
        showForeignInfo,
        docFreq,
      });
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
