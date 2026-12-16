import { AppError } from '../utils/appError.js';
import { analyzeParagraph } from './eydEngine.service.js';
import { extractTextFromBuffer, splitParagraphs } from './extractor.service.js';
import { initSpellchecker } from './spellchecker.service.js';

function computePdfGeometryForIssue(paragraph, issue) {
  const coords = paragraph._charCoords;
  if (!Array.isArray(coords) || coords.length === 0) return null;

  const slice = coords.slice(issue.start, issue.end).filter(Boolean);
  if (slice.length === 0) return null;

  // Kelompokkan per baris visual (page + lineY) agar kata yang terpotong ganti baris punya 2 box rapi
  const groups = [];
  for (const c of slice) {
    const last = groups[groups.length - 1];
    if (last && last.page === c.page && Math.abs(last.lineY - c.lineY) <= 4) {
      last.left = Math.min(last.left, c.left);
      last.right = Math.max(last.right, c.right);
      last.top = Math.min(last.top, c.top);
      last.height = Math.max(last.height, c.height);
      last.pdfLeft = Math.min(last.pdfLeft, c.pdfLeft);
      last.pdfRight = Math.max(last.pdfRight, c.pdfRight);
      last.pdfBottom = Math.min(last.pdfBottom, c.pdfBottom);
      last.pdfTop = Math.max(last.pdfTop, c.pdfTop);
    } else {
      groups.push({ ...c });
    }
  }

  const boxes = groups.map((g) => ({
    page: g.page,
    leftPct: Number(((g.left / g.pageWidth) * 100).toFixed(3)),
    topPct: Number(((g.top / g.pageHeight) * 100).toFixed(3)),
    widthPct: Number(((Math.max(3, g.right - g.left) / g.pageWidth) * 100).toFixed(3)),
    heightPct: Number(((g.height / g.pageHeight) * 100).toFixed(3)),
  }));

  // Hitung ruang aman ke karakter berikutnya pada baris yang sama untuk pdf-lib export
  const firstGroup = groups[0];
  const nextCharCoord = coords[issue.end];
  let maxPdfWidth = firstGroup.pdfRight - firstGroup.pdfLeft + firstGroup.fontSize * 1.5;
  if (
    nextCharCoord &&
    nextCharCoord.page === firstGroup.page &&
    Math.abs(nextCharCoord.lineY - firstGroup.lineY) <= 4 &&
    nextCharCoord.pdfLeft > firstGroup.pdfLeft
  ) {
    maxPdfWidth = Math.max(
      firstGroup.pdfRight - firstGroup.pdfLeft,
      nextCharCoord.pdfRight - firstGroup.pdfLeft - 0.5
    );
  }

  const pdfPatch = {
    page: firstGroup.page,
    pdfLeft: Number(firstGroup.pdfLeft.toFixed(2)),
    pdfBottom: Number(firstGroup.pdfBottom.toFixed(2)),
    pdfWidth: Number(Math.max(2, firstGroup.pdfRight - firstGroup.pdfLeft).toFixed(2)),
    pdfHeight: Number(Math.max(6, firstGroup.pdfTop - firstGroup.pdfBottom).toFixed(2)),
    pdfBaselineY: Number(firstGroup.pdfBaselineY.toFixed(2)),
    maxPdfWidth: Number(maxPdfWidth.toFixed(2)),
    fontSize: Number(firstGroup.fontSize.toFixed(2)),
    bold: Boolean(firstGroup.bold),
    italic: Boolean(firstGroup.italic),
    serif: Boolean(firstGroup.serif),
  };

  const pdfBoxes = groups.map((g) => ({
    page: g.page,
    pdfLeft: Number(g.pdfLeft.toFixed(2)),
    pdfBottom: Number(g.pdfBottom.toFixed(2)),
    pdfWidth: Number(Math.max(2, g.pdfRight - g.pdfLeft).toFixed(2)),
    pdfHeight: Number(Math.max(6, g.pdfTop - g.pdfBottom).toFixed(2)),
  }));

  return { boxes, pdfPatch, pdfBoxes };
}

