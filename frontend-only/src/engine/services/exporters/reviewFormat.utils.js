import { CATEGORY_LABELS } from '../../constants/document.constants.js';

/**
 * Memformat isi catatan review untuk komentar Word, anotasi PDF, dan laporan DOCX.
 */
export function formatReviewCommentBody(item) {
  const catLabel = CATEGORY_LABELS[item.category] || 'Temuan Review';
  const notePart = item.reviewNote?.trim()
    ? `Catatan: ${item.reviewNote.trim()}`
    : item.chosenSuggestion
    ? `Rekomendasi: ${item.chosenSuggestion}`
    : item.suggestions?.length > 0
    ? `Saran: ${item.suggestions.slice(0, 3).join(' / ')}`
    : '';
  return [`[${catLabel}]`, notePart, item.reason].filter(Boolean).join(' — ');
}
