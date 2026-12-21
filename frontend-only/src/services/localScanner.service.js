import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  MAX_FILE_SIZE_BYTES,
  MAX_SCAN_TIMEOUT_MS,
} from '../engine/constants/document.constants.js';
import {
  extractRichParagraphsFromPdf,
  setPdfjsLib,
} from '../engine/services/extractors/pdfExtractor.service.js';
import { AppError } from '../engine/utils/appError.js';
import { buildSafeDownloadName, getFileExtension } from '../engine/utils/download.utils.js';
import { validateFileSignature } from '../engine/utils/fileValidation.utils.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
setPdfjsLib(pdfjsLib);

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF_MIME = 'application/pdf';

let workerInstance = null;
let nextRequestId = 1;
let activeScanToken = 0;
const pendingRequests = new Map();

function resolveAppBaseUrl() {
  const basePath = import.meta.env?.BASE_URL || '/';
  if (typeof window !== 'undefined' && window.location?.origin) {
    return new URL(basePath, window.location.origin).href;
  }
  return basePath;
}

function rejectAllPending(error) {
  for (const [, entry] of pendingRequests) {
    clearTimeout(entry.timer);
    entry.reject(error);
  }
  pendingRequests.clear();
}

function resetWorker(reasonError = null) {
  if (workerInstance) {
    workerInstance.terminate();
    workerInstance = null;
  }
  if (reasonError) {
    rejectAllPending(reasonError);
  }
}

function getWorker() {
  if (workerInstance) return workerInstance;

  workerInstance = new Worker(new URL('../workers/scanner.worker.js', import.meta.url), {
    type: 'module',
  });

  workerInstance.addEventListener('message', (event) => {
    const { id, ok, result, error } = event.data || {};
    const entry = pendingRequests.get(id);
    if (!entry) return;

    clearTimeout(entry.timer);
    pendingRequests.delete(id);

    if (ok) {
      entry.resolve(result);
    } else {
      entry.reject(
        new AppError(
          error?.statusCode || 500,
          error?.code || 'WORKER_ERROR',
          error?.message || 'Gagal memproses dokumen di browser.'
        )
      );
    }
  });

  workerInstance.addEventListener('error', (event) => {
    const err = new AppError(
      500,
      'WORKER_CRASHED',
      event?.message || 'Worker pemindaian berhenti tak terduga. Silakan coba lagi.'
    );
    resetWorker(err);
  });

  return workerInstance;
}

function invokeWorker(type, payload, { timeoutMs = MAX_SCAN_TIMEOUT_MS, transfer = [] } = {}) {
  const worker = getWorker();
  const id = nextRequestId;
  nextRequestId += 1;

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id);
      const timeoutErr = new AppError(
        408,
        'SCAN_TIMEOUT',
        `Pemindaian melebihi batas waktu ${Math.round(timeoutMs / 1000)} detik dan dihentikan agar browser tidak macet. Coba pecah dokumen menjadi bagian yang lebih kecil.`
      );
      resetWorker(timeoutErr);
    }, timeoutMs);

    pendingRequests.set(id, { resolve, reject, timer });
    worker.postMessage({ id, type, payload }, transfer);
  });
}

export function cancelActiveScan() {
  activeScanToken += 1;
  resetWorker(new AppError(499, 'SCAN_CANCELLED', 'Pemindaian dibatalkan oleh pengguna.'));
}

export async function preloadScannerEngine() {
  await invokeWorker('init', { baseUrl: resolveAppBaseUrl() }, { timeoutMs: 30_000 });
}

export async function scanDocumentFile(file, options = {}) {
  if (!(file instanceof File)) {
    throw new AppError(400, 'FILE_REQUIRED', 'Pilih file .docx atau .pdf terlebih dahulu.');
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    throw new AppError(413, 'FILE_TOO_LARGE', 'Ukuran file melebihi batas maksimal 30 MB.');
  }

  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();
  const fileType = validateFileSignature(buffer, ext);

  const normalizedOptions = {
    checkCapitalizedWords: Boolean(options.checkCapitalizedWords),
    showForeignInfo: options.showForeignInfo !== false,
  };

  activeScanToken += 1;
  const myToken = activeScanToken;

  if (fileType === 'docx') {
    return invokeWorker(
      'scanDocx',
      {
        baseUrl: resolveAppBaseUrl(),
        buffer,
        originalName: file.name,
        options: normalizedOptions,
      },
      { transfer: [buffer] }
    );
  }

  // Untuk PDF: ekstraksi teks berjalan di worker internal PDF.js (non-blocking),
  // lalu analisis EYD/KBBI dijalankan di scanner.worker.js
  const extracted = await extractRichParagraphsFromPdf(buffer);
  if (myToken !== activeScanToken) {
    throw new AppError(499, 'SCAN_CANCELLED', 'Pemindaian dibatalkan oleh pengguna.');
  }

  return invokeWorker('scanPrebuilt', {
    baseUrl: resolveAppBaseUrl(),
    fileName: file.name,
    fileType: 'pdf',
    pageCount: extracted.pageCount,
    prebuiltParagraphs: extracted.paragraphs,
    hasMinimalSelectableText: extracted.hasMinimalSelectableText,
    options: normalizedOptions,
  });
}

export async function scanRawText(text, options = {}) {
  activeScanToken += 1;
  return invokeWorker('scanRawText', {
    baseUrl: resolveAppBaseUrl(),
    text,
    options: {
      checkCapitalizedWords: Boolean(options.checkCapitalizedWords),
      showForeignInfo: options.showForeignInfo !== false,
    },
  });
}

export async function exportAnnotatedPdf({ sourceFile, fileName, reviewAnnotations }) {
  if (!(sourceFile instanceof File)) {
    throw new AppError(
      400,
      'PDF_FILE_REQUIRED',
      'File PDF asli diperlukan untuk mengekspor PDF ber-anotasi.'
    );
  }

  const buffer = await sourceFile.arrayBuffer();
  const pdfArrayBuffer = await invokeWorker(
    'exportAnnotatedPdf',
    { buffer, reviewAnnotations },
    { transfer: [buffer], timeoutMs: 30_000 }
  );
  const blob = new Blob([pdfArrayBuffer], { type: PDF_MIME });
  const downloadName = buildSafeDownloadName(
    fileName || sourceFile.name,
    '.pdf',
    '_beranotasi'
  );
  return { blob, downloadName };
}

export async function exportAnnotatedDocx({ sourceFile, fileName, reviewAnnotations }) {
  const isOriginalDocx =
    sourceFile instanceof File && sourceFile.name.toLowerCase().endsWith('.docx');

  let docxArrayBuffer;
  let suffix;

  if (isOriginalDocx) {
    const buffer = await sourceFile.arrayBuffer();
    docxArrayBuffer = await invokeWorker(
      'exportAnnotatedDocx',
      { buffer, reviewAnnotations },
      { transfer: [buffer], timeoutMs: 30_000 }
    );
    suffix = '_berkomentar';
  } else {
    docxArrayBuffer = await invokeWorker(
      'exportReviewReportDocx',
      {
        fileName: fileName || 'Teks Langsung',
        reviewAnnotations,
      },
      { timeoutMs: 30_000 }
    );
    suffix = '_laporan_review';
  }

  const blob = new Blob([docxArrayBuffer], { type: DOCX_MIME });
  const downloadName = buildSafeDownloadName(
    fileName || sourceFile?.name || 'dokumen',
    '.docx',
    suffix
  );
  return { blob, downloadName };
}
