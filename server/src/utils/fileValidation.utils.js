import JSZip from 'jszip';
import {
  DOCX_SIGNATURE,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  PDF_SIGNATURE,
} from '../constants/document.constants.js';
import { AppError } from './appError.js';

function hasSignature(buffer, expectedBytes) {
  if (!Buffer.isBuffer(buffer) || buffer.length < expectedBytes.length) {
    return false;
  }
  return expectedBytes.every((byte, idx) => buffer[idx] === byte);
}

/**
 * Memastikan buffer file sesuai dengan magic bytes format .docx atau .pdf.
 */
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
 * Memuat arsip DOCX sekaligus memvalidasi signature dan keamanan ZIP-nya.
 */
export async function loadSafeDocxZip(buffer, errorCode, errorMessage) {
  validateFileSignature(buffer, '.docx');

  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch (error) {
    throw new AppError(422, errorCode, errorMessage, error.message);
  }

  validateDocxZipSafety(zip);
  return zip;
}
