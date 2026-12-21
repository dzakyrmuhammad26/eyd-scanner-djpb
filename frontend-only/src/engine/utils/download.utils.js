export function getFileExtension(fileName = '') {
  const clean = String(fileName || '').split(/[\\/]/).pop() || '';
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0) return '';
  return clean.slice(dotIdx).toLowerCase();
}

export function stripFileExtension(fileName = '') {
  const clean = String(fileName || '').split(/[\\/]/).pop() || '';
  const dotIdx = clean.lastIndexOf('.');
  if (dotIdx <= 0) return clean;
  return clean.slice(0, dotIdx);
}

/**
 * Membersihkan nama file unduhan agar aman dari karakter ilegal dan path traversal.
 */
export function buildSafeDownloadName(rawName, targetExt, suffix = '_hasil_review') {
  const sanitized = stripFileExtension(rawName || 'dokumen-hasil-review')
    .replace(/[\r\n\t\0]/g, ' ')
    .replace(/[^\w .-]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();
  const base = sanitized || 'dokumen-hasil-review';
  return `${base}${suffix}${targetExt}`;
}
