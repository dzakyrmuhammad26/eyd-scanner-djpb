import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test, { before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjsLegacy from 'pdfjs-dist/legacy/build/pdf.mjs';
import { analyzeParagraph } from '../src/engine/services/eydEngine.service.js';
import {
  annotateOriginalDocxBuffer,
  annotateOriginalPdfBuffer,
  computeMinimalDiff,
  generateCleanDocxBuffer,
  generateReviewReportDocxBuffer,
  patchOriginalDocxBuffer,
} from '../src/engine/services/exporter.service.js';
import { setPdfjsLib } from '../src/engine/services/extractors/pdfExtractor.service.js';
import {
  extractTextFromBuffer,
  splitParagraphs,
  validateDocxZipSafety,
  validateFileSignature,
} from '../src/engine/services/extractor.service.js';
import { scanDocumentBuffer, scanRawText } from '../src/engine/services/scan.service.js';
import {
  checkWord,
  damerauLevenshtein,
  initSpellchecker,
  isEnglishWord,
} from '../src/engine/services/spellchecker.service.js';
import { AppError } from '../src/engine/utils/appError.js';
import { buildSafeDownloadName } from '../src/engine/utils/download.utils.js';
import {
  isSafeHref,
  isSafeImageUrl,
  sanitizeCssText,
  sanitizeDocxRenderedContainer,
} from '../src/utils/domSanitizer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dictDir = path.join(__dirname, '../public/dict');

before(async () => {
  setPdfjsLib(pdfjsLegacy);
  const idTrieText = readFileSync(path.join(dictDir, 'id-id.trie'), 'utf8');
  const enTrieText = gunzipSync(readFileSync(path.join(dictDir, 'en-us.trie.gz'))).toString('utf8');
  await initSpellchecker({ idTrieText, enTrieText });
});

test('analyzeParagraph mendeteksi typo, kata tidak baku, dan EYD tanda baca tanpa menandai istilah DJPb', () => {
  const text =
    'Realisasi anggarn DIPA pada KPPN tahun ini sudah di analisa secara tehnik ,sehingga pencairan SP2D dan OM-SPAN sesuai ND-123/PB/2026 sebesar Rp1.500.000,00 berjalan lancar.';

  const issues = analyzeParagraph(text, 0);

  for (let i = 0; i < issues.length; i += 1) {
    const current = issues[i];
    assert.equal(text.slice(current.start, current.end), current.original);
    if (i > 0) {
      assert.ok(current.start >= issues[i - 1].end, 'Temuan tidak boleh saling tumpang tindih');
    }
  }

  const typoIssue = issues.find((item) => item.original === 'anggarn');
  assert.ok(typoIssue);
  assert.equal(typoIssue.category, 'TYPO');
  assert.ok(typoIssue.suggestions.includes('anggaran'));

  const phraseIssue = issues.find((item) => item.original === 'di analisa');
  assert.ok(phraseIssue);
  assert.deepEqual(phraseIssue.suggestions, ['dianalisis']);

  const wordIssue = issues.find((item) => item.original === 'tehnik');
  assert.ok(wordIssue);
  assert.deepEqual(wordIssue.suggestions, ['teknik']);

  const originals = new Set(issues.map((item) => item.original));
  for (const term of ['DIPA', 'KPPN', 'SP2D', 'OM-SPAN', 'ND', 'PB']) {
    assert.equal(originals.has(term), false, `Istilah "${term}" tidak boleh ditandai sebagai salah`);
  }
});

test('Whitelist DJPb mengenali PPA, PAPK, KBU, SKKI, MSKI, VERA, aplikasi perbendaharaan, dan enklitik', () => {
  const text =
    'Bidang PPA, PAPK, SKKI, dan KBU pada Kanwil DJPb berkoordinasi dengan Seksi MSKI serta VERA KPPN melalui MyIntress, OMSPAN, Digipay, SINTESA, HAI-DJPb, dan Nadine untuk bimtek monev SPTJM, NTPN, serta laporan LKBUN.';
  const issues = analyzeParagraph(text, 0, { checkCapitalizedWords: true });
  assert.equal(issues.length, 0, `Tidak boleh ada false positive: ${JSON.stringify(issues)}`);

  const encliticText = 'PPA-nya dan PAPK-nya telah diverifikasi oleh KBU.';
  assert.equal(analyzeParagraph(encliticText, 0, { checkCapitalizedWords: true }).length, 0);
});

test('Morfologi K-T-S-P, ketidak-...-an, bentuk terikat, reduplikasi, dan istilah Inggris modern bekerja akurat', () => {
  assert.ok(damerauLevenshtein('mengonfigurasi', 'mengonfirmasi') > 2);

  for (const word of [
    'mengonfigurasi',
    'menyosialisasikan',
    'memublikasikan',
    'menindaklanjuti',
    'ketidakhadiran',
    'nontunai',
    'subkomponen',
    'ditatausahakan',
    'perundang-undangan',
    'sebenar-benarnya',
  ]) {
    assert.equal(checkWord(word).correct, true, `Kata "${word}" wajib dikenali benar`);
  }

  const typoText =
    'Ketidakadiran pegawai dan aturan perundag-undangan serta sebenar-benar tidak berlaku.';
  const typoIssues = analyzeParagraph(typoText, 0, { checkCapitalizedWords: true });
  const byOrig = new Map(typoIssues.map((i) => [i.original, i]));

  assert.equal(byOrig.get('Ketidakadiran')?.suggestions[0], 'Ketidakhadiran');
  assert.equal(byOrig.get('perundag-undangan')?.suggestions[0], 'perundang-undangan');
  assert.equal(byOrig.get('sebenar-benar')?.suggestions[0], 'sebenar-benarnya');

  assert.equal(isEnglishWord('Cybersecurity'), true);
  assert.equal(isEnglishWord('microservices'), true);
  assert.equal(isEnglishWord('best-practice'), true);
  assert.equal(isEnglishWord('real-time'), true);
  assert.equal(isEnglishWord('anggarn'), false);
});

test('Perluasan kosakata KBBI, gelar bertitik ganda, elipsis, dan typo berulang tetap akurat', async () => {
  const titleEllipsis = analyzeParagraph(
    'Bapak Budi Santoso, S.E., M.M. dan Petugas, S.Kom. menyampaikan laporan... lalu menutup rapat.',
    0
  );
  assert.equal(titleEllipsis.length, 0);

  const nsText =
    'Kegiatan insidentil dan komersil di brangkas harus diperbaharui untuk meminimalisir kontruksi non aktif tsb.';
  const nsMap = new Map(analyzeParagraph(nsText, 0).map((i) => [i.original, i]));
  assert.deepEqual(nsMap.get('insidentil')?.suggestions, ['insidental']);
  assert.deepEqual(nsMap.get('komersil')?.suggestions, ['komersial']);
  assert.deepEqual(nsMap.get('brangkas')?.suggestions, ['brankas']);
  assert.deepEqual(nsMap.get('diperbaharui')?.suggestions, ['diperbarui']);
  assert.deepEqual(nsMap.get('meminimalisir')?.suggestions, ['meminimalkan']);
  assert.deepEqual(nsMap.get('kontruksi')?.suggestions, ['konstruksi']);
  assert.deepEqual(nsMap.get('non aktif')?.suggestions, ['nonaktif']);
  assert.deepEqual(nsMap.get('tsb')?.suggestions, ['tersebut']);

  const repeatedTypo = await scanRawText(
    'Tahap satu anggarn cair.\n\nTahap dua anggarn cair.\n\nTahap tiga anggarn cair.'
  );
  assert.equal(repeatedTypo.issues.filter((i) => i.original === 'anggarn').length, 3);

  const safeName = buildSafeDownloadName('../../etc/passwd\r\nX-Injected: 1.docx', '.docx');
  assert.ok(!safeName.includes('..') && !safeName.includes('\r') && !safeName.includes('\n'));
});

test('Validasi signature, XXE, ZIP safety, dan splitParagraphs bekerja di Uint8Array', async () => {
  const pdfSig = new TextEncoder().encode('%PDF-1.7\n');
  assert.equal(validateFileSignature(pdfSig, '.pdf'), 'pdf');
  assert.equal(validateFileSignature(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]), '.docx'), 'docx');
  assert.throws(
    () => validateFileSignature(new TextEncoder().encode('bukan pdf'), '.pdf'),
    (err) => err instanceof AppError && err.code === 'INVALID_FILE_SIGNATURE'
  );

  const xxeZip = new JSZip();
  xxeZip.file(
    'word/document.xml',
    '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>'
  );
  const xxeBytes = await xxeZip.generateAsync({ type: 'uint8array' });
  await assert.rejects(
    () => extractTextFromBuffer(xxeBytes, 'xxe.docx'),
    (err) => err instanceof AppError && err.code === 'UNSAFE_XML'
  );

  const fakeZip = { files: {} };
  for (let i = 0; i < 2005; i += 1) {
    fakeZip.files[`entry-${i}.xml`] = { _data: { uncompressedSize: 10 } };
  }
  assert.throws(
    () => validateDocxZipSafety(fakeZip),
    (err) => err instanceof AppError && err.code === 'DOCX_ZIP_TOO_MANY_ENTRIES'
  );

  const paragraphs = splitParagraphs('JUDUL DOKUMEN\nIsi paragraf pertama.\n-- 1 of 2 --\nIsi kedua.', 'pdf');
  assert.equal(paragraphs[0].text, 'JUDUL DOKUMEN');
});

