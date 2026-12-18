import { ABBREVIATIONS_BEFORE_DOT } from '../../constants/eyd.constants.js';
import { overlapsRange } from '../../utils/text.utils.js';

function collectSpaceBeforePunctuation(text, issues, protectedSpans) {
  const regex = /(\S)( +)([,;:.?!])/gu;
  let match;
  while ((match = regex.exec(text)) !== null) {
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
}

function collectMissingSpaceAfterPunctuation(text, issues, protectedSpans) {
  const regex = /([,;?!])(\p{L})/gu;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;

    if (overlapsRange(protectedSpans, start, end)) continue;
    if (overlapsRange(issues, start, end)) continue;

    issues.push({
      start,
      end,
      original: match[0],
      suggestions: [`${match[1]} ${match[2]}`],
      category: 'EYD_TANDA_BACA',
      rule: 'Spasi Setelah Tanda Baca',
      reason: `Tambahkan satu spasi setelah tanda "${match[1]}" sesuai kaidah EYD.`,
    });
  }
}

function collectDoubleSpaces(text, issues, protectedSpans) {
  const regex = /(\S)( {2,})(\S)/gu;
  let match;
  while ((match = regex.exec(text)) !== null) {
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
}

function collectRepeatedPunctuation(text, issues, protectedSpans) {
  const regex = /(,,+|;;+|\?\?+|!!+|(?<!\.)\.\.(?!\.))/gu;
  let match;
  while ((match = regex.exec(text)) !== null) {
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
}

function collectSentenceStartCapitalization(text, issues, protectedSpans) {
  const regex = /([.?!])(\s+)(\p{Ll}[\p{L}-]*)/gu;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const punctIndex = match.index;
    const punctChar = match[1];
    const wordStart = punctIndex + 1 + match[2].length;
    const lowerWord = match[3];

    if (overlapsRange(protectedSpans, punctIndex, wordStart + lowerWord.length)) continue;

    if (punctChar === '.') {
      const beforeText = text.slice(0, punctIndex);
      if (beforeText.endsWith('.')) continue;
      const tokenBefore = beforeText.match(/([\p{L}.]+)$/u)?.[1] || '';
      if (
        ABBREVIATIONS_BEFORE_DOT.has(tokenBefore.toLowerCase()) ||
        /^[\p{L}]$/u.test(tokenBefore) ||
        /^(?:[\p{L}]\.)+[\p{L}]$/u.test(tokenBefore) ||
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

/**
 * Mengumpulkan seluruh temuan tanda baca, spasi, dan huruf kapital awal kalimat sesuai EYD V.
 */
export function collectPunctuationIssues(text, issues, protectedSpans) {
  collectSpaceBeforePunctuation(text, issues, protectedSpans);
  collectMissingSpaceAfterPunctuation(text, issues, protectedSpans);
  collectDoubleSpaces(text, issues, protectedSpans);
  collectRepeatedPunctuation(text, issues, protectedSpans);
  collectSentenceStartCapitalization(text, issues, protectedSpans);
}
