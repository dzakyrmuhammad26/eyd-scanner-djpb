import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import { CATEGORY_LABELS } from '../../constants/document.constants.js';
import { AppError } from '../../utils/appError.js';
import { isAllCapsHeading } from '../../utils/text.utils.js';
import { formatReviewCommentBody } from './reviewFormat.utils.js';

async function packDocToUint8Array(doc) {
  const arrayBuffer = await Packer.toArrayBuffer(doc);
  return new Uint8Array(arrayBuffer);
}

function buildStyledTextRuns(
  text,
  marks = [],
  fontName = 'Calibri',
  fontSize = 22,
  forceBold = false
) {
  if (!text) return [new TextRun({ text: '', font: fontName, size: fontSize })];
  if (!Array.isArray(marks) || marks.length === 0) {
    return [
      new TextRun({
        text,
        font: fontName,
        size: fontSize,
        bold: forceBold || undefined,
      }),
    ];
  }

  const boundaries = new Set([0, text.length]);
  for (const m of marks) {
    if (m.start >= 0 && m.start <= text.length) boundaries.add(m.start);
    if (m.end >= 0 && m.end <= text.length) boundaries.add(m.end);
  }
  const points = Array.from(boundaries).sort((a, b) => a - b);
  const runs = [];

  for (let i = 0; i < points.length - 1; i += 1) {
    const segStart = points[i];
    const segEnd = points[i + 1];
    if (segEnd <= segStart) continue;

    let bold = forceBold;
    let italic = false;
    for (const m of marks) {
      if (m.start <= segStart && m.end >= segEnd) {
        if (m.bold) bold = true;
        if (m.italic) italic = true;
      }
    }

    runs.push(
      new TextRun({
        text: text.slice(segStart, segEnd),
        font: fontName,
        size: fontSize,
        bold: bold || undefined,
        italics: italic || undefined,
      })
    );
  }

  return runs;
}

/**
 * Menghasilkan file DOCX baru dari daftar paragraf hasil pemindaian/suntingan.
 */
export async function generateCleanDocxBuffer(paragraphs = []) {
  if (!Array.isArray(paragraphs) || paragraphs.length === 0) {
    throw new AppError(400, 'PARAGRAPHS_REQUIRED', 'Daftar paragraf hasil review tidak boleh kosong.');
  }

  const docParagraphs = paragraphs.map((entry) => {
    const text = typeof entry === 'string' ? entry : entry?.text || '';
    const style = typeof entry === 'object' && entry?.style ? entry.style : {};
    const marks = typeof entry === 'object' && Array.isArray(entry?.marks) ? entry.marks : [];

    const fontName = style.fontFamily === 'serif' ? 'Times New Roman' : 'Calibri';
    const isCentered = style.align === 'center';
    const heading = Boolean(style.isHeading) || isAllCapsHeading(text);

    let alignment = AlignmentType.LEFT;
    if (isCentered) alignment = AlignmentType.CENTER;
    else if (style.align === 'justify') alignment = AlignmentType.JUSTIFIED;
    else if (style.align === 'right') alignment = AlignmentType.RIGHT;

    const indentLevel = Number(style.indentLevel || 0);
    let indent;
    if (style.listMarker) {
      indent = { left: 360 + indentLevel * 420, hanging: 360 };
    } else if (indentLevel > 0) {
      indent = { left: indentLevel * 420 };
    }

    const fontSize = isCentered && heading ? 26 : 24;

    return new Paragraph({
      alignment,
      indent,
      spacing: { after: isCentered ? 80 : 140, line: 276 },
      children: buildStyledTextRuns(
        text,
        marks,
        fontName,
        fontSize,
        heading && marks.length === 0
      ),
    });
  });

  const doc = new Document({
    sections: [{ properties: {}, children: docParagraphs }],
  });

  return packDocToUint8Array(doc);
}

/**
 * Membuat dokumen Word (.docx) berisi daftar catatan review terstruktur
 * untuk input teks tempelan langsung (yang tidak berasal dari file .docx/.pdf).
 */
export async function generateReviewReportDocxBuffer({
  fileName = 'Teks Langsung',
  reviewAnnotations = [],
}) {
  const children = [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 160 },
      children: [
        new TextRun({
          text: `LAPORAN HASIL REVIEW EYD & TYPO — ${fileName}`,
          font: 'Calibri',
          size: 28,
          bold: true,
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `Total temuan untuk ditindaklanjuti: ${reviewAnnotations.length}`,
          font: 'Calibri',
          size: 22,
          italics: true,
        }),
      ],
    }),
  ];

  if (reviewAnnotations.length === 0) {
    children.push(
      new Paragraph({
        children: [
          new TextRun({
            text: 'Tidak ada temuan yang ditandai untuk direvisi.',
            font: 'Calibri',
            size: 22,
          }),
        ],
      })
    );
  } else {
    reviewAnnotations.forEach((item, idx) => {
      const catLabel = CATEGORY_LABELS[item.category] || 'Temuan';
      const paraNum = Number.isInteger(item.paragraphIndex) ? item.paragraphIndex + 1 : 1;
      children.push(
        new Paragraph({
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: `${idx + 1}. [Paragraf ${paraNum} • ${catLabel}] "${item.original}"`,
              font: 'Calibri',
              size: 22,
              bold: true,
            }),
          ],
        }),
        new Paragraph({
          indent: { left: 360 },
          spacing: { after: 140 },
          children: [
            new TextRun({
              text: formatReviewCommentBody(item),
              font: 'Calibri',
              size: 21,
            }),
          ],
        })
      );
    });
  }

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });
  return packDocToUint8Array(doc);
}
