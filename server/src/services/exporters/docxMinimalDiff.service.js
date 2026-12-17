import { escapeRegex } from '../../utils/text.utils.js';
import { decodeXmlEntities, encodeXmlEntities, isEnabledXmlToggle } from '../../utils/xml.utils.js';

function buildFlexibleWhitespacePattern(str) {
  const parts = str.split(/\s+/).filter((p) => p.length > 0);
  if (parts.length === 0) return '\\s+';
  const core = parts.map(escapeRegex).join('\\s+');
  const leading = /^\s/.test(str) ? '\\s+' : '';
  const trailing = /\s$/.test(str) ? '\\s+' : '';
  return `${leading}${core}${trailing}`;
}

export function locateChangeInParagraphText(fullText, change, occupiedRanges) {
  const { original, contextBefore = '', contextAfter = '' } = change;
  if (!original) return null;

  const isFree = (start, end) =>
    !occupiedRanges.some((r) => start < r.end && end > r.start);

  const exactNeedle = `${contextBefore}${original}${contextAfter}`;
  if (exactNeedle.length > original.length) {
    let fromIdx = 0;
    while (fromIdx <= fullText.length) {
      const found = fullText.indexOf(exactNeedle, fromIdx);
      if (found === -1) break;
      const targetStart = found + contextBefore.length;
      const targetEnd = targetStart + original.length;
      if (isFree(targetStart, targetEnd)) {
        return { start: targetStart, end: targetEnd };
      }
      fromIdx = found + 1;
    }
  }

  try {
    const beforePat = contextBefore ? buildFlexibleWhitespacePattern(contextBefore) : '';
    const origPat = /^\s+$/.test(original)
      ? `\\s{${original.length},}`
      : buildFlexibleWhitespacePattern(original);
    const afterPat = contextAfter ? buildFlexibleWhitespacePattern(contextAfter) : '';
    const flexRegex = new RegExp(`(${beforePat})(${origPat})(${afterPat})`, 'gu');

    let match;
    while ((match = flexRegex.exec(fullText)) !== null) {
      const targetStart = match.index + match[1].length;
      const targetEnd = targetStart + match[2].length;
      if (isFree(targetStart, targetEnd)) {
        return { start: targetStart, end: targetEnd };
      }
      if (match[0].length === 0) flexRegex.lastIndex += 1;
    }
  } catch {
    // Lanjut ke fallback eksak
  }

  let searchFrom = 0;
  while (searchFrom <= fullText.length) {
    const idx = fullText.indexOf(original, searchFrom);
    if (idx === -1) break;
    const end = idx + original.length;
    if (isFree(idx, end)) {
      return { start: idx, end };
    }
    searchFrom = idx + 1;
  }

  return null;
}

export function findParagraphChangeCandidates(fullText, items, usedIds) {
  const normalizedParagraph = fullText.replace(/\s+/g, ' ').trim();
  if (!normalizedParagraph) return [];

  return items.filter((item) => {
    if (usedIds.has(item.id)) return false;
    if (item.paragraphText) {
      const normTarget = item.paragraphText.replace(/\s+/g, ' ').trim();
      if (
        normTarget === normalizedParagraph ||
        normalizedParagraph.includes(normTarget) ||
        normTarget.includes(normalizedParagraph)
      ) {
        return true;
      }
    }
    return fullText.includes(item.original);
  });
}

/**
 * Menghitung minimal diff (longest common prefix + non-overlapping common suffix)
 * antara teks asli dan pengganti (PRD FR-A2 & Lampiran D).
 */
