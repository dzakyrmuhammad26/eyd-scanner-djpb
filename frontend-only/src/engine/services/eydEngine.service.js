import {
  collectNonstandardPhraseIssues,
  collectNonstandardWordIssues,
} from './eyd/nonstandard.service.js';
import { findProtectedSpans } from './eyd/protectedSpans.service.js';
import { collectPunctuationIssues } from './eyd/punctuation.service.js';
import { collectTypoIssues } from './eyd/typoDetector.service.js';

/**
 * Menganalisis satu paragraf untuk menemukan kata tidak baku, kesalahan tanda baca EYD V,
 * kata asing belum dimiringkan, dan typo kamus Bahasa Indonesia.
 */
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
