import { AppError } from '../../utils/appError.js';
import {
  loadSafeDocxZip,
  toUint8Array,
  validateFileSignature,
} from '../../utils/fileValidation.utils.js';
import {
  assertSafeXmlContent,
  encodeXmlEntities,
  maskDocxNonBodyGraphics,
} from '../../utils/xml.utils.js';
import {
  extractDocxParagraphRunsAndText,
  findParagraphChangeCandidates,
  locateChangeInParagraphText,
} from './docxMinimalDiff.service.js';
import { formatReviewCommentBody } from './reviewFormat.utils.js';

function buildWordCommentXml(commentId, text, isoDate) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .filter((l) => l.length > 0);
  const pXml = (lines.length > 0 ? lines : [''])
    .map(
      (line) =>
        `<w:p><w:r><w:t xml:space="preserve">${encodeXmlEntities(line)}</w:t></w:r></w:p>`
    )
    .join('');

  return `<w:comment w:id="${commentId}" w:author="Review EYD DJPb" w:date="${isoDate}" w:initials="EYD">${pXml}</w:comment>`;
}

function buildSplitRunWithCommentAnchors(run, startHere, endHere) {
  if (!run.canSplitText) {
    const prefix = startHere.map((c) => `<w:commentRangeStart w:id="${c.commentId}"/>`).join('');
    const suffix = endHere
      .map(
        (c) =>
          `<w:commentRangeEnd w:id="${c.commentId}"/><w:r><w:commentReference w:id="${c.commentId}"/></w:r>`
      )
      .join('');
    return `${prefix}${run.rawRunXml}${suffix}`;
  }

  const cutPoints = new Set([run.charStart, run.charEnd]);
  for (const c of startHere) cutPoints.add(c.start);
  for (const c of endHere) cutPoints.add(c.end);
  const sortedCuts = Array.from(cutPoints).sort((a, b) => a - b);

  let xml = '';
  for (let j = 0; j < sortedCuts.length - 1; j += 1) {
    const segStart = sortedCuts[j];
    const segEnd = sortedCuts[j + 1];
    if (segEnd <= segStart) continue;

    for (const c of startHere) {
      if (c.start === segStart) xml += `<w:commentRangeStart w:id="${c.commentId}"/>`;
    }

    const sliceText = run.text.slice(segStart - run.charStart, segEnd - run.charStart);
    xml += `<w:r${run.attrs}>${run.rPr}<w:t xml:space="preserve">${encodeXmlEntities(
      sliceText
    )}</w:t></w:r>`;

    for (const c of endHere) {
      if (c.end === segEnd) {
        xml += `<w:commentRangeEnd w:id="${c.commentId}"/><w:r><w:commentReference w:id="${c.commentId}"/></w:r>`;
      }
    }
  }

  return xml;
}

function annotateParagraphXmlWithComments(
  rawBlock,
  maskedBlock,
  pendingItems,
  usedIds,
  allocateComment
) {
  const { runs, fullText } = extractDocxParagraphRunsAndText(maskedBlock);
  if (runs.length === 0) return rawBlock;

  const candidates = findParagraphChangeCandidates(fullText, pendingItems, usedIds);
  if (candidates.length === 0) return rawBlock;

  const occupiedRanges = [];
  const placedComments = [];

  for (const item of candidates) {
    const span = locateChangeInParagraphText(fullText, item, occupiedRanges);
    if (!span || span.end <= span.start) continue;

    occupiedRanges.push(span);
    usedIds.add(item.id);
    const commentId = allocateComment(formatReviewCommentBody(item));
    placedComments.push({ commentId, start: span.start, end: span.end });
  }

  if (placedComments.length === 0) return rawBlock;

  let updatedXml = rawBlock;
  for (let i = runs.length - 1; i >= 0; i -= 1) {
    const run = runs[i];
    const startHere = placedComments.filter(
      (c) => c.start >= run.charStart && c.start < run.charEnd
    );
    const endHere = placedComments.filter((c) => c.end > run.charStart && c.end <= run.charEnd);
    if (startHere.length === 0 && endHere.length === 0) continue;

    const replacement = buildSplitRunWithCommentAnchors(run, startHere, endHere);
    updatedXml = updatedXml.slice(0, run.xmlStart) + replacement + updatedXml.slice(run.xmlEnd);
  }

  return updatedXml;
}