export function computeMinimalDiff(original, replacement) {
  const orig = String(original ?? '');
  const repl = String(replacement ?? '');

  let prefixLen = 0;
  const minLen = Math.min(orig.length, repl.length);
  while (prefixLen < minLen && orig.charCodeAt(prefixLen) === repl.charCodeAt(prefixLen)) {
    prefixLen += 1;
  }
  if (
    prefixLen > 0 &&
    orig.charCodeAt(prefixLen - 1) >= 0xd800 &&
    orig.charCodeAt(prefixLen - 1) <= 0xdbff
  ) {
    prefixLen -= 1;
  }

  let suffixLen = 0;
  const maxSuffix = Math.min(orig.length - prefixLen, repl.length - prefixLen);
  while (
    suffixLen < maxSuffix &&
    orig.charCodeAt(orig.length - 1 - suffixLen) === repl.charCodeAt(repl.length - 1 - suffixLen)
  ) {
    suffixLen += 1;
  }
  if (
    suffixLen > 0 &&
    orig.charCodeAt(orig.length - suffixLen) >= 0xdc00 &&
    orig.charCodeAt(orig.length - suffixLen) <= 0xdfff
  ) {
    suffixLen -= 1;
  }

  return {
    prefixLen,
    suffixLen,
    minimalStartOffset: prefixLen,
    minimalEndOffset: orig.length - suffixLen,
    insertedText: repl.slice(prefixLen, repl.length - suffixLen),
  };
}

/**
 * Mengurai daftar token teks pada satu paragraf XML (<w:p>) dengan mengabaikan
 * teks tersembunyi (<w:vanish/> / <w:webHidden/>) dan complex field (<w:fldChar>).
 */
export function extractDocxParagraphRunsAndText(maskedBlock) {
  const runRegex = /<w:r\b([^>]*)>([\s\S]*?)<\/w:r>/g;
  const tokenRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/g;
  const runs = [];
  const tokens = [];
  const charMap = [];
  let fullText = '';
  let fieldDepth = 0;
  let rMatch;

  while ((rMatch = runRegex.exec(maskedBlock)) !== null) {
    const rFull = rMatch[0];
    const rAttrs = rMatch[1] || '';
    const rInner = rMatch[2] || '';

    const fldRegex = /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/>/gi;
    let fldMatch;
    let hasFieldControl = false;
    while ((fldMatch = fldRegex.exec(rFull)) !== null) {
      hasFieldControl = true;
      const fldType = fldMatch[1].toLowerCase();
      if (fldType === 'begin') fieldDepth += 1;
      else if (fldType === 'end') fieldDepth = Math.max(0, fieldDepth - 1);
    }
    if (hasFieldControl || fieldDepth > 0) continue;

    const rPr = rInner.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/)?.[0] || '';
    if (isEnabledXmlToggle(rPr, 'vanish') || isEnabledXmlToggle(rPr, 'webHidden')) {
      continue;
    }

    const runCharStart = fullText.length;
    const tMatches = [...rInner.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)];
    const hasNonTextContent =
      /<w:(tab|br|drawing|pict|object|sym|cr)\b/i.test(rInner) || tMatches.length !== 1;

    tokenRegex.lastIndex = 0;
    let match;
    while ((match = tokenRegex.exec(rFull)) !== null) {
      if (match[0].startsWith('<w:t')) {
        const decoded = decodeXmlEntities(match[1]);
        const tokenIndex = tokens.length;
        const chars = decoded.split('');
        tokens.push({
          type: 'text',
          xmlStart: rMatch.index + match.index,
          xmlEnd: rMatch.index + match.index + match[0].length,
          chars,
          modified: false,
        });
        chars.forEach((ch, charIndex) => {
          fullText += ch;
          charMap.push({ tokenIndex, charIndex });
        });
      } else {
        const tokenIndex = tokens.length;
        tokens.push({ type: 'sep', chars: [' '] });
        fullText += ' ';
        charMap.push({ tokenIndex, charIndex: 0 });
      }
    }

    const runCharEnd = fullText.length;
    if (runCharEnd > runCharStart) {
      runs.push({
        xmlStart: rMatch.index,
        xmlEnd: rMatch.index + rFull.length,
        rawRunXml: rFull,
        attrs: rAttrs,
        rPr,
        charStart: runCharStart,
        charEnd: runCharEnd,
        canSplitText: !hasNonTextContent,
        text: fullText.slice(runCharStart, runCharEnd),
      });
    }
  }

  return { runs, tokens, charMap, fullText };
}