function computeDocumentFrequency(paragraphs) {
  const docFreq = new Map();
  const tokenRegex = /[\p{L}]+(?:[-'][\p{L}]+)*/gu;

  for (const paragraph of paragraphs) {
    if (!paragraph?.text) continue;
    const matches = paragraph.text.match(tokenRegex);
    if (!matches) continue;
    for (const token of matches) {
      const lower = token.toLowerCase();
      docFreq.set(lower, (docFreq.get(lower) || 0) + 1);
      if (lower.includes('-')) {
        for (const part of lower.split('-')) {
          if (part.length >= 3) {
            docFreq.set(part, (docFreq.get(part) || 0) + 1);
          }
        }
      }
    }
  }

  return docFreq;
}

function buildScanReport({
  fileName,
  fileType,
  pageCount,
  rawText,
  prebuiltParagraphs,
  hasMinimalSelectableText = false,
  options = {},
}) {
  initSpellchecker();

  const paragraphs =
    Array.isArray(prebuiltParagraphs)
      ? prebuiltParagraphs
      : splitParagraphs(rawText, fileType);

  // Untuk input teks langsung (bukan file PDF/DOCX bergambar/chart), tetap wajib tidak kosong
  if (fileType === 'text' && paragraphs.length === 0) {
    throw new AppError(422, 'EMPTY_DOCUMENT', 'Tidak ada paragraf teks yang dapat dipindai.');
  }

  // L7: Hitung frekuensi kata seluruh dokumen dalam 1 pass untuk mendeteksi istilah khusus yang konsisten
  const docFreq = computeDocumentFrequency(paragraphs);

  const allIssues = [];
  const byCategory = {
    TYPO: 0,
    KATA_BAKU: 0,
    EYD_TANDA_BACA: 0,
    KATA_ASING: 0,
  };

  let wordCount = 0;

  for (const paragraph of paragraphs) {
    const words = paragraph.text.match(/[\p{L}\p{N}-]+/gu);
    wordCount += words ? words.length : 0;

    const paragraphIssues = analyzeParagraph(paragraph.text, paragraph.index, {
      ...options,
      marks: paragraph.marks || [],
      docFreq,
    });
    for (const issue of paragraphIssues) {
      if (fileType === 'pdf') {
        const geo = computePdfGeometryForIssue(paragraph, issue);
        if (geo) {
          issue.boxes = geo.boxes;
          issue.pdfPatch = geo.pdfPatch;
          issue.pdfBoxes = geo.pdfBoxes;
        }
      }
      allIssues.push(issue);
      if (byCategory[issue.category] !== undefined) {
        byCategory[issue.category] += 1;
      }
    }
  }

  // Bersihkan data internal _charCoords agar payload JSON ke browser tetap ringan
  const cleanParagraphs = paragraphs.map(({ _charCoords, _bodyRightX, ...rest }) => rest);

  return {
    meta: {
      fileName,
      fileType,
      pageCount: pageCount ?? null,
      paragraphCount: cleanParagraphs.length,
      wordCount,
      hasMinimalSelectableText: Boolean(hasMinimalSelectableText || cleanParagraphs.length === 0),
      scannedAt: new Date().toISOString(),
    },
    summary: {
      totalIssues: allIssues.length,
      byCategory,
    },
    paragraphs: cleanParagraphs,
    issues: allIssues,
  };
}

export async function scanDocumentBuffer({ buffer, originalName, options = {} }) {
  const { fileType, rawText, pageCount, paragraphs, hasMinimalSelectableText } =
    await extractTextFromBuffer(buffer, originalName);
  return buildScanReport({
    fileName: originalName,
    fileType,
    pageCount,
    rawText,
    prebuiltParagraphs: paragraphs,
    hasMinimalSelectableText,
    options,
  });
}

export function scanRawText(text, options = {}) {
  return buildScanReport({
    fileName: 'Teks Langsung',
    fileType: 'text',
    rawText: text,
    options,
  });
}
