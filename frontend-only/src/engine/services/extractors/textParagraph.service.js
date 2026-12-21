import { LIST_MARKER_REGEX } from '../../constants/document.constants.js';
import { isAllCapsHeading, isMetadataOrContactLine } from '../../utils/text.utils.js';

function shouldStartNewParagraph(prevLine, currentLine) {
  if (!prevLine) return true;
  if (isAllCapsHeading(currentLine) || isAllCapsHeading(prevLine)) return true;
  if (LIST_MARKER_REGEX.test(currentLine)) return true;
  if (isMetadataOrContactLine(currentLine) || isMetadataOrContactLine(prevLine)) return true;

  if (/[.!?:]$/.test(prevLine) && prevLine.length < 72 && /^\p{Lu}/u.test(currentLine)) {
    return true;
  }

  return false;
}

function buildPlainParagraph(index, text, indentLevel = 0) {
  const listMatch = text.match(LIST_MARKER_REGEX);
  return {
    index,
    text,
    style: {
      align: 'left',
      indentLevel,
      listMarker: listMatch ? listMatch[1] : null,
      isHeading: isAllCapsHeading(text),
      fontFamily: 'sans',
    },
    marks: [],
  };
}

/**
 * Memecah teks mentah (teks langsung, PDF, atau DOCX fallback) menjadi paragraf terstruktur.
 */
export function splitParagraphs(rawText, fileType = 'text') {
  if (!rawText || typeof rawText !== 'string') return [];

  const normalized = rawText
    .replace(/\r\n?/g, '\n')
    .replace(/^\s*--\s*\d+\s+of\s+\d+\s*--\s*$/gim, '');

  const rawBlocks = normalized.split(/\n\s*\n+/);
  const paragraphs = [];

  for (const block of rawBlocks) {
    const lines = block
      .split('\n')
      .map((line) => line.replace(/\s+/g, ' ').trim())
      .filter(Boolean);

    if (lines.length === 0) continue;

    if (fileType === 'docx') {
      paragraphs.push(buildPlainParagraph(paragraphs.length, lines.join(' ')));
      continue;
    }

    let currentBuffer = [];
    let prevLine = '';

    const pushCurrent = () => {
      if (currentBuffer.length === 0) return;
      const joined = currentBuffer.join(' ');
      const indentLevel = /^[a-zA-Z]\.\s+/.test(joined) ? 1 : 0;
      paragraphs.push(buildPlainParagraph(paragraphs.length, joined, indentLevel));
      currentBuffer = [];
    };

    for (const line of lines) {
      if (currentBuffer.length > 0 && shouldStartNewParagraph(prevLine, line)) {
        pushCurrent();
        currentBuffer = [line];
      } else {
        currentBuffer.push(line);
      }
      prevLine = line;
    }

    pushCurrent();
  }

  return paragraphs;
}
