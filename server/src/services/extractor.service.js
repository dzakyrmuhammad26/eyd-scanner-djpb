import path from 'node:path';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { AppError } from '../utils/appError.js';

const DOCX_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // "PK\x03\x04"
const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46]; // "%PDF"

const MAX_ZIP_ENTRIES = 2000;
const MAX_ZIP_UNCOMPRESSED_BYTES = 200 * 1024 * 1024; // 200 MB
const MONOSPACE_FONT_REGEX =
  /(consolas|courier\s*new|courier|lucida\s*console|source\s*code\s*pro|menlo|monaco|cascadia\s*(code|mono)|fira\s*code|jetbrains\s*mono|monospace)/i;

const LIST_MARKER_REGEX = /^(\d+\.|[a-zA-Z]\.|[•●▪◦\-–—]|\(\d+\)|\([a-zA-Z]\))\s+/u;

function hasSignature(buffer, expectedBytes) {
  if (!Buffer.isBuffer(buffer) || buffer.length < expectedBytes.length) {
    return false;
  }
  return expectedBytes.every((byte, idx) => buffer[idx] === byte);
}

export function validateFileSignature(buffer, fileExtension) {
  const ext = fileExtension.toLowerCase();
  if (ext === '.docx') {
    if (!hasSignature(buffer, DOCX_SIGNATURE)) {
      throw new AppError(
        400,
        'INVALID_FILE_SIGNATURE',
        'Isi file tidak valid untuk format .docx (signature ZIP tidak cocok).'
      );
    }
    return 'docx';
  }

  if (ext === '.pdf') {
    if (!hasSignature(buffer, PDF_SIGNATURE)) {
      throw new AppError(
        400,
        'INVALID_FILE_SIGNATURE',
        'Isi file tidak valid untuk format .pdf (header %PDF tidak ditemukan).'
      );
    }
    return 'pdf';
  }

  throw new AppError(
    400,
    'UNSUPPORTED_FILE_TYPE',
    'Format file tidak didukung. Gunakan file .docx atau .pdf digital.'
  );
}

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

/**
 * Proteksi keamanan arsip ZIP/DOCX terhadap ZIP bomb (entry berlebih / ukuran dekompresi raksasa).
 */
export function validateDocxZipSafety(zip) {
  const entries = Object.values(zip?.files || {});
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw new AppError(
      422,
      'DOCX_ZIP_TOO_MANY_ENTRIES',
      `Arsip DOCX ditolak karena memiliki terlalu banyak entri (${entries.length} > ${MAX_ZIP_ENTRIES}).`
    );
  }

  let totalUncompressed = 0;
  for (const entry of entries) {
    const size = Number(entry?._data?.uncompressedSize || 0);
    if (Number.isFinite(size) && size > 0) {
      totalUncompressed += size;
      if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new AppError(
          422,
          'DOCX_ZIP_TOO_LARGE',
          'Arsip DOCX ditolak karena ukuran dekompresi melebihi batas aman (200 MB).'
        );
      }
    }
  }
}

/**
 * Proteksi XXE (XML External Entity) pada XML internal DOCX.
 */
export function assertSafeXmlContent(xml) {
  if (!xml || typeof xml !== 'string') return;
  if (/<!DOCTYPE\b/i.test(xml) && /<!ENTITY\b/i.test(xml)) {
    throw new AppError(
      422,
      'UNSAFE_XML',
      'Dokumen DOCX ditolak karena mengandung deklarasi XML DOCTYPE/ENTITY yang tidak aman.'
    );
  }
}

/**
 * Masking blok grafis/chart/diagram/VML dan teks hapus track-changes di dalam XML DOCX
 * dengan spasi sepanjang aslinya. Mencegah nested <w:p> di dalam textbox/diagram merusak
 * pembacaan paragraf induk sekaligus menjaga offset karakter XML tetap 100% identik.
 */
export function maskDocxNonBodyGraphics(xml) {
  if (!xml) return '';
  return xml
    .replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:drawing\b[\s\S]*?<\/w:drawing>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:pict\b[\s\S]*?<\/w:pict>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:object\b[\s\S]*?<\/w:object>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:del\b[\s\S]*?<\/w:del>/gi, (m) => ' '.repeat(m.length));
}