test('DOCX extract, minimal diff, komentar Word asli, dan laporan DOCX berjalan 100% tanpa Buffer Node', async () => {
  const diff = computeMinimalDiff('mempengaruhi', 'memengaruhi');
  assert.equal(diff.minimalStartOffset, 3);
  assert.equal(diff.minimalEndOffset, 4);

  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
  );
  zip.file(
    'word/_rels/document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>'
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Realisasi anggarn DIPA berjalan lancar.</w:t></w:r></w:p></w:body></w:document>'
  );

  const originalDocx = await zip.generateAsync({ type: 'uint8array' });
  const report = await scanDocumentBuffer({ buffer: originalDocx, originalName: 'nota.docx' });
  const typo = report.issues.find((i) => i.original === 'anggarn');
  assert.ok(typo);

  const annotatedDocx = await annotateOriginalDocxBuffer(originalDocx, [
    {
      id: typo.id,
      paragraphIndex: 0,
      original: 'anggarn',
      category: 'TYPO',
      chosenSuggestion: 'anggaran',
      reviewNote: 'Perbaiki ejaan',
      reason: typo.reason,
      contextBefore: 'Realisasi ',
      contextAfter: ' DIPA',
      paragraphText: report.paragraphs[0].text,
    },
  ]);
  assert.ok(annotatedDocx instanceof Uint8Array);

  const outZip = await JSZip.loadAsync(annotatedDocx);
  const outDocXml = await outZip.file('word/document.xml').async('string');
  const outCommentsXml = await outZip.file('word/comments.xml').async('string');
  assert.ok(outDocXml.includes('<w:commentRangeStart w:id="0"/>'));
  assert.ok(outCommentsXml.includes('Catatan: Perbaiki ejaan'));

  const patchedDocx = await patchOriginalDocxBuffer(originalDocx, [
    {
      id: typo.id,
      paragraphIndex: 0,
      original: 'anggarn',
      replacement: 'anggaran',
      contextBefore: 'Realisasi ',
      contextAfter: ' DIPA',
      paragraphText: report.paragraphs[0].text,
    },
  ]);
  const patchedExtracted = await extractTextFromBuffer(patchedDocx, 'nota-patched.docx');
  assert.equal(patchedExtracted.paragraphs[0].text, 'Realisasi anggaran DIPA berjalan lancar.');

  const cleanDocx = await generateCleanDocxBuffer(['NOTA DINAS', 'Realisasi anggaran lancar.']);
  assert.equal(validateFileSignature(cleanDocx, '.docx'), 'docx');

  const reviewReportDocx = await generateReviewReportDocxBuffer({
    fileName: 'Teks Langsung',
    reviewAnnotations: [{ paragraphIndex: 0, original: 'anggarn', category: 'TYPO', reason: 'Typo' }],
  });
  assert.equal(validateFileSignature(reviewReportDocx, '.docx'), 'docx');
});

