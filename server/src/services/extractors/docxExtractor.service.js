import mammoth from 'mammoth';
import { LIST_MARKER_REGEX, MONOSPACE_FONT_REGEX } from '../../constants/document.constants.js';
import { loadSafeDocxZip } from '../../utils/fileValidation.utils.js';
import { isAllCapsHeading, trimTextWithMarksAndCoords } from '../../utils/text.utils.js';
import {
  assertSafeXmlContent,
  decodeXmlEntities,
  extractRunFontName,
  isEnabledXmlToggle,
  maskDocxNonBodyGraphics,
  readXmlToggleState,
} from '../../utils/xml.utils.js';
import { splitParagraphs } from './textParagraph.service.js';

const DEFAULT_STYLE_HINT = { bold: false, italic: false, monospace: false };

/**
 * Resolusi style paragraf/karakter dari word/styles.xml (FR-E4) untuk mendeteksi
 * italic, bold, atau monospace yang diwarisi dari named style (mis. Emphasis, Quote, Code).
 */
async function parseDocxStyleHints(zip) {
  const stylesFile = zip.file('word/styles.xml');
  if (!stylesFile) return new Map();

  const stylesXml = await stylesFile.async('string');
  assertSafeXmlContent(stylesXml);

  const rawStyles = new Map();
  const styleRegex = /<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/gi;
  let match;
  while ((match = styleRegex.exec(stylesXml)) !== null) {
    const attrs = match[1];
    const body = match[2];
    const styleId = attrs.match(/w:styleId="([^"]+)"/i)?.[1];
    if (!styleId) continue;

    const basedOn = body.match(/<w:basedOn\s+w:val="([^"]+)"/i)?.[1] || null;
    const rPr = body.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/i)?.[1] || '';
    const fontName = extractRunFontName(rPr);

    rawStyles.set(styleId, {
      basedOn,
      bold: readXmlToggleState(rPr, 'b'),
      italic: readXmlToggleState(rPr, 'i'),
      monospace: fontName ? MONOSPACE_FONT_REGEX.test(fontName) : null,
    });
  }

  const resolved = new Map();
  const resolveStyle = (styleId, depth = 0) => {
    if (!styleId || depth > 8) return { ...DEFAULT_STYLE_HINT };
    if (resolved.has(styleId)) return resolved.get(styleId);

    const entry = rawStyles.get(styleId);
    if (!entry) return { ...DEFAULT_STYLE_HINT };

    const parent = entry.basedOn ? resolveStyle(entry.basedOn, depth + 1) : DEFAULT_STYLE_HINT;
    const result = {
      bold: entry.bold !== null ? entry.bold : parent.bold,
      italic: entry.italic !== null ? entry.italic : parent.italic,
      monospace: entry.monospace !== null ? entry.monospace : parent.monospace,
    };
    resolved.set(styleId, result);
    return result;
  };

  for (const styleId of rawStyles.keys()) {
    resolveStyle(styleId);
  }
  return resolved;
}

function parseParagraphProperties(pXml) {
  const pPr = pXml.match(/<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/)?.[1] || '';
  const jcVal = pPr.match(/<w:jc\s+w:val="([^"]+)"/i)?.[1]?.toLowerCase() || '';

  let align = 'left';
  if (jcVal === 'center') align = 'center';
  else if (jcVal === 'both' || jcVal === 'distribute') align = 'justify';
  else if (jcVal === 'right' || jcVal === 'end') align = 'right';

  const ilvl = Number(pPr.match(/<w:ilvl\s+w:val="(\d+)"/i)?.[1] ?? -1);
  const leftTwips = Number(pPr.match(/<w:ind\b[^>]*w:left="(\d+)"/i)?.[1] ?? 0);

  let indentLevel = 0;
  if (ilvl >= 1 || leftTwips >= 900) indentLevel = Math.min(2, ilvl >= 1 ? ilvl : 1);
  if (ilvl >= 2 || leftTwips >= 1600) indentLevel = 2;

  const pStyle = pPr.match(/<w:pStyle\s+w:val="([^"]+)"/i)?.[1] || '';
  return {
    align,
    indentLevel,
    pStyle,
    isStyleHeading: /heading|judul|title/i.test(pStyle),
  };
}