function mergeAdjacentMarks(marks) {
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

function trimTextWithMarksAndCoords(rawText, rawMarks, rawCoords = null) {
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

function isAllCapsHeading(line) {
  const letters = line.match(/\p{L}/gu) || [];
  if (letters.length < 3 || line.length > 90) return false;
  return !/\p{Ll}/u.test(line);
}

function isMetadataOrContactLine(line) {
  if (line.includes('|')) return true;
  if (/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(line)) return true;
  if (/^(nomor|no\.?|lampiran|lamp\.?|hal|perihal|tanggal|tgl\.?|yth\.?)\s*[:.]/iu.test(line)) {
    return true;
  }
  return false;
}

function inspectPdfFontStyle(styles, fontName) {
  const styleObj = styles?.[fontName] || {};
  const combined = `${fontName || ''} ${styleObj.fontFamily || ''}`.toLowerCase();
  const bold = /bold|black|heavy|demi|semibold|-bd\b/i.test(combined);
  const italic = /italic|oblique|-it\b/i.test(combined);
  const monospace = MONOSPACE_FONT_REGEX.test(combined);
  const serif =
    /serif|times|georgia|cambria|garamond|palatino|bookman/i.test(combined) &&
    !/sans/i.test(combined);

  return { bold, italic, serif, monospace };
}

/**
 * Bobot lebar relatif karakter Latin agar pemotongan kotak per-kata di dalam
 * satu item PDF multi-kata berhenti persis di huruf terakhir kata (tidak memakan spasi setelahnya).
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

/**
 * Pecah satu baris visual PDF menjadi beberapa segmen horizontal apabila terdapat
 * celah tab/kolom lebar (misal kolom kiri-kanan CV atau label kotak diagram/chart).
 */
function splitVisualLineIntoSegments(vLine, pageNum, viewport) {
  const pageWidth = viewport.width || 595;
  const pageHeight = viewport.height || 842;

  const sortedItems = [...vLine.items].sort((a, b) => a.x - b.x);
  const itemGroups = [];
  let currentGroup = [];
  let lastRight = null;

  for (const it of sortedItems) {
    if (lastRight !== null && it.x - lastRight > vLine.fontSize * 2.8) {
      if (currentGroup.length > 0) itemGroups.push(currentGroup);
      currentGroup = [it];
    } else {
      currentGroup.push(it);
    }
    lastRight = Math.max(lastRight ?? 0, it.x + it.width);
  }
  if (currentGroup.length > 0) itemGroups.push(currentGroup);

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

      if (piece.trim().length > 0) {
        minX = Math.min(minX, it.x);
        maxX = Math.max(maxX, it.x + effectiveWidth);
      }

      if (prevEndX !== null && !rawText.endsWith(' ') && !piece.startsWith(' ')) {
        const gap = it.x - prevEndX;
        if (gap > fs * 0.16) {
          rawText += ' ';
          const spLeft = prevEndX;
          const spRight = Math.max(prevEndX + fs * 0.2, it.x);
          const [pdfLeft, pdfBottom] = viewport.convertToPdfPoint(spLeft, topVy + boxHeight);
          const [pdfRight, pdfTop] = viewport.convertToPdfPoint(spRight, topVy);
          const [, pdfBaselineY] = viewport.convertToPdfPoint(spLeft, it.y);
          rawCoords.push({
            page: pageNum,
            lineY: Math.round(vLine.y),
            left: spLeft,
            right: spRight,
            top: topVy,
            height: boxHeight,
            pageWidth,
            pageHeight,
            pdfLeft,
            pdfRight,
            pdfBottom,
            pdfTop,
            pdfBaselineY,
            fontSize: fs,
            bold: prevItem?.bold || false,
            italic: prevItem?.italic || false,
            serif: prevItem?.serif || false,
          });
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
        const w = weights[k];
        const cLeft = it.x + (cumulativeWeight / totalWeight) * effectiveWidth;
        cumulativeWeight += w;
        const cRight = it.x + (cumulativeWeight / totalWeight) * effectiveWidth;
        const [pdfLeft, pdfBottom] = viewport.convertToPdfPoint(cLeft, topVy + boxHeight);
        const [pdfRight, pdfTop] = viewport.convertToPdfPoint(cRight, topVy);
        const [, pdfBaselineY] = viewport.convertToPdfPoint(cLeft, it.y);

        rawCoords.push({
          page: pageNum,
          lineY: Math.round(vLine.y),
          left: cLeft,
          right: cRight,
          top: topVy,
          height: boxHeight,
          pageWidth,
          pageHeight,
          pdfLeft,
          pdfRight,
          pdfBottom,
          pdfTop,
          pdfBaselineY,
          fontSize: fs,
          bold: it.bold,
          italic: it.italic,
          serif: it.serif,
        });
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

async function extractRichParagraphsFromPdf(buffer) {
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    verbosity: pdfjs.VerbosityLevel.ERRORS,
    isEvalSupported: false,
  });

  const doc = await loadingTask.promise;
  try {
    const pageCount = doc.numPages;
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

        // PENTING: Jangan panggil page.getOperatorList() di Node.js karena stream
        // chart/diagram/vector shading dapat memicu error worker; getTextContent() murni aman!
        const textContent = await page.getTextContent();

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

        if (rawItems.length === 0) continue;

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
            visualLines.push({
              y: item.y,
              fontSize: item.fontSize,
              items: [item],
            });
          } else {
            targetLine.items.push(item);
            targetLine.fontSize = Math.max(targetLine.fontSize, item.fontSize);
          }
        }

        visualLines.sort((a, b) => a.y - b.y);

        const builtLines = [];
        for (const vLine of visualLines) {
          const segs = splitVisualLineIntoSegments(vLine, pageNum, viewport);
          builtLines.push(...segs);
        }

        if (builtLines.length === 0) continue;

        const bodyCandidates = builtLines.filter(
          (l) => l.text.length >= 25 && !l.isMultiColumnSegment
        );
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

          // Jika baris terdeteksi sebagai heading (centered / ALL-CAPS / font lebih besar dari body), tandai bold pada koordinatnya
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
            if (line.maxX >= bodyRightX - 20) {
              activePara.reachedRightMargin = true;
            }
            activePara.lastY = line.y;
            activePara.lastFontSize = line.fontSize;
            activePara.lastMaxX = line.maxX;
            activePara.serifChars += line.serifChars;
            activePara.sansChars += line.sansChars;
          }
        }

        flushActiveParagraph();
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

function readXmlToggleState(rPrXml, tagName) {
  const regex = new RegExp(`<w:${tagName}(?:\\s+w:val="([^"]*)")?\\s*/>`, 'i');
  const match = rPrXml.match(regex);
  if (!match) return null; // tidak disetel eksplisit (mewarisi style induk)
  const val = (match[1] || 'true').toLowerCase();
  return val !== '0' && val !== 'false' && val !== 'none';
}

function isEnabledXmlToggle(rPrXml, tagName) {
  return readXmlToggleState(rPrXml, tagName) === true;
}

function extractRunFontName(rPrXml) {
  return (
    rPrXml.match(/w:ascii="([^"]+)"/i)?.[1] ||
    rPrXml.match(/w:hAnsi="([^"]+)"/i)?.[1] ||
    rPrXml.match(/w:cs="([^"]+)"/i)?.[1] ||
    ''
  );
}

