import { PDFDocument, PDFHexString, StandardFonts, rgb } from 'pdf-lib';
import { PDF_HIGHLIGHT_COLORS } from '../../constants/document.constants.js';
import { AppError } from '../../utils/appError.js';
import { validateFileSignature } from '../../utils/fileValidation.utils.js';
import { sanitizeWinAnsiText } from '../../utils/text.utils.js';
import { formatReviewCommentBody } from './reviewFormat.utils.js';

async function loadSafePdfDocument(buffer, errorMessage) {
  try {
    return await PDFDocument.load(buffer, { ignoreEncryption: true });
  } catch (error) {
    throw new AppError(422, 'PDF_EXPORT_PARSE_FAILED', errorMessage, error.message);
  }
}

function resolveStandardFontEnum(serif, bold, italic) {
  if (serif) {
    if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
    if (bold) return StandardFonts.TimesRomanBold;
    if (italic) return StandardFonts.TimesRomanItalic;
    return StandardFonts.TimesRoman;
  }
  if (bold && italic) return StandardFonts.HelveticaBoldOblique;
  if (bold) return StandardFonts.HelveticaBold;
  if (italic) return StandardFonts.HelveticaOblique;
  return StandardFonts.Helvetica;
}

/**
 * Memodifikasi kata yang disetujui user langsung di atas halaman PDF asli menggunakan pdf-lib.
 * Seluruh garis, kolom, font halaman lain, tabel, chart, dan diagram tetap utuh.
 */
export async function patchOriginalPdfBuffer(buffer, acceptedChanges = []) {
  validateFileSignature(buffer, '.pdf');

  const validPatches = (acceptedChanges || []).filter(
    (c) => c?.pdfPatch && typeof c.replacement === 'string'
  );
  if (validPatches.length === 0) return buffer;

  const pdfDoc = await loadSafePdfDocument(buffer, 'Gagal memuat PDF asli untuk penyuntingan.');
  const fontCache = new Map();
  const getFont = async (serif, bold, italic) => {
    const fontEnum = resolveStandardFontEnum(serif, bold, italic);
    if (!fontCache.has(fontEnum)) {
      fontCache.set(fontEnum, await pdfDoc.embedFont(fontEnum));
    }
    return fontCache.get(fontEnum);
  };

  const pages = pdfDoc.getPages();

  for (const change of validPatches) {
    const patch = change.pdfPatch;
    const pageIndex = (patch.page || 1) - 1;
    if (pageIndex < 0 || pageIndex >= pages.length) continue;

    const page = pages[pageIndex];
    const safeText = sanitizeWinAnsiText(change.replacement);
    const font = await getFont(patch.serif, patch.bold, patch.italic);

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
      if (measured > patch.pdfWidth && measured > 0) {
        drawSize = Math.max(drawSize * 0.68, drawSize * (patch.pdfWidth / measured));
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

  return Buffer.from(await pdfDoc.save());
}

/**
 * Menyematkan anotasi PDF asli (/Highlight + catatan popup /Contents) ke file PDF asli
 * tanpa menggambar ulang atau menutup satu piksel pun teks/grafik asli.
 */
export async function annotateOriginalPdfBuffer(buffer, reviewAnnotations = []) {
  validateFileSignature(buffer, '.pdf');

  const validItems = (reviewAnnotations || []).filter((item) => item?.pdfPatch);
  if (validItems.length === 0) return buffer;

  const pdfDoc = await loadSafePdfDocument(
    buffer,
    'Gagal memuat PDF asli untuk menyematkan anotasi review.'
  );
  const pages = pdfDoc.getPages();
  const ctx = pdfDoc.context;

  for (const item of validItems) {
    const pdfBoxes =
      Array.isArray(item.pdfBoxes) && item.pdfBoxes.length > 0 ? item.pdfBoxes : [item.pdfPatch];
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

      pages[pageIndex].node.addAnnot(ctx.register(annotDict));
    }
  }

  return Buffer.from(await pdfDoc.save());
}
