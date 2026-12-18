import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { escapeRegex, matchCase, overlapsRange } from '../../utils/text.utils.js';
import { isEnglishWord } from '../spellchecker.service.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const nonstandardPath = path.join(__dirname, '../../data/nonstandard-words.json');
const nonstandardData = JSON.parse(readFileSync(nonstandardPath, 'utf8'));

const NONSTANDARD_WORDS = nonstandardData.words || {};
const NONSTANDARD_PHRASES = Object.entries(nonstandardData.phrases || {}).sort(
  ([a], [b]) => b.length - a.length
);

export function hasStyleMark(marks, start, end, predicate) {
  if (!Array.isArray(marks) || marks.length === 0) return false;
  const minOverlap = Math.max(1, Math.ceil((end - start) * 0.5));
  return marks.some((m) => {
    if (!predicate(m)) return false;
    const overlap = Math.min(m.end, end) - Math.max(m.start, start);
    return overlap >= minOverlap;
  });
}

export function isFormattedAsForeignOrCode(marks, start, end) {
  return hasStyleMark(marks, start, end, (m) => Boolean(m.italic || m.monospace));
}

export function isFormattedAsMonospace(marks, start, end) {
  return hasStyleMark(marks, start, end, (m) => Boolean(m.monospace));
}

/**
 * Mendeteksi frasa tidak baku sesuai KBBI / EYD (mis. "di analisa" -> "dianalisis").
 */
export function collectNonstandardPhraseIssues(text, issues, protectedSpans) {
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

/**
 * Mendeteksi kata tidak baku tunggal menurut daftar KBBI (mis. "tehnik" -> "teknik").
 */
export function collectNonstandardWordIssues(text, issues, protectedSpans, marks = []) {
  // Izinkan tanda titik akhir kalimat (mis. "resiko." atau "tsb."), tetapi hindari fragmen singkatan/domain (mis. "s.d." / "a.b")
  const wordRegex =
    /(?<![\p{L}\p{N}_-]|[\p{L}\p{N}]\.)([\p{L}]+(?:'[\p{L}]+)?)(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/gu;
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
