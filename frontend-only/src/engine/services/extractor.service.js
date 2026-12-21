import { AppError } from '../utils/appError.js';
import { getFileExtension } from '../utils/download.utils.js';
import { validateDocxZipSafety, validateFileSignature } from '../utils/fileValidation.utils.js';
import { assertSafeXmlContent, maskDocxNonBodyGraphics } from '../utils/xml.utils.js';
import { extractRichParagraphsFromDocx } from './extractors/docxExtractor.service.js';
import { extractRichParagraphsFromPdf } from './extractors/pdfExtractor.service.js';
import { splitParagraphs } from './extractors/textParagraph.service.js';

export {
  assertSafeXmlContent,
  maskDocxNonBodyGraphics,
  splitParagraphs,
  validateDocxZipSafety,
  validateFileSignature,
};

/**
 * Mengekstrak teks dan struktur paragraf dari buffer file .docx atau .pdf digital.
 */
export async function extractTextFromBuffer(buffer, originalName) {
  const ext = getFileExtension(originalName);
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
