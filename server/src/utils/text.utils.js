export function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function matchCase(original, suggestion) {
  if (!original || !suggestion) return suggestion;
  if (/^\p{Lu}/u.test(suggestion)) return suggestion;
  if (/^\p{Lu}/u.test(original)) {
    return suggestion.charAt(0).toUpperCase() + suggestion.slice(1);
  }
  return suggestion;
}

export function overlapsRange(ranges, start, end) {
  return ranges.some((item) => start < item.end && end > item.start);
}

export function isAllCapsHeading(line) {
  const letters = line.match(/\p{L}/gu) || [];
  if (letters.length < 3 || line.length > 90) return false;
  return !/\p{Ll}/u.test(line);
}

export function isMetadataOrContactLine(line) {
  if (line.includes('|')) return true;
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(line)) return true;
  if (/^(nomor|no\.?|lampiran|lamp\.?|hal|perihal|tanggal|tgl\.?|yth\.?)\s*[:.]/iu.test(line)) {
    return true;
  }
  return false;
}

export function mergeAdjacentMarks(marks) {
  if (!marks || marks.length === 0) return [];
  const sorted = marks
    .filter((m) => m.end > m.start && (m.bold || m.italic || m.monospace))
    .sort((a, b) => a.start - b.start);

  const merged = [];
  for (const mark of sorted) {
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.end >= mark.start &&
      Boolean(prev.bold) === Boolean(mark.bold) &&
      Boolean(prev.italic) === Boolean(mark.italic) &&
      Boolean(prev.monospace) === Boolean(mark.monospace)
    ) {
      prev.end = Math.max(prev.end, mark.end);
    } else {
      merged.push({
        start: mark.start,
        end: mark.end,
        bold: Boolean(mark.bold),
        italic: Boolean(mark.italic),
        monospace: Boolean(mark.monospace),
      });
    }
  }
  return merged;
}

export function trimTextWithMarksAndCoords(rawText, rawMarks, rawCoords = null) {
  const leadingMatch = rawText.match(/^\s+/);
  const trailingMatch = rawText.match(/\s+$/);
  const lead = leadingMatch ? leadingMatch[0].length : 0;
  const trail = trailingMatch ? trailingMatch[0].length : 0;
  const endLimit = rawText.length - trail;

  if (endLimit <= lead) {
    return { text: '', marks: [], coords: rawCoords ? [] : null };
  }

  const trimmedText = rawText.slice(lead, endLimit);
  const shiftedMarks = [];

  for (const m of rawMarks || []) {
    const s = Math.max(0, m.start - lead);
    const e = Math.min(trimmedText.length, m.end - lead);
    if (e > s && (m.bold || m.italic || m.monospace)) {
      shiftedMarks.push({
        start: s,
        end: e,
        bold: Boolean(m.bold),
        italic: Boolean(m.italic),
        monospace: Boolean(m.monospace),
      });
    }
  }

  const slicedCoords = rawCoords ? rawCoords.slice(lead, endLimit) : null;

  return {
    text: trimmedText,
    marks: mergeAdjacentMarks(shiftedMarks),
    coords: slicedCoords,
  };
}

/**
 * Normalisasi karakter non-Latin1 agar StandardFonts pdf-lib (WinAnsi) tidak gagal encode.
 */
export function sanitizeWinAnsiText(str) {
  if (!str) return '';
  return str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\xFF]/g, '');
}
