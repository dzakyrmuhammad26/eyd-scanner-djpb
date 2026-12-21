import {
  LIST_MARKER_REGEX,
  MAX_PDF_PAGES,
  MONOSPACE_FONT_REGEX,
} from '../../constants/document.constants.js';
import { AppError } from '../../utils/appError.js';
import { toUint8Array } from '../../utils/fileValidation.utils.js';
import {
  isAllCapsHeading,
  isMetadataOrContactLine,
  mergeAdjacentMarks,
  trimTextWithMarksAndCoords,
} from '../../utils/text.utils.js';

let pdfjsLibInstance = null;

export function setPdfjsLib(lib) {
  pdfjsLibInstance = lib;
}

async function getPdfjsLib() {
  if (!pdfjsLibInstance) {
    pdfjsLibInstance = await import('pdfjs-dist');
  }
  return pdfjsLibInstance;
}

function inspectPdfFontStyle(styles, fontName) {
  const styleObj = styles?.[fontName] || {};
  const combined = `${fontName || ''} ${styleObj.fontFamily || ''}`.toLowerCase();
  return {
    bold: /bold|black|heavy|demi|semibold|-bd\b/i.test(combined),
    italic: /italic|oblique|-it\b/i.test(combined),
    monospace: MONOSPACE_FONT_REGEX.test(combined),
    serif:
      /serif|times|georgia|cambria|garamond|palatino|bookman/i.test(combined) &&
      !/sans/i.test(combined),
  };
}

/**
 * Bobot lebar relatif karakter Latin agar pemotongan kotak per-kata di dalam
 * satu item PDF multi-kata berhenti persis di huruf terakhir kata.
 */
function getRelativeGlyphWeight(ch) {
  if (ch === ' ') return 0.27;
  if ('iljI1.,;:!\'|`'.includes(ch)) return 0.30;
  if ('tfr()[]{}'.includes(ch)) return 0.38;
  if ('sczJ?/-'.includes(ch)) return 0.50;
  if ('mw'.includes(ch)) return 0.84;
  if ('MW'.includes(ch)) return 0.92;
  if (ch >= 'A' && ch <= 'Z') return 0.68;
  return 0.56;
}

function buildCharCoord({
  pageNum,
  lineY,
  left,
  right,
  topVy,
  boxHeight,
  baselineY,
  pageWidth,
  pageHeight,
  viewport,
  fontSize,
  bold,
  italic,
  serif,
}) {
  const [pdfLeft, pdfBottom] = viewport.convertToPdfPoint(left, topVy + boxHeight);
  const [pdfRight, pdfTop] = viewport.convertToPdfPoint(right, topVy);
  const [, pdfBaselineY] = viewport.convertToPdfPoint(left, baselineY);

  return {
    page: pageNum,
    lineY,
    left,
    right,
    top: topVy,
    height: boxHeight,
    pageWidth,
    pageHeight,
    pdfLeft,
    pdfRight,
    pdfBottom,
    pdfTop,
    pdfBaselineY,
    fontSize,
    bold,
    italic,
    serif,
  };
}

function groupLineItemsByColumnGap(items, baseFontSize) {
  const sortedItems = [...items].sort((a, b) => a.x - b.x);
  const itemGroups = [];
  let currentGroup = [];
  let lastRight = null;

  for (const it of sortedItems) {
    if (lastRight !== null && it.x - lastRight > baseFontSize * 2.8) {
      if (currentGroup.length > 0) itemGroups.push(currentGroup);
      currentGroup = [it];
    } else {
      currentGroup.push(it);
    }
    lastRight = Math.max(lastRight ?? 0, it.x + it.width);
  }
  if (currentGroup.length > 0) itemGroups.push(currentGroup);
  return itemGroups;
}

/**
 * Memecah satu baris visual PDF menjadi beberapa segmen horizontal apabila terdapat
 * celah tab/kolom lebar (misal kolom kiri-kanan CV atau label kotak diagram/chart).
 */