/**
 * Resolusi style paragraf/karakter dari word/styles.xml (FR-E4) untuk mendeteksi
 * italic, bold, atau monospace yang diwarisi dari named style (mis. Emphasis, Quote, Code).
 */
async function parseDocxStyleHints(zip) {
  const stylesFile = zip.file('word/styles.xml');
  if (!stylesFile) return new Map();

  const stylesXml = await stylesFile.async('string');
  assertSafeXmlContent(stylesXml);

  const rawStyles = new Map();
  const styleRegex = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/gi;
  let match;
  while ((match = styleRegex.exec(stylesXml)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const styleId = attrs.match(/w:styleId="([^"]+)"/i)?.[1];
    if (!styleId) continue;

    const basedOn = body.match(/<w:basedOn\s+w:val="([^"]+)"/i)?.[1] || null;
    const rPr = body.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] || '';
    const fontName = extractRunFontName(rPr);

    rawStyles.set(styleId, {
      basedOn,
      bold: readXmlToggleState(rPr, 'b'),
      italic: readXmlToggleState(rPr, 'i'),
      monospace: fontName ? MONOSPACE_FONT_REGEX.test(fontName) : null,
    });
  }

  const resolved = new Map();
  const resolveStyle = (styleId, depth = 0) => {
    if (!styleId || depth > 8) return { bold: false, italic: false, monospace: false };
    if (resolved.has(styleId)) return resolved.get(styleId);

    const entry = rawStyles.get(styleId);
    if (!entry) return { bold: false, italic: false, monospace: false };

    const parent = entry.basedOn ? resolveStyle(entry.basedOn, depth + 1) : { bold: false, italic: false, monospace: false };
    const result = {
      bold: entry.bold !== null ? entry.bold : parent.bold,
      italic: entry.italic !== null ? entry.italic : parent.italic,
      monospace: entry.monospace !== null ? entry.monospace : parent.monospace,
    };
    resolved.set(styleId, result);
    return result;
  };

  for (const styleId of rawStyles.keys()) {
    resolveStyle(styleId);
  }
  return resolved;
}

