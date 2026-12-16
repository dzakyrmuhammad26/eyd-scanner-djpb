import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import JSZip from 'jszip';
import { PDFDocument, PDFHexString, StandardFonts, rgb } from 'pdf-lib';
import { AppError } from '../utils/appError.js';
import {
  assertSafeXmlContent,
  maskDocxNonBodyGraphics,
  validateDocxZipSafety,
  validateFileSignature,
} from './extractor.service.js';

function decodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

function encodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildFlexibleWhitespacePattern(str) {
  const parts = str.split(/\s+/).filter((p) => p.length > 0);
  if (parts.length === 0) return '\\s+';
  const core = parts.map(escapeRegex).join('\\s+');
  const leading = /^\s/.test(str) ? '\\s+' : '';
  const trailing = /\s$/.test(str) ? '\\s+' : '';
  return `${leading}${core}${trailing}`;
}

function locateChangeInParagraphText(fullText, change, occupiedRanges) {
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

function isEnabledRunToggle(rPrXml, tagName) {
  const regex = new RegExp(`<w:${tagName}(?:\\s+w:val="([^"]*)")?\\s*/>`, 'i');
  const match = rPrXml.match(regex);
  if (!match) return false;
  const val = (match[1] || 'true').toLowerCase();
  return val !== '0' && val !== 'false' && val !== 'none';
}

/**
 * Menghitung minimal diff (longest common prefix + non-overlapping common suffix)
 * antara teks asli dan pengganti (PRD FR-A2 & Lampiran D).
 * Hanya karakter yang benar-benar berubah yang disentuh di dalam XML run,
 * sehingga formatting multi-run (bold/italic/color) di bagian yang sama tetap 100% utuh.
 */
export function computeMinimalDiff(original, replacement) {
  const orig = String(original ?? '');
  const repl = String(replacement ?? '');

  let prefixLen = 0;
  const minLen = Math.min(orig.length, repl.length);
  while (prefixLen < minLen && orig.charCodeAt(prefixLen) === repl.charCodeAt(prefixLen)) {
    prefixLen += 1;
  }
  // Jangan memotong di tengah surrogate pair UTF-16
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
function extractDocxParagraphRunsAndText(maskedBlock) {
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

    const rPrMatch = rInner.match(/<w:rPr\b[^>]*>[\s\S]*?<\/w:rPr>/);
    const rPr = rPrMatch ? rPrMatch[0] : '';
    if (isEnabledRunToggle(rPr, 'vanish') || isEnabledRunToggle(rPr, 'webHidden')) {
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
        tokens.push({
          type: 'sep',
          chars: [' '],
        });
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

/**
 * Patch satu blok <w:p> menggunakan maskedBlock (di mana <w:drawing>/<w:pict>/<w:del>/<mc:Fallback>
 * sudah dimasking spasi sepanjang aslinya), lalu terapkan minimal diff ke rawBlock asli
 * sehingga seluruh chart, diagram, gambar, field, teks vanish, dan formatting multi-run XML 100% utuh.
 */
function patchParagraphXmlBlock(rawBlock, maskedBlock, pendingChanges, usedChangeIds) {
  const { tokens, charMap, fullText } = extractDocxParagraphRunsAndText(maskedBlock);
  if (tokens.length === 0) return rawBlock;

  const normalizedParagraph = fullText.replace(/\s+/g, ' ').trim();
  if (!normalizedParagraph) return rawBlock;

  const candidateChanges = pendingChanges.filter((change) => {
    if (usedChangeIds.has(change.id)) return false;
    if (change.paragraphText) {
      const normTarget = change.paragraphText.replace(/\s+/g, ' ').trim();
      if (normTarget === normalizedParagraph) return true;
      if (
        normalizedParagraph.includes(normTarget) ||
        normTarget.includes(normalizedParagraph)
      ) {
        return true;
      }
    }
    return fullText.includes(change.original);
  });

  if (candidateChanges.length === 0) return rawBlock;

  const occupiedRanges = [];
  const edits = [];

  for (const change of candidateChanges) {
    const span = locateChangeInParagraphText(fullText, change, occupiedRanges);
    if (!span) continue;

    // FR-A7: Stale check — pastikan potongan teks pada offset cocok dengan teks asli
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
    if (edit.start === edit.end) {
      // Pure insertion (mis. "dimana" -> "di mana"): sisipkan ke 1 run saja tanpa menyentuh run lain
      if (edit.start > edit.spanStart && charMap[edit.start - 1]) {
        const { tokenIndex, charIndex } = charMap[edit.start - 1];
        const token = tokens[tokenIndex];
        if (token.type === 'text') {
          token.chars[charIndex] = `${token.chars[charIndex]}${edit.insertedText}`;
          token.modified = true;
          continue;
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
      continue;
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

  let updatedXml = rawBlock;
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i];
    if (token.type !== 'text' || !token.modified) continue;
    const newRunText = token.chars.join('');
    const encoded = encodeXmlEntities(newRunText);
    const replacementTag = `<w:t xml:space="preserve">${encoded}</w:t>`;
    updatedXml =
      updatedXml.slice(0, token.xmlStart) + replacementTag + updatedXml.slice(token.xmlEnd);
  }

  return updatedXml;
}

export async function patchOriginalDocxBuffer(buffer, acceptedChanges = []) {
  validateFileSignature(buffer, '.docx');

  if (!Array.isArray(acceptedChanges) || acceptedChanges.length === 0) {
    return buffer;
  }

  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (error) {
    throw new AppError(
      422,
      'DOCX_EXPORT_PARSE_FAILED',
      'Gagal membuka struktur arsip DOCX asli untuk pembaruan.',
      error.message
    );
  }

  validateDocxZipSafety(zip);

  const targetXmlFiles = Object.keys(zip.files).filter((filePath) =>
    /^word\/(document|header\d*|footer\d*)\.xml$/i.test(filePath)
  );

  if (targetXmlFiles.length === 0) {
    throw new AppError(422, 'INVALID_DOCX_STRUCTURE', 'File DOCX tidak memiliki word/document.xml.');
  }

  const usedChangeIds = new Set();
  const paragraphRegex = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;

  for (const xmlPath of targetXmlFiles) {
    const rawXml = await zip.file(xmlPath).async('string');
    assertSafeXmlContent(rawXml);
    const maskedXml = maskDocxNonBodyGraphics(rawXml);

    const paragraphSpans = [];
    let pMatch;
    while ((pMatch = paragraphRegex.exec(maskedXml)) !== null) {
      paragraphSpans.push({
        start: pMatch.index,
        end: pMatch.index + pMatch[0].length,
        maskedBlock: pMatch[0],
      });
    }

    if (paragraphSpans.length === 0) continue;

    // Proses maju untuk pencocokan urutan paragraf, lalu rakit mundur agar offset aman
    const replacements = [];
    for (const span of paragraphSpans) {
      const rawBlock = rawXml.slice(span.start, span.end);
      const patchedBlock = patchParagraphXmlBlock(
        rawBlock,
        span.maskedBlock,
        acceptedChanges,
        usedChangeIds
      );
      if (patchedBlock !== rawBlock) {
        replacements.push({
          start: span.start,
          end: span.end,
          patchedBlock,
        });
      }
    }

    if (replacements.length > 0) {
      let updatedXml = rawXml;
      for (let i = replacements.length - 1; i >= 0; i -= 1) {
        const rep = replacements[i];
        updatedXml =
          updatedXml.slice(0, rep.start) + rep.patchedBlock + updatedXml.slice(rep.end);
      }
      zip.file(xmlPath, updatedXml);
    }
  }

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

function sanitizeWinAnsiText(str) {
  if (!str) return '';
  // Pastikan karakter non-Latin1 khusus dinormalisasi agar StandardFonts pdf-lib tidak gagal encode
  return str
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[^\x20-\xFF]/g, '');
}

/**
 * Memodifikasi kata yang disetujui user langsung di atas halaman PDF asli menggunakan pdf-lib.
 * Seluruh garis, kolom, font halaman lain, tabel, chart, dan diagram tetap 100% utuh!
 */
export async function patchOriginalPdfBuffer(buffer, acceptedChanges = []) {
  validateFileSignature(buffer, '.pdf');

  const validPatches = (acceptedChanges || []).filter(
    (c) => c?.pdfPatch && typeof c.replacement === 'string'
  );
  if (validPatches.length === 0) {
    return buffer;
  }

  let pdfDoc;
  try {
    pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch (error) {
    throw new AppError(
      422,
      'PDF_EXPORT_PARSE_FAILED',
      'Gagal memuat PDF asli untuk penyuntingan.',
      error.message
    );
  }

  const fontCache = new Map();
  async function getFont(serif, bold, italic) {
    let fontEnum;
    if (serif) {
      if (bold && italic) fontEnum = StandardFonts.TimesRomanBoldItalic;
      else if (bold) fontEnum = StandardFonts.TimesRomanBold;
      else if (italic) fontEnum = StandardFonts.TimesRomanItalic;
      else fontEnum = StandardFonts.TimesRoman;
    } else {
      if (bold && italic) fontEnum = StandardFonts.HelveticaBoldOblique;
      else if (bold) fontEnum = StandardFonts.HelveticaBold;
      else if (italic) fontEnum = StandardFonts.HelveticaOblique;
      else fontEnum = StandardFonts.Helvetica;
    }

    if (!fontCache.has(fontEnum)) {
      fontCache.set(fontEnum, await pdfDoc.embedFont(fontEnum));
    }
    return fontCache.get(fontEnum);
  }

  const pages = pdfDoc.getPages();

  for (const change of validPatches) {
    const patch = change.pdfPatch;
    const pageIndex = (patch.page || 1) - 1;
    if (pageIndex < 0 || pageIndex >= pages.length) continue;

    const page = pages[pageIndex];
    const safeText = sanitizeWinAnsiText(change.replacement);
    const font = await getFont(patch.serif, patch.bold, patch.italic);

    // Tutup tepat pada lebar kata asli saja agar spasi setelah kata tidak tertutup atau menempel
    page.drawRectangle({
      x: patch.pdfLeft,
      y: patch.pdfBottom + 0.4,
      width: patch.pdfWidth,
      height: Math.max(4, patch.pdfHeight - 0.6),
      color: rgb(1, 1, 1),
    });

    if (safeText.length > 0) {
      let drawSize = patch.fontSize || 11;
      const measured = font.widthOfTextAtSize(safeText, drawSize);
      const allowedWidth = patch.pdfWidth;

      // Jika kata pengganti lebih lebar dari slot kata lama, kecilkan proporsional agar spasi setelah kata tetap utuh
      if (measured > allowedWidth && measured > 0) {
        drawSize = Math.max(drawSize * 0.68, drawSize * (allowedWidth / measured));
      }

      page.drawText(safeText, {
        x: patch.pdfLeft,
        y: patch.pdfBaselineY,
        size: drawSize,
        font,
        color: rgb(0.05, 0.05, 0.05),
      });
    }
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

function isHeadingText(text) {
  const letters = text.match(/\p{L}/gu) || [];
  return letters.length >= 3 && text.length <= 90 && !/\p{Ll}/u.test(text);
}

function buildStyledTextRuns(text, marks = [], fontName = 'Calibri', fontSize = 22, forceBold = false) {
  if (!text) return [new TextRun({ text: '', font: fontName, size: fontSize })];
  if (!Array.isArray(marks) || marks.length === 0) {
    return [
      new TextRun({
        text,
        font: fontName,
        size: fontSize,
        bold: forceBold || undefined,
      }),
    ];
  }

  const boundaries = new Set([0, text.length]);
  for (const m of marks) {
    if (m.start >= 0 && m.start <= text.length) boundaries.add(m.start);
    if (m.end >= 0 && m.end <= text.length) boundaries.add(m.end);
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);
  const runs = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;

    let bold = forceBold;
    let italic = false;
    for (const m of marks) {
      if (m.start <= segStart && m.end >= segEnd) {
        if (m.bold) bold = true;
        if (m.italic) italic = true;
      }
    }

    runs.push(
      new TextRun({
        text: text.slice(segStart, segEnd),
        font: fontName,
        size: fontSize,
        bold: bold || undefined,
        italics: italic || undefined,
      })
    );
  }

  return runs;
}

export async function generateCleanDocxBuffer(paragraphs = []) {
  if (!Array.isArray(paragraphs) || paragraphs.length === 0) {
    throw new AppError(400, 'PARAGRAPHS_REQUIRED', 'Daftar paragraf hasil review tidak boleh kosong.');
  }

  const docParagraphs = paragraphs.map((entry) => {
    const text = typeof entry === 'string' ? entry : entry?.text || '';
    const style = typeof entry === 'object' && entry?.style ? entry.style : {};
    const marks = typeof entry === 'object' && Array.isArray(entry?.marks) ? entry.marks : [];

    const fontName = style.fontFamily === 'serif' ? 'Times New Roman' : 'Calibri';
    const isCentered = style.align === 'center';
    const heading = Boolean(style.isHeading) || isHeadingText(text);

    let alignment = AlignmentType.LEFT;
    if (isCentered) alignment = AlignmentType.CENTER;
    else if (style.align === 'justify') alignment = AlignmentType.JUSTIFIED;
    else if (style.align === 'right') alignment = AlignmentType.RIGHT;

    const indentLevel = Number(style.indentLevel || 0);
    const hasListMarker = Boolean(style.listMarker);

    let indent;
    if (hasListMarker) {
      const baseLeft = 360 + indentLevel * 420;
      indent = { left: baseLeft, hanging: 360 };
    } else if (indentLevel > 0) {
      indent = { left: indentLevel * 420 };
    }

    const fontSize = isCentered && heading ? 26 : 24;

    return new Paragraph({
      alignment,
      indent,
      spacing: {
        after: isCentered ? 80 : 140,
        line: 276,
      },
      children: buildStyledTextRuns(
        text,
        marks,
        fontName,
        fontSize,
        heading && marks.length === 0
      ),
    });
  });

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: docParagraphs,
      },
    ],
  });

  return Packer.toBuffer(doc);
}

const CATEGORY_LABELS = {
  TYPO: 'Typo / Ejaan',
  KATA_BAKU: 'Kata Tidak Baku',
  EYD_TANDA_BACA: 'Tanda Baca EYD',
  KATA_ASING: 'Kata Asing (EYD V)',
};

const PDF_HIGHLIGHT_COLORS = {
  TYPO: [0.96, 0.45, 0.45],
  KATA_BAKU: [0.98, 0.78, 0.25],
  EYD_TANDA_BACA: [0.35, 0.72, 0.96],
  KATA_ASING: [0.72, 0.55, 0.96],
};

function formatReviewCommentBody(item) {
  const catLabel = CATEGORY_LABELS[item.category] || 'Temuan Review';
  const notePart = item.reviewNote?.trim()
    ? `Catatan: ${item.reviewNote.trim()}`
    : item.chosenSuggestion
    ? `Rekomendasi: ${item.chosenSuggestion}`
    : item.suggestions?.length > 0
    ? `Saran: ${item.suggestions.slice(0, 3).join(' / ')}`
    : '';
  const pieces = [`[${catLabel}]`, notePart, item.reason].filter(Boolean);
  return pieces.join(' — ');
}

function buildWordCommentXml(commentId, text, isoDate) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((l) => l.length > 0);
  const pXml = (lines.length > 0 ? lines : [''])
    .map(
      (line) =>
        `<w:p><w:r><w:t xml:space="preserve">${encodeXmlEntities(line)}</w:t></w:r></w:p>`
    )
    .join('');

  return `<w:comment w:id="${commentId}" w:author="Review EYD DJPb" w:date="${isoDate}" w:initials="EYD">${pXml}</w:comment>`;
}

function annotateParagraphXmlWithComments(rawBlock, maskedBlock, pendingItems, usedIds, allocateComment) {
  const { runs, fullText } = extractDocxParagraphRunsAndText(maskedBlock);
  if (runs.length === 0) return rawBlock;

  const normalizedParagraph = fullText.replace(/\s+/g, ' ').trim();
  if (!normalizedParagraph) return rawBlock;

  const candidates = pendingItems.filter((item) => {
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

  if (candidates.length === 0) return rawBlock;

  const occupiedRanges = [];
  const placedComments = [];

  for (const item of candidates) {
    const span = locateChangeInParagraphText(fullText, item, occupiedRanges);
    if (!span || span.end <= span.start) continue;

    occupiedRanges.push(span);
    usedIds.add(item.id);
    const commentId = allocateComment(formatReviewCommentBody(item));
    placedComments.push({
      commentId,
      start: span.start,
      end: span.end,
    });
  }

  if (placedComments.length === 0) return rawBlock;

  let updatedXml = rawBlock;

  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = runs[i];
    const startHere = placedComments.filter(
      (c) => c.start >= run.charStart && c.start < run.charEnd
    );
    const endHere = placedComments.filter(
      (c) => c.end > run.charStart && c.end <= run.charEnd
    );

    if (startHere.length === 0 && endHere.length === 0) continue;

    if (!run.canSplitText) {
      const prefix = startHere.map((c) => `<w:commentRangeStart w:id="${c.commentId}"/>`).join('');
      const suffix = endHere
        .map(
          (c) =>
            `<w:commentRangeEnd w:id="${c.commentId}"/><w:r><w:commentReference w:id="${c.commentId}"/></w:r>`
        )
        .join('');
      const replacement = `${prefix}${run.rawRunXml}${suffix}`;
      updatedXml =
        updatedXml.slice(0, run.xmlStart) + replacement + updatedXml.slice(run.xmlEnd);
      continue;
    }

    const cutPoints = new Set([run.charStart, run.charEnd]);
    for (const c of startHere) cutPoints.add(c.start);
    for (const c of endHere) cutPoints.add(c.end);
    const sortedCuts = Array.from(cutPoints).sort((a, b) => a - b);

    let replacementRunsXml = '';
    for (let j = 0; j < sortedCuts.length - 1; j += 1) {
      const segStart = sortedCuts[j];
      const segEnd = sortedCuts[j + 1];
      if (segEnd <= segStart) continue;

      for (const c of startHere) {
        if (c.start === segStart) {
          replacementRunsXml += `<w:commentRangeStart w:id="${c.commentId}"/>`;
        }
      }

      const sliceText = run.text.slice(segStart - run.charStart, segEnd - run.charStart);
      replacementRunsXml += `<w:r${run.attrs}>${run.rPr}<w:t xml:space="preserve">${encodeXmlEntities(
        sliceText
      )}</w:t></w:r>`;

      for (const c of endHere) {
        if (c.end === segEnd) {
          replacementRunsXml += `<w:commentRangeEnd w:id="${c.commentId}"/><w:r><w:commentReference w:id="${c.commentId}"/></w:r>`;
        }
      }
    }

    updatedXml =
      updatedXml.slice(0, run.xmlStart) + replacementRunsXml + updatedXml.slice(run.xmlEnd);
  }

  return updatedXml;
}

async function ensureDocxCommentMetadata(zip, commentXmlNodes) {
  const existingCommentsFile = zip.file('word/comments.xml');
  if (existingCommentsFile) {
    const existingXml = await existingCommentsFile.async('string');
    assertSafeXmlContent(existingXml);
    const updatedCommentsXml = existingXml.replace(
      /<\/w:comments>/i,
      `${commentXmlNodes.join('')}</w:comments>`
    );
    zip.file('word/comments.xml', updatedCommentsXml);
  } else {
    const commentsDoc =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${commentXmlNodes.join(
        ''
      )}</w:comments>`;
    zip.file('word/comments.xml', commentsDoc);
  }

  const contentTypesFile = zip.file('[Content_Types].xml');
  if (contentTypesFile) {
    const ctXml = await contentTypesFile.async('string');
    if (!/PartName="\/word\/comments\.xml"/i.test(ctXml)) {
      const overrideTag =
        '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>';
      zip.file('[Content_Types].xml', ctXml.replace(/<\/Types>/i, `${overrideTag}</Types>`));
    }
  }

  const relsPath = 'word/_rels/document.xml.rels';
  const relsFile = zip.file(relsPath);
  const commentsRelType =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';

  if (relsFile) {
    const relsXml = await relsFile.async('string');
    if (!relsXml.includes(commentsRelType)) {
      const existingIds = [...relsXml.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
      const nextRelNum = (existingIds.length > 0 ? Math.max(...existingIds) : 0) + 1;
      const relTag = `<Relationship Id="rId${nextRelNum}" Type="${commentsRelType}" Target="comments.xml"/>`;
      zip.file(relsPath, relsXml.replace(/<\/Relationships>/i, `${relTag}</Relationships>`));
    }
  } else {
    zip.file(
      relsPath,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="${commentsRelType}" Target="comments.xml"/>` +
        '</Relationships>'
    );
  }
}

/**
 * Menyisipkan Komentar Microsoft Word asli (word/comments.xml) pada file .docx asli
 * tanpa mengubah satu huruf pun isi teks atau formatting dokumen (risiko rusak format 0%).
 */
export async function annotateOriginalDocxBuffer(buffer, reviewAnnotations = []) {
  validateFileSignature(buffer, '.docx');

  if (!Array.isArray(reviewAnnotations) || reviewAnnotations.length === 0) {
    return buffer;
  }

  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (error) {
    throw new AppError(
      422,
      'DOCX_EXPORT_PARSE_FAILED',
      'Gagal membuka struktur arsip DOCX asli untuk menyematkan komentar review.',
      error.message
    );
  }

  validateDocxZipSafety(zip);

  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new AppError(422, 'INVALID_DOCX_STRUCTURE', 'File DOCX tidak memiliki word/document.xml.');
  }

  const rawXml = await docFile.async('string');
  assertSafeXmlContent(rawXml);
  const maskedXml = maskDocxNonBodyGraphics(rawXml);

  let nextCommentId = 0;
  const existingCommentsFile = zip.file('word/comments.xml');
  if (existingCommentsFile) {
    const existingXml = await existingCommentsFile.async('string');
    const existingIds = [...existingXml.matchAll(/w:id="(\d+)"/g)].map((m) => Number(m[1]));
    if (existingIds.length > 0) {
      nextCommentId = Math.max(...existingIds) + 1;
    }
  }

  const isoDate = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const commentXmlNodes = [];
  const allocateComment = (commentText) => {
    const id = nextCommentId;
    nextCommentId += 1;
    commentXmlNodes.push(buildWordCommentXml(id, commentText, isoDate));
    return id;
  };

  const usedIds = new Set();
  const paragraphRegex = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  const paragraphSpans = [];
  let pMatch;
  while ((pMatch = paragraphRegex.exec(maskedXml)) !== null) {
    paragraphSpans.push({
      start: pMatch.index,
      end: pMatch.index + pMatch[0].length,
      maskedBlock: pMatch[0],
    });
  }

  const replacements = [];
  for (const span of paragraphSpans) {
    const rawBlock = rawXml.slice(span.start, span.end);
    const annotatedBlock = annotateParagraphXmlWithComments(
      rawBlock,
      span.maskedBlock,
      reviewAnnotations,
      usedIds,
      allocateComment
    );
    if (annotatedBlock !== rawBlock) {
      replacements.push({
        start: span.start,
        end: span.end,
        annotatedBlock,
      });
    }
  }

  if (replacements.length === 0 || commentXmlNodes.length === 0) {
    return buffer;
  }

  let updatedXml = rawXml;
  for (let i = replacements.length - 1; i >= 0; i -= 1) {
    const rep = replacements[i];
    updatedXml =
      updatedXml.slice(0, rep.start) + rep.annotatedBlock + updatedXml.slice(rep.end);
  }
  zip.file('word/document.xml', updatedXml);

  await ensureDocxCommentMetadata(zip, commentXmlNodes);

  return zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

/**
 * Menyematkan anotasi PDF asli (/Highlight + catatan popup /Contents) ke file PDF asli
 * tanpa menggambar ulang atau menutup satu piksel pun teks/grafik asli.
 */
export async function annotateOriginalPdfBuffer(buffer, reviewAnnotations = []) {
  validateFileSignature(buffer, '.pdf');

  const validItems = (reviewAnnotations || []).filter((item) => item?.pdfPatch);
  if (validItems.length === 0) {
    return buffer;
  }

  let pdfDoc;
  try {
    pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch (error) {
    throw new AppError(
      422,
      'PDF_EXPORT_PARSE_FAILED',
      'Gagal memuat PDF asli untuk menyematkan anotasi review.',
      error.message
    );
  }

  const pages = pdfDoc.getPages();
  const ctx = pdfDoc.context;

  for (const item of validItems) {
    const pdfBoxes =
      Array.isArray(item.pdfBoxes) && item.pdfBoxes.length > 0
        ? item.pdfBoxes
        : [item.pdfPatch];
    const color = PDF_HIGHLIGHT_COLORS[item.category] || PDF_HIGHLIGHT_COLORS.TYPO;
    const noteText = formatReviewCommentBody(item);

    for (const box of pdfBoxes) {
      const pageIndex = (box.page || 1) - 1;
      if (pageIndex < 0 || pageIndex >= pages.length) continue;

      const x1 = Number(box.pdfLeft);
      const y1 = Number(box.pdfBottom);
      const x2 = x1 + Math.max(4, Number(box.pdfWidth || 10));
      const y2 = y1 + Math.max(8, Number(box.pdfHeight || 12));

      const annotDict = ctx.obj({
        Type: 'Annot',
        Subtype: 'Highlight',
        Rect: [x1, y1, x2, y2],
        QuadPoints: [x1, y2, x2, y2, x1, y1, x2, y1],
        C: color,
        CA: 0.36,
        F: 4,
        T: PDFHexString.fromText('Review EYD DJPb'),
        Contents: PDFHexString.fromText(noteText),
      });

      const annotRef = ctx.register(annotDict);
      pages[pageIndex].node.addAnnot(annotRef);
    }
  }

  const pdfBytes = await pdfDoc.save();
  return Buffer.from(pdfBytes);
}

/**
 * Membuat dokumen Word (.docx) berisi daftar catatan review terstruktur
 * untuk input teks tempelan langsung (yang tidak berasal dari file .docx/.pdf).
 */
export async function generateReviewReportDocxBuffer({
  fileName = 'Teks Langsung',
  reviewAnnotations = [],
}) {
  const children = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: `LAPORAN HASIL REVIEW EYD & TYPO — ${fileName}`,
          font: 'Calibri',
          size: 28,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `Total temuan untuk ditindaklanjuti: ${reviewAnnotations.length}`,
          font: 'Calibri',
          size: 22,
          italics: true,
        }),
      ],
    }),
  ];

  if (reviewAnnotations.length === 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: 'Tidak ada temuan yang ditandai untuk direvisi.',
            font: 'Calibri',
            size: 22,
          }),
        ],
      })
    );
  } else {
    reviewAnnotations.forEach((item, idx) => {
      const catLabel = CATEGORY_LABELS[item.category] || 'Temuan';
      const paraNum = Number.isInteger(item.paragraphIndex) ? item.paragraphIndex + 1 : 1;
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: `${idx + 1}. [Paragraf ${paraNum} • ${catLabel}] "${item.original}"`,
              font: 'Calibri',
              size: 22,
              bold: true,
            }),
          ],
        }),
        new Paragraph({
          indent: { left: 360 },
          spacing: { after: 140 },
          children: [
            new TextRun({
              text: formatReviewCommentBody(item),
              font: 'Calibri',
              size: 21,
            }),
          ],
        })
      );
    });
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });
  return Packer.toBuffer(doc);
}