function splitVisualLineIntoSegments(vLine, pageNum, viewport) {
  const pageWidth = viewport.width || 595;
  const pageHeight = viewport.height || 842;
  const itemGroups = groupLineItemsByColumnGap(vLine.items, vLine.fontSize);
  const segments = [];

  for (const group of itemGroups) {
    let rawText = '';
    const rawMarks = [];
    const rawCoords = [];
    let prevEndX = null;
    let prevItem = null;
    let minX = Infinity;
    let maxX = -Infinity;
    let serifChars = 0;
    let sansChars = 0;

    for (const it of group) {
      const piece = it.str.replace(/\t/g, ' ');
      if (!piece) continue;

      const fs = it.fontSize || vLine.fontSize || 11;
      const effectiveWidth =
        it.width > 0 ? it.width : Math.max(2, piece.length * fs * 0.45);
      const topVy = it.y - fs * 0.84;
      const boxHeight = fs * 1.08;
      const lineY = Math.round(vLine.y);

      if (piece.trim().length > 0) {
        minX = Math.min(minX, it.x);
        maxX = Math.max(maxX, it.x + effectiveWidth);
      }

      if (prevEndX !== null && !rawText.endsWith(' ') && !piece.startsWith(' ')) {
        const gap = it.x - prevEndX;
        if (gap > fs * 0.16) {
          rawText += ' ';
          rawCoords.push(
            buildCharCoord({
              pageNum,
              lineY,
              left: prevEndX,
              right: Math.max(prevEndX + fs * 0.2, it.x),
              topVy,
              boxHeight,
              baselineY: it.y,
              pageWidth,
              pageHeight,
              viewport,
              fontSize: fs,
              bold: prevItem?.bold || false,
              italic: prevItem?.italic || false,
              serif: prevItem?.serif || false,
            })
          );
        }
      }

      const startIdx = rawText.length;
      rawText += piece;
      const endIdx = rawText.length;

      const chars = Array.from(piece);
      const weights = chars.map(getRelativeGlyphWeight);
      const totalWeight = weights.reduce((acc, w) => acc + w, 0) || 1;
      let cumulativeWeight = 0;

      for (let k = 0; k < chars.length; k += 1) {
        const cLeft = it.x + (cumulativeWeight / totalWeight) * effectiveWidth;
        cumulativeWeight += weights[k];
        const cRight = it.x + (cumulativeWeight / totalWeight) * effectiveWidth;
        rawCoords.push(
          buildCharCoord({
            pageNum,
            lineY,
            left: cLeft,
            right: cRight,
            topVy,
            boxHeight,
            baselineY: it.y,
            pageWidth,
            pageHeight,
            viewport,
            fontSize: fs,
            bold: it.bold,
            italic: it.italic,
            serif: it.serif,
          })
        );
      }

      if (it.bold || it.italic || it.monospace) {
        rawMarks.push({
          start: startIdx,
          end: endIdx,
          bold: it.bold,
          italic: it.italic,
          monospace: Boolean(it.monospace),
        });
      }

      const nonSpaceLen = piece.trim().length;
      if (it.serif) serifChars += nonSpaceLen;
      else sansChars += nonSpaceLen;

      prevEndX = it.x + effectiveWidth;
      prevItem = it;
    }

    const { text, marks, coords } = trimTextWithMarksAndCoords(rawText, rawMarks, rawCoords);
    if (!text) continue;
    if (/^(?:--\s*\d+\s+of\s+\d+\s*--|\d{1,3})$/i.test(text)) continue;

    segments.push({
      text,
      marks,
      coords,
      y: vLine.y,
      fontSize: vLine.fontSize,
      minX: Number.isFinite(minX) ? minX : 0,
      maxX: Number.isFinite(maxX) ? maxX : pageWidth,
      pageRightLimit: pageWidth - 24,
      isMultiColumnSegment: itemGroups.length > 1,
      serifChars,
      sansChars,
    });
  }

  return segments;
}