test('PDF extract dan annotateOriginalPdfBuffer menyematkan /Highlight & /Contents tanpa mengubah teks asli', async () => {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({ x: 50, y: 600, width: 120, height: 60, color: rgb(0.9, 0.9, 0.95) });
  page.drawText('Laporan anggarn DIPA.', { x: 60, y: 740, size: 12, font });
  const pdfBytes = await pdfDoc.save();

  const report = await scanDocumentBuffer({ buffer: pdfBytes, originalName: 'review.pdf' });
  const issue = report.issues.find((i) => i.original === 'anggarn');
  assert.ok(issue);
  assert.ok(Array.isArray(issue.boxes) && issue.boxes.length === 1);
  assert.ok(issue.pdfPatch);

  const annotatedPdf = await annotateOriginalPdfBuffer(pdfBytes, [
    {
      ...issue,
      chosenSuggestion: 'anggaran',
      reviewNote: 'Gunakan kata anggaran',
      paragraphText: report.paragraphs[0].text,
    },
  ]);
  assert.equal(validateFileSignature(annotatedPdf, '.pdf'), 'pdf');

  const verifyPdf = await PDFDocument.load(annotatedPdf);
  const annots = verifyPdf.getPages()[0].node.Annots();
  assert.ok(annots && annots.size() >= 1);
});