async function extractRichParagraphsFromDocx(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (error) {
    throw new AppError(
      422,
      'DOCX_PARSE_FAILED',
      'Gagal membaca isi dokumen DOCX. Pastikan file tidak rusak atau terenkripsi password.',
      error.message
    );
  }

  validateDocxZipSafety(zip);

  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    const fallback = await mammoth.extractRawText({ buffer }).catch(() => ({ value: '' }));
    const paragraphs = splitParagraphs(fallback?.value || '', 'docx');
    return {
      fileType: 'docx',
      rawText: paragraphs.map((p) => p.text).join('\n\n'),
      paragraphs,
      hasMinimalSelectableText: paragraphs.length === 0,
    };
  }

  const rawXml = await docXmlFile.async('string');
  assertSafeXmlContent(rawXml);
  const styleHints = await parseDocxStyleHints(zip);

  // Masking seluruh blok <w:drawing>, <w:pict>, <w:object>, <w:del>, dan <mc:Fallback>
  const maskedXml = maskDocxNonBodyGraphics(rawXml);
  const paragraphRegex = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  const paragraphs = [];

  let pMatch;
  while ((pMatch = paragraphRegex.exec(maskedXml)) !== null) {
    const pXml = pMatch[0];
    const pPr = pXml.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/)?.[1] || '';

    const jcVal = pPr.match(/<w:jc\s+w:val="([^"]+)"/i)?.[1]?.toLowerCase() || '';
    let align = 'left';
    if (jcVal === 'center') align = 'center';
    else if (jcVal === 'both' || jcVal === 'distribute') align = 'justify';
    else if (jcVal === 'right' || jcVal === 'end') align = 'right';

    const ilvl = Number(pPr.match(/<w:ilvl\s+w:val="(\d+)"/i)?.[1] ?? -1);
    const leftTwips = Number(pPr.match(/<w:ind\b[^>]*w:left="(\d+)"/i)?.[1] ?? 0);

    let indentLevel = 0;
    if (ilvl >= 1 || leftTwips >= 900) indentLevel = Math.min(2, ilvl >= 1 ? ilvl : 1);
    if (ilvl >= 2 || leftTwips >= 1600) indentLevel = 2;

    const pStyle = pPr.match(/<w:pStyle\s+w:val="([^"]+)"/i)?.[1] || '';
    const pStyleHint = styleHints.get(pStyle) || { bold: false, italic: false, monospace: false };
    const isStyleHeading = /heading|judul|title/i.test(pStyle);

    const runRegex = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
    let rawText = '';
    const rawMarks = [];
    let serifChars = 0;
    let sansChars = 0;
    let fieldDepth = 0;

    let rMatch;
    while ((rMatch = runRegex.exec(pXml)) !== null) {
      const rXml = rMatch[1];

      // FR-E6: Lacak complex field (<w:fldChar w:fldCharType="begin".."end"/>) dan skip isinya
      const fldRegex = /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/>/gi;
      let fldMatch;
      let hasFieldControl = false;
      while ((fldMatch = fldRegex.exec(rXml)) !== null) {
        hasFieldControl = true;
        const fldType = fldMatch[1].toLowerCase();
        if (fldType === 'begin') fieldDepth += 1;
        else if (fldType === 'end') fieldDepth = Math.max(0, fieldDepth - 1);
      }
      if (hasFieldControl || fieldDepth > 0) continue;

      const rPr = rXml.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/)?.[1] || '';

      // FR-E1: Skip teks tersembunyi (<w:vanish/> / <w:webHidden/>)
      if (isEnabledXmlToggle(rPr, 'vanish') || isEnabledXmlToggle(rPr, 'webHidden')) {
        continue;
      }

      const rStyle = rPr.match(/<w:rStyle\s+w:val="([^"]+)"/i)?.[1] || '';
      const rStyleHint = styleHints.get(rStyle) || { bold: false, italic: false, monospace: false };

      const explicitBold = readXmlToggleState(rPr, 'b');
      const explicitItalic = readXmlToggleState(rPr, 'i');
      const fontAscii = extractRunFontName(rPr);

      const bold = explicitBold !== null ? explicitBold : Boolean(rStyleHint.bold || pStyleHint.bold);
      const italic =
        explicitItalic !== null ? explicitItalic : Boolean(rStyleHint.italic || pStyleHint.italic);
      const monospace = fontAscii
        ? MONOSPACE_FONT_REGEX.test(fontAscii)
        : Boolean(rStyleHint.monospace || pStyleHint.monospace);
      const isSerif = /times|georgia|cambria|garamond|serif/i.test(fontAscii);

      const innerTokenRegex =
        /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/g;
      let tMatch;
      let runPiece = '';
      while ((tMatch = innerTokenRegex.exec(rXml)) !== null) {
        if (tMatch[0].startsWith('<w:t')) {
          runPiece += decodeXmlEntities(tMatch[1]);
        } else {
          runPiece += ' ';
        }
      }

      if (!runPiece) continue;
      const startIdx = rawText.length;
      rawText += runPiece;
      const endIdx = rawText.length;

      if (bold || italic || monospace) {
        rawMarks.push({ start: startIdx, end: endIdx, bold, italic, monospace });
      }
      if (isSerif) serifChars += runPiece.trim().length;
      else if (fontAscii) sansChars += runPiece.trim().length;
    }

    const { text, marks } = trimTextWithMarksAndCoords(rawText, rawMarks);
    if (!text) continue;

    const listMatch = text.match(LIST_MARKER_REGEX);
    const listMarker = listMatch ? listMatch[1] : null;
    const isHeading =
      isStyleHeading || (align === 'center' && text.length < 90) || isAllCapsHeading(text);

    paragraphs.push({
      index: paragraphs.length,
      text,
      style: {
        align,
        indentLevel,
        listMarker,
        isHeading,
        fontFamily: serifChars > sansChars ? 'serif' : 'sans',
      },
      marks,
    });
  }

  const totalText = paragraphs.map((p) => p.text).join('\n\n');
  const alphaNumCount = (totalText.match(/[\p{L}\p{N}]/gu) || []).length;

  return {
    fileType: 'docx',
    rawText: totalText,
    paragraphs,
    hasMinimalSelectableText: alphaNumCount < 3,
  };
}

