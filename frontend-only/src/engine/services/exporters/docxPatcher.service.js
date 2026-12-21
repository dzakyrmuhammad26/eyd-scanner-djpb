import { AppError } from '../../utils/appError.js';
import { loadSafeDocxZip, toUint8Array } from '../../utils/fileValidation.utils.js';
import { assertSafeXmlContent, maskDocxNonBodyGraphics } from '../../utils/xml.utils.js';
import { patchParagraphXmlBlock } from './docxMinimalDiff.service.js';

/**
 * Menerapkan daftar perubahan yang disetujui ke buffer DOCX asli menggunakan minimal diff XML.
 */
export async function patchOriginalDocxBuffer(buffer, acceptedChanges = []) {
  const bytes = toUint8Array(buffer);
  if (!Array.isArray(acceptedChanges) || acceptedChanges.length === 0) {
    const zip = await loadSafeDocxZip(
      bytes,
      'DOCX_EXPORT_PARSE_FAILED',
      'Gagal membuka struktur arsip DOCX asli untuk pembaruan.'
    );
    void zip;
    return bytes;
  }

  const zip = await loadSafeDocxZip(
    bytes,
    'DOCX_EXPORT_PARSE_FAILED',
    'Gagal membuka struktur arsip DOCX asli untuk pembaruan.'
  );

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

    paragraphRegex.lastIndex = 0;
    const replacements = [];
    let pMatch;

    while ((pMatch = paragraphRegex.exec(maskedXml)) !== null) {
      const start = pMatch.index;
      const end = start + pMatch[0].length;
      const rawBlock = rawXml.slice(start, end);
      const patchedBlock = patchParagraphXmlBlock(
        rawBlock,
        pMatch[0],
        acceptedChanges,
        usedChangeIds
      );
      if (patchedBlock !== rawBlock) {
        replacements.push({ start, end, patchedBlock });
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

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