function extractParagraphRuns(pXml, pStyleHint, styleHints) {
  const runRegex = /<w:r\b[^>]*>([\s\S]*?)<\/w:r>/g;
  const fldRegex = /<w:fldChar\b[^>]*w:fldCharType="(begin|separate|end)"[^>]*\/>/gi;
  const innerTokenRegex = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\s*\/>|<w:br(?:\s[^>]*)?\/>/g;

  let rawText = '';
  const rawMarks = [];
  let serifChars = 0;
  let sansChars = 0;
  let fieldDepth = 0;

  let rMatch;
  while ((rMatch = runRegex.exec(pXml)) !== null) {
    const rXml = rMatch[1];

    // FR-E6: Lacak complex field (<w:fldChar w:fldCharType="begin".."end"/>) dan skip isinya
    fldRegex.lastIndex = 0;
    let fldMatch;
    let hasFieldControl = false;
    while ((fldMatch = fldRegex.exec(rXml)) !== null) {
      hasFieldControl = true;
      const fldType = fldMatch[1].toLowerCase();
      if (fldType === 'begin') fieldDepth += 1;
      else if (fldType === 'end') fieldDepth = Math.max(0, fieldDepth - 1);
    }
    if (hasFieldControl || fieldDepth > 0) continue;

    const rPr = rXml.match(/<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/)?.[1] || '';
    // FR-E1: Skip teks tersembunyi (<w:vanish/> / <w:webHidden/>)
    if (isEnabledXmlToggle(rPr, 'vanish') || isEnabledXmlToggle(rPr, 'webHidden')) continue;

    const rStyle = rPr.match(/<w:rStyle\s+w:val="([^"]+)"/i)?.[1] || '';
    const rStyleHint = styleHints.get(rStyle) || DEFAULT_STYLE_HINT;
    const explicitBold = readXmlToggleState(rPr, 'b');
    const explicitItalic = readXmlToggleState(rPr, 'i');
    const fontAscii = extractRunFontName(rPr);

    const bold = explicitBold !== null ? explicitBold : Boolean(rStyleHint.bold || pStyleHint.bold);
    const italic =
      explicitItalic !== null ? explicitItalic : Boolean(rStyleHint.italic || pStyleHint.italic);
    const monospace = fontAscii
      ? MONOSPACE_FONT_REGEX.test(fontAscii)
      : Boolean(rStyleHint.monospace || pStyleHint.monospace);
    const isSerif = /times|georgia|cambria|garamond|serif/i.test(fontAscii);

    innerTokenRegex.lastIndex = 0;
    let tMatch;
    let runPiece = '';
    while ((tMatch = innerTokenRegex.exec(rXml)) !== null) {
      runPiece += tMatch[0].startsWith('<w:t') ? decodeXmlEntities(tMatch[1]) : ' ';
    }
    if (!runPiece) continue;

    const startIdx = rawText.length;
    rawText += runPiece;
    const endIdx = rawText.length;

    if (bold || italic || monospace) {
      rawMarks.push({ start: startIdx, end: endIdx, bold, italic, monospace });
    }
    if (isSerif) serifChars += runPiece.trim().length;
    else if (fontAscii) sansChars += runPiece.trim().length;
  }

  return { rawText, rawMarks, serifChars, sansChars };
}

/**
 * Mengekstrak paragraf terstruktur beserta metadata style dan inline marks dari buffer .docx.
 */
export async function extractRichParagraphsFromDocx(buffer) {
  const zip = await loadSafeDocxZip(
    buffer,
    'DOCX_PARSE_FAILED',
    'Gagal membaca isi dokumen DOCX. Pastikan file tidak rusak atau terenkripsi password.'
  );

  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    const fallback = await mammoth.extractRawText({ buffer }).catch(() => ({ value: '' }));
    const paragraphs = splitParagraphs(fallback?.value || '', 'docx');
    return {
      fileType: 'docx',
      rawText: paragraphs.map((p) => p.text).join('\n\n'),
      paragraphs,
      hasMinimalSelectableText: paragraphs.length === 0,
    };
  }

  const rawXml = await docXmlFile.async('string');
  assertSafeXmlContent(rawXml);
  const styleHints = await parseDocxStyleHints(zip);
  const maskedXml = maskDocxNonBodyGraphics(rawXml);

  const paragraphRegex = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  const paragraphs = [];
  let pMatch;

  while ((pMatch = paragraphRegex.exec(maskedXml)) !== null) {
    const pXml = pMatch[0];
    const { align, indentLevel, pStyle, isStyleHeading } = parseParagraphProperties(pXml);
    const pStyleHint = styleHints.get(pStyle) || DEFAULT_STYLE_HINT;

    const { rawText, rawMarks, serifChars, sansChars } = extractParagraphRuns(
      pXml,
      pStyleHint,
      styleHints
    );
    const { text, marks } = trimTextWithMarksAndCoords(rawText, rawMarks);
    if (!text) continue;

    const listMatch = text.match(LIST_MARKER_REGEX);
    const isHeading =
      isStyleHeading || (align === 'center' && text.length < 90) || isAllCapsHeading(text);

    paragraphs.push({
      index: paragraphs.length,
      text,
      style: {
        align,
        indentLevel,
        listMarker: listMatch ? listMatch[1] : null,
        isHeading,
        fontFamily: serifChars > sansChars ? 'serif' : 'sans',
      },
      marks,
    });
  }

  const totalText = paragraphs.map((p) => p.text).join('\n\n');
  const alphaNumCount = (totalText.match(/[\p{L}\p{N}]/gu) || []).length;

  return {
    fileType: 'docx',
    rawText: totalText,
    paragraphs,
    hasMinimalSelectableText: alphaNumCount < 3,
  };
}