function collectVisualLinesFromTextContent(textContent, viewport) {
  const rawItems = [];
  for (const item of textContent.items || []) {
    if (!('str' in item) || !item.str) continue;
    const tm = item.transform || [12, 0, 0, 12, 0, 0];
    const [vx, vy] = viewport.convertToViewportPoint(tm[4], tm[5]);
    if (!Number.isFinite(vx) || !Number.isFinite(vy)) continue;

    const matrixScale = Math.hypot(tm[0], tm[1]) || 0;
    const itemHeight = Number.isFinite(item.height) && item.height > 0 ? item.height : 0;
    const fontSize = Math.max(6, Math.max(itemHeight, matrixScale) || 11);
    const fontStyle = inspectPdfFontStyle(textContent.styles, item.fontName);

    rawItems.push({
      str: item.str,
      x: vx,
      y: vy,
      width: Number.isFinite(item.width) ? item.width : 0,
      fontSize,
      ...fontStyle,
    });
  }

  const visualLines = [];
  for (const item of rawItems) {
    let targetLine = null;
    for (let i = visualLines.length - 1; i >= Math.max(0, visualLines.length - 5); i -= 1) {
      const candidate = visualLines[i];
      const tol = Math.max(3, Math.max(candidate.fontSize, item.fontSize) * 0.45);
      if (Math.abs(candidate.y - item.y) <= tol) {
        targetLine = candidate;
        break;
      }
    }

    if (!targetLine) {
      visualLines.push({ y: item.y, fontSize: item.fontSize, items: [item] });
    } else {
      targetLine.items.push(item);
      targetLine.fontSize = Math.max(targetLine.fontSize, item.fontSize);
    }
  }

  visualLines.sort((a, b) => a.y - b.y);
  return visualLines;
}

function reconstructParagraphsOnPage(builtLines, pageWidth, allParagraphs) {
  const bodyCandidates = builtLines.filter((l) => l.text.length >= 25 && !l.isMultiColumnSegment);
  const refLines = bodyCandidates.length > 0 ? bodyCandidates : builtLines;
  const sortedLefts = refLines.map((l) => l.minX).sort((a, b) => a - b);
  const sortedRights = refLines.map((l) => l.maxX).sort((a, b) => b - a);
  const sortedSizes = refLines.map((l) => l.fontSize).sort((a, b) => a - b);

  const medianBodyFontSize = sortedSizes[Math.floor(sortedSizes.length / 2)] || 11;
  const bodyLeftX = sortedLefts[0];
  const bodyRightX = Math.max(bodyLeftX + 100, sortedRights[0] || pageWidth - 40);
  const bodySpan = Math.max(100, bodyRightX - bodyLeftX);

  let activePara = null;

  const flushActiveParagraph = () => {
    if (!activePara) return;
    const isJustified =
      activePara.align !== 'center' &&
      activePara.lineCount >= 2 &&
      activePara.reachedRightMargin;

    const fontFamily =
      activePara.serifChars >= activePara.sansChars && activePara.serifChars > 0
        ? 'serif'
        : 'sans';

    allParagraphs.push({
      index: allParagraphs.length,
      text: activePara.text,
      style: {
        align: isJustified ? 'justify' : activePara.align,
        indentLevel: activePara.indentLevel,
        listMarker: activePara.listMarker,
        isHeading: activePara.isHeading,
        fontFamily,
      },
      marks: mergeAdjacentMarks(activePara.marks),
      _charCoords: activePara.coords,
      _bodyRightX: bodyRightX,
    });
    activePara = null;
  };

  for (const line of builtLines) {
    const leftOffset = line.minX - bodyLeftX;
    const rightOffset = bodyRightX - line.maxX;
    const lineSpan = line.maxX - line.minX;

    const isCentered =
      !line.isMultiColumnSegment &&
      lineSpan < bodySpan * 0.82 &&
      leftOffset > 22 &&
      rightOffset > 22 &&
      Math.abs(leftOffset - rightOffset) < 42;

    const listMatch = line.text.match(LIST_MARKER_REGEX);
    const listMarker = listMatch ? listMatch[1] : null;
    const allCaps = isAllCapsHeading(line.text);
    const largerThanBody = line.fontSize >= medianBodyFontSize * 1.14 && line.text.length < 100;
    const isLineHeading = isCentered || allCaps || largerThanBody;
    const metadataLine = isMetadataOrContactLine(line.text);

    if (isLineHeading && Array.isArray(line.coords)) {
      line.coords.forEach((c) => {
        if (c) c.bold = true;
      });
    }

    if (isCentered || line.isMultiColumnSegment) {
      flushActiveParagraph();
      allParagraphs.push({
        index: allParagraphs.length,
        text: line.text,
        style: {
          align: isCentered ? 'center' : 'left',
          indentLevel: 0,
          listMarker: null,
          isHeading: isLineHeading,
          fontFamily:
            line.serifChars >= line.sansChars && line.serifChars > 0 ? 'serif' : 'sans',
        },
        marks: mergeAdjacentMarks(line.marks),
        _charCoords: line.coords,
        _bodyRightX: bodyRightX,
      });
      continue;
    }

    const yGap = activePara ? line.y - activePara.lastY : 0;
    const hasParagraphVerticalGap =
      activePara && yGap > Math.max(activePara.lastFontSize, line.fontSize) * 1.75;
    const prevEndedShort =
      activePara &&
      /[.!?:]$/.test(activePara.text) &&
      activePara.lastMaxX < bodyRightX - 55;

    const shouldBreak =
      !activePara ||
      Boolean(listMarker) ||
      allCaps ||
      activePara.isHeading ||
      metadataLine ||
      activePara.isMetadata ||
      hasParagraphVerticalGap ||
      prevEndedShort;

    if (shouldBreak) {
      flushActiveParagraph();
      let indentLevel = 0;
      if (leftOffset >= 38) indentLevel = 2;
      else if (leftOffset >= 15) indentLevel = 1;

      activePara = {
        text: line.text,
        marks: [...line.marks],
        coords: [...line.coords],
        align: 'left',
        indentLevel,
        listMarker,
        isHeading: isLineHeading,
        isMetadata: metadataLine,
        lineCount: 1,
        reachedRightMargin: line.maxX >= bodyRightX - 20,
        lastY: line.y,
        lastFontSize: line.fontSize,
        lastMaxX: line.maxX,
        serifChars: line.serifChars,
        sansChars: line.sansChars,
      };
    } else {
      const offset = activePara.text.length + 1;
      const lastCoord = activePara.coords[activePara.coords.length - 1];
      activePara.text += ` ${line.text}`;
      activePara.coords.push(lastCoord || line.coords[0]);
      activePara.coords.push(...line.coords);

      for (const m of line.marks) {
        activePara.marks.push({
          start: m.start + offset,
          end: m.end + offset,
          bold: m.bold,
          italic: m.italic,
          monospace: Boolean(m.monospace),
        });
      }
      activePara.lineCount += 1;
      if (line.maxX >= bodyRightX - 20) activePara.reachedRightMargin = true;
      activePara.lastY = line.y;
      activePara.lastFontSize = line.fontSize;
      activePara.lastMaxX = line.maxX;
      activePara.serifChars += line.serifChars;
      activePara.sansChars += line.sansChars;
    }
  }

  flushActiveParagraph();
}

