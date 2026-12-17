import { AppError } from './appError.js';

export function decodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

export function encodeXmlEntities(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Proteksi XXE (XML External Entity) pada XML internal DOCX.
 */
export function assertSafeXmlContent(xml) {
  if (!xml || typeof xml !== 'string') return;
  if (/<!DOCTYPE\b/i.test(xml) && /<!ENTITY\b/i.test(xml)) {
    throw new AppError(
      422,
      'UNSAFE_XML',
      'Dokumen DOCX ditolak karena mengandung deklarasi XML DOCTYPE/ENTITY yang tidak aman.'
    );
  }
}

/**
 * Masking blok grafis/chart/diagram/VML dan teks hapus track-changes di dalam XML DOCX
 * dengan spasi sepanjang aslinya. Mencegah nested <w:p> di dalam textbox/diagram merusak
 * pembacaan paragraf induk sekaligus menjaga offset karakter XML tetap 100% identik.
 */
export function maskDocxNonBodyGraphics(xml) {
  if (!xml) return '';
  return xml
    .replace(/<mc:Fallback\b[\s\S]*?<\/mc:Fallback>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:drawing\b[\s\S]*?<\/w:drawing>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:pict\b[\s\S]*?<\/w:pict>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:object\b[\s\S]*?<\/w:object>/gi, (m) => ' '.repeat(m.length))
    .replace(/<w:del\b[\s\S]*?<\/w:del>/gi, (m) => ' '.repeat(m.length));
}

export function readXmlToggleState(rPrXml, tagName) {
  const regex = new RegExp(`<w:${tagName}(?:\\s+w:val="([^"]*)")?\\s*/>`, 'i');
  const match = rPrXml.match(regex);
  if (!match) return null;
  const val = (match[1] || 'true').toLowerCase();
  return val !== '0' && val !== 'false' && val !== 'none';
}

export function isEnabledXmlToggle(rPrXml, tagName) {
  return readXmlToggleState(rPrXml, tagName) === true;
}

export function extractRunFontName(rPrXml) {
  return (
    rPrXml.match(/w:ascii="([^"]+)"/i)?.[1] ||
    rPrXml.match(/w:hAnsi="([^"]+)"/i)?.[1] ||
    rPrXml.match(/w:cs="([^"]+)"/i)?.[1] ||
    ''
  );
}