async function ensureDocxCommentMetadata(zip, commentXmlNodes) {
  const existingCommentsFile = zip.file('word/comments.xml');
  if (existingCommentsFile) {
    const existingXml = await existingCommentsFile.async('string');
    assertSafeXmlContent(existingXml);
    zip.file(
      'word/comments.xml',
      existingXml.replace(/<\/w:comments>/i, `${commentXmlNodes.join('')}</w:comments>`)
    );
  } else {
    zip.file(
      'word/comments.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${commentXmlNodes.join(
          ''
        )}</w:comments>`
    );
  }

  const contentTypesFile = zip.file('[Content_Types].xml');
  if (contentTypesFile) {
    const ctXml = await contentTypesFile.async('string');
    if (!/PartName="\/word\/comments\.xml"/i.test(ctXml)) {
      const overrideTag =
        '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>';
      zip.file('[Content_Types].xml', ctXml.replace(/<\/Types>/i, `${overrideTag}</Types>`));
    }
  }

  const relsPath = 'word/_rels/document.xml.rels';
  const relsFile = zip.file(relsPath);
  const commentsRelType =
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments';

  if (relsFile) {
    const relsXml = await relsFile.async('string');
    if (!relsXml.includes(commentsRelType)) {
      const existingIds = [...relsXml.matchAll(/Id="rId(\d+)"/g)].map((m) => Number(m[1]));
      const nextRelNum = (existingIds.length > 0 ? Math.max(...existingIds) : 0) + 1;
      const relTag = `<Relationship Id="rId${nextRelNum}" Type="${commentsRelType}" Target="comments.xml"/>`;
      zip.file(relsPath, relsXml.replace(/<\/Relationships>/i, `${relTag}</Relationships>`));
    }
  } else {
    zip.file(
      relsPath,
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="${commentsRelType}" Target="comments.xml"/>` +
        '</Relationships>'
    );
  }
}

/**
 * Menyisipkan Komentar Microsoft Word asli (word/comments.xml) pada file .docx asli
 * tanpa mengubah satu huruf pun isi teks atau formatting dokumen.
 */
export async function annotateOriginalDocxBuffer(buffer, reviewAnnotations = []) {
  const bytes = toUint8Array(buffer);
  if (!Array.isArray(reviewAnnotations) || reviewAnnotations.length === 0) {
    validateFileSignature(bytes, '.docx');
    return bytes;
  }

  const zip = await loadSafeDocxZip(
    bytes,
    'DOCX_EXPORT_PARSE_FAILED',
    'Gagal membuka struktur arsip DOCX asli untuk menyematkan komentar review.'
  );

  const docFile = zip.file('word/document.xml');
  if (!docFile) {
    throw new AppError(422, 'INVALID_DOCX_STRUCTURE', 'File DOCX tidak memiliki word/document.xml.');
  }

  const rawXml = await docFile.async('string');
  assertSafeXmlContent(rawXml);
  const maskedXml = maskDocxNonBodyGraphics(rawXml);

  let nextCommentId = 0;
  const existingCommentsFile = zip.file('word/comments.xml');
  if (existingCommentsFile) {
    const existingXml = await existingCommentsFile.async('string');
    const existingIds = [...existingXml.matchAll(/w:id="(\d+)"/g)].map((m) => Number(m[1]));
    if (existingIds.length > 0) nextCommentId = Math.max(...existingIds) + 1;
  }

  const isoDate = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const commentXmlNodes = [];
  const allocateComment = (commentText) => {
    const id = nextCommentId;
    nextCommentId += 1;
    commentXmlNodes.push(buildWordCommentXml(id, commentText, isoDate));
    return id;
  };

  const usedIds = new Set();
  const paragraphRegex = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  const replacements = [];
  let pMatch;

  while ((pMatch = paragraphRegex.exec(maskedXml)) !== null) {
    const start = pMatch.index;
    const end = start + pMatch[0].length;
    const rawBlock = rawXml.slice(start, end);
    const annotatedBlock = annotateParagraphXmlWithComments(
      rawBlock,
      pMatch[0],
      reviewAnnotations,
      usedIds,
      allocateComment
    );
    if (annotatedBlock !== rawBlock) {
      replacements.push({ start, end, annotatedBlock });
    }
  }

  if (replacements.length === 0 || commentXmlNodes.length === 0) {
    return bytes;
  }

  let updatedXml = rawXml;
  for (let i = replacements.length - 1; i >= 0; i -= 1) {
    const rep = replacements[i];
    updatedXml =
      updatedXml.slice(0, rep.start) + rep.annotatedBlock + updatedXml.slice(rep.end);
  }
  zip.file('word/document.xml', updatedXml);

  await ensureDocxCommentMetadata(zip, commentXmlNodes);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