/**
 * Mengekstrak paragraf terstruktur beserta koordinat karakter dari buffer .pdf digital.
 */
export async function extractRichParagraphsFromPdf(buffer) {
  const pdfjs = await getPdfjsLib();
  // Buat salinan Uint8Array karena PDF.js worker dapat mentransfer ownership ArrayBuffer
  const bytes = new Uint8Array(toUint8Array(buffer));
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    isEvalSupported: false,
  });

  const doc = await loadingTask.promise;
  try {
    const pageCount = doc.numPages;
    if (pageCount > MAX_PDF_PAGES) {
      throw new AppError(
        422,
        'PDF_TOO_MANY_PAGES',
        `Dokumen PDF memiliki ${pageCount} halaman (maksimal ${MAX_PDF_PAGES} halaman untuk pemrosesan browser yang aman).`
      );
    }
    const allParagraphs = [];

    for (let pageNum = 1; pageNum <= pageCount; pageNum += 1) {
      let page;
      try {
        page = await doc.getPage(pageNum);
      } catch {
        continue;
      }

      try {
        const viewport = page.getViewport({ scale: 1 });
        const pageWidth = viewport.width || 595;
        const textContent = await page.getTextContent();
        const visualLines = collectVisualLinesFromTextContent(textContent, viewport);
        if (visualLines.length === 0) continue;

        const builtLines = visualLines.flatMap((vLine) =>
          splitVisualLineIntoSegments(vLine, pageNum, viewport)
        );
        if (builtLines.length === 0) continue;

        reconstructParagraphsOnPage(builtLines, pageWidth, allParagraphs);
      } catch {
        // Lewati halaman yang rusak tanpa menjatuhkan seluruh pemindaian PDF
      } finally {
        page.cleanup();
      }
    }

    const totalText = allParagraphs.map((p) => p.text).join('\n\n');
    const alphaNumCount = (totalText.match(/[\p{L}\p{N}]/gu) || []).length;

    return {
      fileType: 'pdf',
      pageCount,
      rawText: totalText,
      paragraphs: allParagraphs,
      hasMinimalSelectableText: alphaNumCount < 10,
    };
  } finally {
    await doc.destroy().catch(() => {});
  }
}
