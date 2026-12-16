import path from 'node:path';
import {
  annotateOriginalDocxBuffer,
  annotateOriginalPdfBuffer,
  generateCleanDocxBuffer,
  generateReviewReportDocxBuffer,
  patchOriginalDocxBuffer,
  patchOriginalPdfBuffer,
} from '../services/exporter.service.js';
import { scanDocumentBuffer, scanRawText } from '../services/scan.service.js';
import { getDictionarySummary } from '../services/spellchecker.service.js';
import { AppError } from '../utils/appError.js';

const MAX_TEXT_LENGTH = 200_000;

function parseBooleanFlag(val, defaultValue = false) {
  if (val === undefined || val === null || val === '') return defaultValue;
  return val === true || val === 'true' || val === '1';
}

function buildSafeDownloadName(rawName, targetExt, suffix = '_hasil_review') {
  const base =
    path
      .basename(rawName || 'dokumen-hasil-review', path.extname(rawName || ''))
      .replace(/[^\w\s.-]/g, '_')
      .trim() || 'dokumen-hasil-review';
  return `${base}${suffix}${targetExt}`;
}

export function getHealth(_req, res) {
  res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      service: 'djpb-eyd-scanner-server',
      storageMode: 'in-memory-stateless',
      timestamp: new Date().toISOString(),
    },
  });
}

export function getDictionariesSummary(_req, res, next) {
  try {
    const summary = getDictionarySummary();
    res.status(200).json({
      success: true,
      data: summary,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleScanFile(req, res, next) {
  try {
    if (!req.file) {
      throw new AppError(
        400,
        'FILE_REQUIRED',
        'File dokumen (.docx atau .pdf) wajib dilampirkan pada field "document".'
      );
    }

    const options = {
      checkCapitalizedWords: parseBooleanFlag(req.body?.checkCapitalizedWords, false),
      showForeignInfo: parseBooleanFlag(req.body?.showForeignInfo, true),
    };

    const report = await scanDocumentBuffer({
      buffer: req.file.buffer,
      originalName: req.file.originalname,
      options,
    });

    res.status(200).json({
      success: true,
      data: report,
    });
  } catch (error) {
    next(error);
  }
}

export function handleScanText(req, res, next) {
  try {
    const { text, checkCapitalizedWords, showForeignInfo } = req.body || {};

    if (typeof text !== 'string' || text.trim().length === 0) {
      throw new AppError(
        400,
        'TEXT_REQUIRED',
        'Field "text" wajib berupa teks string yang tidak kosong.'
      );
    }

    if (text.length > MAX_TEXT_LENGTH) {
      throw new AppError(
        413,
        'TEXT_TOO_LONG',
        `Panjang teks melebihi batas maksimal ${MAX_TEXT_LENGTH} karakter.`
      );
    }

    const report = scanRawText(text, {
      checkCapitalizedWords: parseBooleanFlag(checkCapitalizedWords, false),
      showForeignInfo: parseBooleanFlag(showForeignInfo, true),
    });

    res.status(200).json({
      success: true,
      data: report,
    });
  } catch (error) {
    next(error);
  }
}

export async function handleExportDocx(req, res, next) {
  try {
    let payload = req.body;
    if (typeof req.body?.payload === 'string') {
      try {
        payload = JSON.parse(req.body.payload);
      } catch {
        throw new AppError(400, 'INVALID_PAYLOAD_JSON', 'Format payload JSON tidak valid.');
      }
    }

    const fileName = payload?.fileName || req.file?.originalname || 'dokumen';
    const exportMode = payload?.mode || (Array.isArray(payload?.reviewAnnotations) ? 'review' : 'patch');
    const reviewAnnotations = Array.isArray(payload?.reviewAnnotations)
      ? payload.reviewAnnotations
      : [];
    const acceptedChanges = Array.isArray(payload?.acceptedChanges) ? payload.acceptedChanges : [];
    const paragraphs = Array.isArray(payload?.paragraphs) ? payload.paragraphs : [];

    let docxBuffer;
    let suffix = '_hasil_review';

    if (req.file && path.extname(req.file.originalname || '').toLowerCase() === '.docx') {
      if (exportMode === 'patch') {
        suffix = '_diperbaiki';
        docxBuffer = await patchOriginalDocxBuffer(req.file.buffer, acceptedChanges);
      } else {
        docxBuffer = await annotateOriginalDocxBuffer(req.file.buffer, reviewAnnotations);
      }
    } else if (exportMode === 'review' || paragraphs.length === 0) {
      suffix = '_laporan_review';
      docxBuffer = await generateReviewReportDocxBuffer({
        fileName,
        reviewAnnotations,
      });
    } else {
      suffix = '_diperbaiki';
      docxBuffer = await generateCleanDocxBuffer(paragraphs);
    }

    const downloadName = buildSafeDownloadName(fileName, '.docx', suffix);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.status(200).send(docxBuffer);
  } catch (error) {
    next(error);
  }
}

export async function handleExportPdf(req, res, next) {
  try {
    if (!req.file || path.extname(req.file.originalname || '').toLowerCase() !== '.pdf') {
      throw new AppError(
        400,
        'PDF_FILE_REQUIRED',
        'File PDF asli wajib disertakan untuk mengekspor PDF dengan format asli.'
      );
    }

    let payload = req.body;
    if (typeof req.body?.payload === 'string') {
      try {
        payload = JSON.parse(req.body.payload);
      } catch {
        throw new AppError(400, 'INVALID_PAYLOAD_JSON', 'Format payload JSON tidak valid.');
      }
    }

    const exportMode = payload?.mode || (Array.isArray(payload?.reviewAnnotations) ? 'review' : 'patch');
    const reviewAnnotations = Array.isArray(payload?.reviewAnnotations)
      ? payload.reviewAnnotations
      : [];
    const acceptedChanges = Array.isArray(payload?.acceptedChanges) ? payload.acceptedChanges : [];

    const pdfBuffer =
      exportMode === 'patch'
        ? await patchOriginalPdfBuffer(req.file.buffer, acceptedChanges)
        : await annotateOriginalPdfBuffer(req.file.buffer, reviewAnnotations);
    const downloadName = buildSafeDownloadName(
      payload?.fileName || req.file.originalname,
      '.pdf',
      exportMode === 'patch' ? '_diperbaiki' : '_beranotasi'
    );

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
    res.status(200).send(pdfBuffer);
  } catch (error) {
    next(error);
  }
}
