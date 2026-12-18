import path from 'node:path';
import { AppError } from './appError.js';

/**
 * Mengurai flag boolean dari body form-data atau JSON.
 */
export function parseBooleanFlag(val, defaultValue = false) {
  if (val === undefined || val === null || val === '') return defaultValue;
  return val === true || val === 'true' || val === '1';
}

/**
 * Mengurai field `payload` JSON jika dikirim melalui multipart/form-data.
 */
export function parseRequestPayload(body) {
  if (typeof body?.payload === 'string') {
    try {
      return JSON.parse(body.payload);
    } catch {
      throw new AppError(400, 'INVALID_PAYLOAD_JSON', 'Format payload JSON tidak valid.');
    }
  }
  return body || {};
}

/**
 * Membersihkan nama file unduhan agar aman dari path traversal dan injeksi header HTTP.
 */
export function buildSafeDownloadName(rawName, targetExt, suffix = '_hasil_review') {
  const sanitized = path
    .basename(rawName || 'dokumen-hasil-review', path.extname(rawName || ''))
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/[^\w .-]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  const base = sanitized || 'dokumen-hasil-review';
  return `${base}${suffix}${targetExt}`;
}
