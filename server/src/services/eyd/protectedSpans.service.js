/**
 * Menandai rentang teks teknis (email, URL, domain, nomor surat ber-slash)
 * agar tidak dipotong oleh pemeriksa tanda baca atau typo.
 */
export function findProtectedSpans(text) {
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