function applyMinimalEditToTokens(edit, tokens, charMap) {
  if (edit.start === edit.end) {
    if (edit.start > edit.spanStart && charMap[edit.start - 1]) {
      const { tokenIndex, charIndex } = charMap[edit.start - 1];
      const token = tokens[tokenIndex];
      if (token.type === 'text') {
        token.chars[charIndex] = `${token.chars[charIndex]}${edit.insertedText}`;
        token.modified = true;
        return;
      }
    }
    if (edit.start < edit.spanEnd && charMap[edit.start]) {
      const { tokenIndex, charIndex } = charMap[edit.start];
      const token = tokens[tokenIndex];
      if (token.type === 'text') {
        token.chars[charIndex] = `${edit.insertedText}${token.chars[charIndex]}`;
        token.modified = true;
      }
    }
    return;
  }

  let placed = false;
  for (let idx = edit.start; idx < edit.end; idx += 1) {
    const { tokenIndex, charIndex } = charMap[idx];
    const token = tokens[tokenIndex];
    if (token.type !== 'text') continue;

    if (!placed) {
      token.chars[charIndex] = edit.insertedText;
      placed = true;
    } else {
      token.chars[charIndex] = '';
    }
    token.modified = true;
  }
}

/**
 * Menerapkan minimal diff pada satu blok paragraf XML (<w:p>) sehingga formatting
 * multi-run, chart, diagram, dan field tetap utuh 100%.
 */
export function patchParagraphXmlBlock(rawBlock, maskedBlock, pendingChanges, usedChangeIds) {
  const { tokens, charMap, fullText } = extractDocxParagraphRunsAndText(maskedBlock);
  if (tokens.length === 0) return rawBlock;

  const candidateChanges = findParagraphChangeCandidates(fullText, pendingChanges, usedChangeIds);
  if (candidateChanges.length === 0) return rawBlock;

  const occupiedRanges = [];
  const edits = [];

  for (const change of candidateChanges) {
    const span = locateChangeInParagraphText(fullText, change, occupiedRanges);
    if (!span) continue;

    const matchedSlice = fullText.slice(span.start, span.end);
    if (
      matchedSlice !== change.original &&
      matchedSlice.replace(/\s+/g, ' ') !== String(change.original).replace(/\s+/g, ' ')
    ) {
      continue;
    }

    const touchesTextRun = charMap
      .slice(span.start, span.end)
      .some((pos) => tokens[pos.tokenIndex].type === 'text');
    if (!touchesTextRun) continue;

    const diff = computeMinimalDiff(matchedSlice, change.replacement);
    const minStart = span.start + diff.minimalStartOffset;
    const minEnd = span.start + diff.minimalEndOffset;

    if (minStart === minEnd && diff.insertedText.length === 0) {
      usedChangeIds.add(change.id);
      continue;
    }

    occupiedRanges.push(span);
    usedChangeIds.add(change.id);
    edits.push({
      spanStart: span.start,
      spanEnd: span.end,
      start: minStart,
      end: minEnd,
      insertedText: diff.insertedText,
    });
  }

  if (edits.length === 0) return rawBlock;

  edits.sort((a, b) => b.start - a.start);
  for (const edit of edits) {
    applyMinimalEditToTokens(edit, tokens, charMap);
  }

  let updatedXml = rawBlock;
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i];
    if (token.type !== 'text' || !token.modified) continue;
    const encoded = encodeXmlEntities(token.chars.join(''));
    const replacementTag = `<w:t xml:space="preserve">${encoded}</w:t>`;
    updatedXml =
      updatedXml.slice(0, token.xmlStart) + replacementTag + updatedXml.slice(token.xmlEnd);
  }

  return updatedXml;
}
