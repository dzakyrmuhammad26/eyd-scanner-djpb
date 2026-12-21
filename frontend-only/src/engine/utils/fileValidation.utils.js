import JSZip from 'jszip';
import {
  DOCX_SIGNATURE,
  MAX_ZIP_COMPRESSION_RATIO,
  MAX_ZIP_ENTRIES,
  MAX_ZIP_UNCOMPRESSED_BYTES,
  MIN_ZIP_RATIO_CHECK_BYTES,
  PDF_SIGNATURE,
} from '../constants/document.constants.js';
import { AppError } from './appError.js';

export function toUint8Array(data) {
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) {
    return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  }
  return new Uint8Array(0);
}

function hasSignature(data, expectedBytes) {
  const bytes = toUint8Array(data);
  if (bytes.length < expectedBytes.length) {
    return false;
  }
  return expectedBytes.every((byte, idx) => bytes[idx] === byte);
}

/**
 * Memastikan buffer file sesuai dengan magic bytes format .docx atau .pdf.
 */
export function validateFileSignature(data, fileExtension) {
  const ext = (fileExtension || '').toLowerCase();
  if (ext === '.docx') {
    if (!hasSignature(data, DOCX_SIGNATURE)) {
      throw new AppError(
        400,
        'INVALID_FILE_SIGNATURE',
        'Isi file tidak valid untuk format .docx (signature ZIP tidak cocok).'
      );
    }
    return 'docx';
  }

  if (ext === '.pdf') {
    if (!hasSignature(data, PDF_SIGNATURE)) {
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
  let totalCompressed = 0;
  for (const entry of entries) {
    const size = Number(entry?._data?.uncompressedSize || 0);
    const compressedSize = Number(entry?._data?.compressedSize || 0);
    if (Number.isFinite(compressedSize) && compressedSize > 0) {
      totalCompressed += compressedSize;
    }
    if (Number.isFinite(size) && size > 0) {
      totalUncompressed += size;
      if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
        throw new AppError(
          422,
          'DOCX_ZIP_TOO_LARGE',
          'Arsip DOCX ditolak karena ukuran dekompresi melebihi batas aman (50 MB).'
        );
      }
    }
  }

  if (
    totalUncompressed > MIN_ZIP_RATIO_CHECK_BYTES &&
    totalCompressed > 0 &&
    totalUncompressed / totalCompressed > MAX_ZIP_COMPRESSION_RATIO
  ) {
    throw new AppError(
      422,
      'DOCX_ZIP_BOMB_SUSPECTED',
      'Arsip DOCX ditolak karena rasio kompresi tidak wajar (potensi ZIP bomb).'
    );
  }
}

/**
 * Memuat arsip DOCX sekaligus memvalidasi signature dan keamanan ZIP-nya.
 */
export async function loadSafeDocxZip(data, errorCode, errorMessage) {
  const bytes = toUint8Array(data);
  validateFileSignature(bytes, '.docx');

  let zip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch (error) {
    throw new AppError(422, errorCode, errorMessage, error.message);
  }

  validateDocxZipSafety(zip);
  return zip;
}
