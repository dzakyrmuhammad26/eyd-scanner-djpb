export const DOCX_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]; // "PK\x03\x04"
export const PDF_SIGNATURE = [0x25, 0x50, 0x44, 0x46]; // "%PDF"

export const ALLOWED_DOCUMENT_EXTENSIONS = new Set(['.docx', '.pdf']);

export const MAX_FILE_SIZE_BYTES = 30 * 1024 * 1024; // 30 MB
export const MAX_ZIP_ENTRIES = 2000;
export const MAX_ZIP_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB (aman untuk RAM browser)
export const MAX_ZIP_COMPRESSION_RATIO = 100;
export const MIN_ZIP_RATIO_CHECK_BYTES = 1024 * 1024; // Cek rasio jika hasil dekompresi > 1 MB
export const MAX_PDF_PAGES = 100;
export const MAX_PARAGRAPHS = 5_000;
export const MAX_ISSUES = 3_000;
export const MAX_TEXT_LENGTH = 200_000;
export const MAX_SCAN_TIMEOUT_MS = 25_000;

export const MONOSPACE_FONT_REGEX =
  /(consolas|courier\s*new|courier|lucida\s*console|source\s*code\s*pro|menlo|monaco|cascadia\s*(code|mono)|fira\s*code|jetbrains\s*mono|monospace)/i;

export const LIST_MARKER_REGEX = /^(\d+\.|[a-zA-Z]\.|[•●▪◦\-–—]|\(\d+\)|\([a-zA-Z]\))\s+/u;

export const CATEGORY_LABELS = {
  TYPO: 'Typo / Ejaan',
  KATA_BAKU: 'Kata Tidak Baku',
  EYD_TANDA_BACA: 'Tanda Baca EYD',
  KATA_ASING: 'Kata Asing (EYD V)',
};

export const PDF_HIGHLIGHT_COLORS = {
  TYPO: [0.96, 0.45, 0.45],
  KATA_BAKU: [0.98, 0.78, 0.25],
  EYD_TANDA_BACA: [0.35, 0.72, 0.96],
  KATA_ASING: [0.72, 0.55, 0.96],
};
