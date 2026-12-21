import {
  annotateOriginalDocxBuffer,
  annotateOriginalPdfBuffer,
  generateReviewReportDocxBuffer,
} from '../engine/services/exporter.service.js';
import {
  scanDocumentBuffer,
  scanPrebuiltParagraphs,
  scanRawText,
} from '../engine/services/scan.service.js';
import { initSpellchecker } from '../engine/services/spellchecker.service.js';

let configuredBaseUrl = null;

async function ensureDictionaries(baseUrl) {
  if (baseUrl) configuredBaseUrl = baseUrl;
  await initSpellchecker({ baseUrl: configuredBaseUrl });
}

self.addEventListener('message', async (event) => {
  const { id, type, payload = {} } = event.data || {};
  if (!id) return;

  try {
    if (type === 'init') {
      await ensureDictionaries(payload.baseUrl);
      self.postMessage({ id, ok: true, result: { ready: true } });
      return;
    }

    if (type === 'scanRawText') {
      await ensureDictionaries(payload.baseUrl);
      const report = await scanRawText(payload.text, payload.options);
      self.postMessage({ id, ok: true, result: report });
      return;
    }

    if (type === 'scanDocx') {
      await ensureDictionaries(payload.baseUrl);
      const report = await scanDocumentBuffer({
        buffer: payload.buffer,
        originalName: payload.originalName,
        options: payload.options,
      });
      self.postMessage({ id, ok: true, result: report });
      return;
    }

    if (type === 'scanPrebuilt') {
      await ensureDictionaries(payload.baseUrl);
      const report = await scanPrebuiltParagraphs(payload);
      self.postMessage({ id, ok: true, result: report });
      return;
    }

    if (type === 'exportAnnotatedDocx') {
      const bytes = await annotateOriginalDocxBuffer(payload.buffer, payload.reviewAnnotations);
      const copy = new Uint8Array(bytes);
      self.postMessage({ id, ok: true, result: copy.buffer }, [copy.buffer]);
      return;
    }

    if (type === 'exportReviewReportDocx') {
      const bytes = await generateReviewReportDocxBuffer({
        fileName: payload.fileName,
        reviewAnnotations: payload.reviewAnnotations,
      });
      const copy = new Uint8Array(bytes);
      self.postMessage({ id, ok: true, result: copy.buffer }, [copy.buffer]);
      return;
    }

    if (type === 'exportAnnotatedPdf') {
      const bytes = await annotateOriginalPdfBuffer(payload.buffer, payload.reviewAnnotations);
      const copy = new Uint8Array(bytes);
      self.postMessage({ id, ok: true, result: copy.buffer }, [copy.buffer]);
      return;
    }

    throw new Error(`Operasi worker tidak dikenal: ${type}`);
  } catch (error) {
    self.postMessage({
      id,
      ok: false,
      error: {
        code: error?.code || 'WORKER_ERROR',
        statusCode: error?.statusCode || 500,
        message: error?.message || 'Terjadi kesalahan saat memproses dokumen di browser.',
      },
    });
  }
});