test('Keamanan XSS & Teks <...>: domSanitizer memblokir javascript:/altChunk/CSS url eksternal dan teks <Nomor Surat> tetap utuh', async () => {
  // 1. Uji validasi URL href
  assert.equal(isSafeHref('https://djpb.kemenkeu.go.id'), true);
  assert.equal(isSafeHref('mailto:info@kemenkeu.go.id'), true);
  assert.equal(isSafeHref('#bagian-1'), true);
  assert.equal(isSafeHref('javascript:alert(1)'), false);
  assert.equal(isSafeHref('  JaVaScRiPt:alert(1)'), false);
  assert.equal(isSafeHref('java\tscript:alert(1)'), false);
  assert.equal(isSafeHref('vbscript:msgbox(1)'), false);
  assert.equal(isSafeHref('data:text/html,<script>alert(1)</script>'), false);

  // 2. Uji validasi URL gambar
  assert.equal(isSafeImageUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isSafeImageUrl('blob:https://djpb.local/abc-123', 'https://djpb.local'), true);
  assert.equal(isSafeImageUrl('https://evil.example/tracker.png'), false);
  assert.equal(isSafeImageUrl('data:image/svg+xml;base64,PHN2Zz4='), false);

  // 3. Uji sanitasi CSS
  const dirtyCss =
    '@import url("https://evil.test/x.css"); .a { background: url(https://evil.test/ping.png); width: expression(alert(1)); color: #111; }';
  const cleanCss = sanitizeCssText(dirtyCss);
  assert.equal(cleanCss.includes('@import'), false);
  assert.equal(cleanCss.includes('evil.test'), false);
  assert.equal(cleanCss.includes('expression'), false);
  assert.ok(cleanCss.includes('color: #111;'));

  // 4. Uji sanitasi container DOM (mock ringan)
  let removedIframe = false;
  const attrs = new Map([
    ['href', 'javascript:alert(1)'],
    ['onclick', 'alert(2)'],
  ]);
  const mockLink = {
    tagName: 'A',
    get attributes() {
      return Array.from(attrs.entries()).map(([name, value]) => ({ name, value }));
    },
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  const mockContainer = {
    querySelectorAll(selector) {
      if (selector.includes('iframe')) {
        return [{ remove: () => { removedIframe = true; } }];
      }
      if (selector === '*') {
        return [mockLink];
      }
      return [];
    },
  };
  sanitizeDocxRenderedContainer(mockContainer);
  assert.equal(removedIframe, true);
  assert.equal(attrs.has('href'), false);
  assert.equal(attrs.has('onclick'), false);

  // 5. Pastikan teks <Nomor Surat> dan payload <script> tidak hilang saat dipindai
  const draftReport = await scanRawText(
    'Nomor: <Nomor Surat> perihal <script>alert(1)</script> untuk <Nama Pejabat>.'
  );
  assert.ok(draftReport.paragraphs[0].text.includes('<Nomor Surat>'));
  assert.ok(draftReport.paragraphs[0].text.includes('<script>alert(1)</script>'));
});

test('Guardrail Client-Side DoS: tolak ZIP bomb rasio tinggi, PDF > 100 halaman, dan batasi temuan berlebih', async () => {
  // 1. ZIP bomb rasio kompresi > 100x
  const zipBombMock = {
    files: {
      'word/document.xml': {
        _data: { uncompressedSize: 20 * 1024 * 1024, compressedSize: 50 * 1024 },
      },
    },
  };
  assert.throws(
    () => validateDocxZipSafety(zipBombMock),
    (err) => err instanceof AppError && err.code === 'DOCX_ZIP_BOMB_SUSPECTED'
  );

  // 2. ZIP > 50 MB dekompresi
  const hugeZipMock = {
    files: {
      'word/document.xml': {
        _data: { uncompressedSize: 55 * 1024 * 1024, compressedSize: 20 * 1024 * 1024 },
      },
    },
  };
  assert.throws(
    () => validateDocxZipSafety(hugeZipMock),
    (err) => err instanceof AppError && err.code === 'DOCX_ZIP_TOO_LARGE'
  );

  // 3. PDF > 100 halaman ditolak sejak awal
  const bigPdf = await PDFDocument.create();
  for (let i = 0; i < 101; i += 1) {
    bigPdf.addPage([200, 200]);
  }
  const bigPdfBytes = await bigPdf.save();
  await assert.rejects(
    () => extractTextFromBuffer(bigPdfBytes, 'raksasa.pdf'),
    (err) => err instanceof AppError && err.code === 'PDF_TOO_MANY_PAGES'
  );

  // 4. Teks dengan ribuan kata tidak baku dibatasi aman di MAX_ISSUES (3.000) tanpa hang
  const manyErrors = Array.from({ length: 3200 }, () => 'tehnik').join(' ');
  const bigTextReport = await scanRawText(manyErrors);
  assert.equal(bigTextReport.issues.length, 3000);
  assert.equal(bigTextReport.meta.issuesTruncated, true);
});