export async function extractTextFromBuffer(buffer, originalName) {
  const ext = path.extname(originalName || '').toLowerCase();
  const fileType = validateFileSignature(buffer, ext);

  if (fileType === 'docx') {
    return extractRichParagraphsFromDocx(buffer);
  }

  try {
    return await extractRichParagraphsFromPdf(buffer);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError(
      422,
      'PDF_PARSE_FAILED',
      'Gagal membaca file PDF. Pastikan file tidak rusak atau terkunci password.',
      error.message
    );
  }
}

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
      const joined = lines.join(' ');
      const listMatch = joined.match(LIST_MARKER_REGEX);
      paragraphs.push({
        index: paragraphs.length,
        text: joined,
        style: {
          align: 'left',
          indentLevel: 0,
          listMarker: listMatch ? listMatch[1] : null,
          isHeading: isAllCapsHeading(joined),
          fontFamily: 'sans',
        },
        marks: [],
      });
      continue;
    }

    let currentBuffer = [];
    let prevLine = '';

    const pushCurrent = () => {
      if (currentBuffer.length === 0) return;
      const joined = currentBuffer.join(' ');
      const listMatch = joined.match(LIST_MARKER_REGEX);
      paragraphs.push({
        index: paragraphs.length,
        text: joined,
        style: {
          align: 'left',
          indentLevel: /^[a-zA-Z]\.\s+/.test(joined) ? 1 : 0,
          listMarker: listMatch ? listMatch[1] : null,
          isHeading: isAllCapsHeading(joined),
          fontFamily: 'sans',
        },
        marks: [],
      });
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
