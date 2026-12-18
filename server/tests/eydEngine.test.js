import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import app from '../src/app.js';
import { analyzeParagraph } from '../src/services/eydEngine.service.js';
import {
  annotateOriginalDocxBuffer,
  annotateOriginalPdfBuffer,
  computeMinimalDiff,
  generateCleanDocxBuffer,
  generateReviewReportDocxBuffer,
  patchOriginalDocxBuffer,
  patchOriginalPdfBuffer,
} from '../src/services/exporter.service.js';
import {
  extractTextFromBuffer,
  splitParagraphs,
  validateDocxZipSafety,
  validateFileSignature,
} from '../src/services/extractor.service.js';
import { scanDocumentBuffer, scanRawText } from '../src/services/scan.service.js';
import {
  checkWord,
  damerauLevenshtein,
  initSpellchecker,
  isEnglishWord,
} from '../src/services/spellchecker.service.js';
import { AppError } from '../src/utils/appError.js';
import { buildSafeDownloadName } from '../src/utils/request.utils.js';

test('analyzeParagraph mendeteksi typo, kata tidak baku, dan EYD tanda baca tanpa menandai istilah DJPb', () => {
  initSpellchecker();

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
  assert.ok(typoIssue, 'Typo "anggarn" harus terdeteksi');
  assert.equal(typoIssue.category, 'TYPO');
  assert.ok(typoIssue.suggestions.includes('anggaran'));

  const phraseIssue = issues.find((item) => item.original === 'di analisa');
  assert.ok(phraseIssue, 'Frasa "di analisa" harus terdeteksi');
  assert.equal(phraseIssue.category, 'KATA_BAKU');
  assert.deepEqual(phraseIssue.suggestions, ['dianalisis']);

  const wordIssue = issues.find((item) => item.original === 'tehnik');
  assert.ok(wordIssue, 'Kata tidak baku "tehnik" harus terdeteksi');
  assert.equal(wordIssue.category, 'KATA_BAKU');
  assert.deepEqual(wordIssue.suggestions, ['teknik']);

  const punctIssues = issues.filter((item) => item.category === 'EYD_TANDA_BACA');
  assert.ok(punctIssues.length >= 1, 'Kesalahan spasi tanda baca " ,sehingga" harus terdeteksi');

  const originals = new Set(issues.map((item) => item.original));
  for (const term of ['DIPA', 'KPPN', 'SP2D', 'OM-SPAN', 'ND', 'PB']) {
    assert.equal(originals.has(term), false, `Istilah "${term}" tidak boleh ditandai sebagai salah`);
  }
});

test('analyzeParagraph mengecualikan email, CamelCase, dan Proper Nouns (nama jalan/kampus) secara default', () => {
  initSpellchecker();

  const cvSample =
    'JL Mayor Salim Batubara | raihanmuhammaddzaky623@gmail.com | Lulusan Universitas Multi Data Palembang di GlowframeStudio mengerjakan website freelance.';

  const issues = analyzeParagraph(cvSample, 0);
  const flaggedWords = new Set(issues.map((item) => item.original));

  for (const safeToken of [
    'com',
    'gmail',
    'Batubara',
    'Salim',
    'Multi',
    'Palembang',
    'GlowframeStudio',
    'website',
    'freelance',
  ]) {
    assert.equal(
      flaggedWords.has(safeToken),
      false,
      `"${safeToken}" tidak boleh ditandai sebagai typo palsu`
    );
  }
});

test('analyzeParagraph menjaga kata berimbuhan baku, peluluhan K-T-S-P (mengonfigurasi), bentuk terikat (multi-gedung), dan menolak saran beda makna', () => {
  initSpellchecker();

  // Pastikan jarak edit "mengonfigurasi" vs "mengonfirmasi" > 2 sehingga mustahil disarankan
  assert.ok(damerauLevenshtein('mengonfigurasi', 'mengonfirmasi') > 2);

  for (const validDerivedWord of [
    'mengonfigurasi',
    'mengonfigurasikan',
    'mengoordinasikan',
    'mengalkulasi',
    'menyosialisasikan',
    'menyimulasikan',
    'memublikasikan',
    'menindaklanjuti',
  ]) {
    assert.equal(
      checkWord(validDerivedWord).correct,
      true,
      `Kata baku berpeluluhan K-T-S-P "${validDerivedWord}" wajib dikenali benar`
    );
  }

  const text =
    'Dana tersebut sudah dianggarkan untuk anggarannya dan mengonfigurasi jaringan multi-gedung enterprise s.d. selesai. kegiatan dimulai.';
  const issues = analyzeParagraph(text, 0);

  const originals = issues.map((i) => i.original);
  assert.equal(originals.includes('dianggarkan'), false);
  assert.equal(originals.includes('anggarannya'), false);
  assert.equal(originals.includes('mengonfigurasi'), false);
  assert.equal(originals.includes('multi'), false);
  assert.equal(originals.includes('enterprise'), false);

  const capIssue = issues.find(
    (item) => item.category === 'EYD_TANDA_BACA' && item.rule === 'Huruf Kapital Awal Kalimat'
  );
  assert.ok(capIssue);
  assert.equal(capIssue.original, 'k');
  assert.deepEqual(capIssue.suggestions, ['K']);
});

test('extractTextFromBuffer & generateCleanDocxBuffer menjaga alignment center, bold inline, indentasi sub-list, dan font serif', async () => {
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
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="Times New Roman"/><w:b/></w:rPr><w:t>Judul Tengah</w:t></w:r></w:p>' +
      '<w:p><w:pPr><w:ilvl w:val="1"/></w:pPr><w:r><w:t>a. Menggunakan </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Cisco Packet Tracer</w:t></w:r></w:p>' +
      '</w:body></w:document>'
  );

  const sampleDocx = await zip.generateAsync({ type: 'nodebuffer' });
  const extracted = await extractTextFromBuffer(sampleDocx, 'contoh.docx');

  assert.equal(extracted.paragraphs.length, 2);
  assert.equal(extracted.paragraphs[0].style.align, 'center');
  assert.equal(extracted.paragraphs[0].style.fontFamily, 'serif');
  assert.equal(extracted.paragraphs[0].marks[0].bold, true);

  assert.equal(extracted.paragraphs[1].style.indentLevel, 1);
  assert.equal(extracted.paragraphs[1].style.listMarker, 'a.');
  assert.equal(extracted.paragraphs[1].marks.length, 1);
  assert.equal(
    extracted.paragraphs[1].text.slice(
      extracted.paragraphs[1].marks[0].start,
      extracted.paragraphs[1].marks[0].end
    ),
    'Cisco Packet Tracer'
  );

  // Pastikan ekspor ulang dari rich paragraphs menghasilkan XML DOCX dengan center & bold terjaga
  const exported = await generateCleanDocxBuffer(extracted.paragraphs);
  const exportedZip = await JSZip.loadAsync(exported);
  const exportedXml = await exportedZip.file('word/document.xml').async('string');
  assert.ok(exportedXml.includes('center'));
  assert.ok(exportedXml.includes('Times New Roman'));
  assert.ok(exportedXml.includes('Cisco Packet Tracer'));
});

test('splitParagraphs pada PDF memisahkan heading huruf besar, baris kontak, dan isi tanpa marker halaman', () => {
  const rawPdf = [
    'MUHAMMAD DZAKY RAIHAN',
    'JL Mayor Salim Batubara | user@gmail.com | 0812345678',
    'Lulusan S1 Informatika yang antusias di dunia teknologi',
    'dan berpengalaman membangun sistem web.',
    '-- 1 of 2 --',
    'PENGALAMAN KERJA',
    'Mengerjakan aplikasi pemindai dokumen untuk instansi.',
  ].join('\n');

  const paragraphs = splitParagraphs(rawPdf, 'pdf');

  assert.equal(paragraphs.length, 5);
  assert.equal(paragraphs[0].text, 'MUHAMMAD DZAKY RAIHAN');
  assert.ok(paragraphs[1].text.includes('user@gmail.com'));
  assert.ok(paragraphs[2].text.startsWith('Lulusan S1 Informatika'));
  assert.equal(paragraphs[3].text, 'PENGALAMAN KERJA');
  assert.ok(paragraphs[4].text.startsWith('Mengerjakan aplikasi'));
});

test('validateFileSignature menolak signature palsu dan menerima magic bytes valid', () => {
  assert.equal(validateFileSignature(Buffer.from('%PDF-1.7\n'), '.pdf'), 'pdf');
  assert.equal(validateFileSignature(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x00]), '.docx'), 'docx');

  assert.throws(
    () => validateFileSignature(Buffer.from('bukan pdf asli'), '.pdf'),
    (err) => err instanceof AppError && err.code === 'INVALID_FILE_SIGNATURE'
  );
});

test('generateCleanDocxBuffer & patchOriginalDocxBuffer menghasilkan file DOCX valid termasuk kata lintas run <w:t>', async () => {
  // 1. Uji generateCleanDocxBuffer
  const generated = await generateCleanDocxBuffer([
    'NOTA DINAS',
    'Realisasi anggaran DIPA tahun ini sudah dianalisis secara teknik.',
  ]);
  assert.equal(validateFileSignature(generated, '.docx'), 'docx');
  const extractedGen = await mammoth.extractRawText({ buffer: generated });
  assert.ok(extractedGen.value.includes('dianalisis secara teknik'));

  // 2. Uji patchOriginalDocxBuffer ketika kata "anggarn" terbelah di dua run <w:r><w:t>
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
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Realisasi ang</w:t></w:r><w:r><w:t>garn sudah di analisa.</w:t></w:r></w:p></w:body></w:document>'
  );

  const originalDocxBuffer = await zip.generateAsync({ type: 'nodebuffer' });

  const patchedBuffer = await patchOriginalDocxBuffer(originalDocxBuffer, [
    {
      id: 'p0-0',
      paragraphIndex: 0,
      original: 'anggarn',
      replacement: 'anggaran',
      contextBefore: 'Realisasi ',
      contextAfter: ' sudah di analisa.',
      paragraphText: 'Realisasi anggarn sudah di analisa.',
    },
    {
      id: 'p0-1',
      paragraphIndex: 0,
      original: 'di analisa',
      replacement: 'dianalisis',
      contextBefore: 'anggarn sudah ',
      contextAfter: '.',
      paragraphText: 'Realisasi anggarn sudah di analisa.',
    },
  ]);

  const extractedPatched = await mammoth.extractRawText({ buffer: patchedBuffer });
  assert.equal(extractedPatched.value.trim(), 'Realisasi anggaran sudah dianalisis.');

  // Pastikan tag formatting <w:b/> tidak hilang dari XML
  const patchedZip = await JSZip.loadAsync(patchedBuffer);
  const patchedXml = await patchedZip.file('word/document.xml').async('string');
  assert.ok(patchedXml.includes('<w:b/>'), 'Formatting asli <w:b/> harus tetap utuh');
});

test('DOCX dengan Chart & Diagram (<w:drawing> + nested <w:txbxContent><w:p> + <mc:Fallback>) tidak error dan tidak merusak chart', async () => {
  const chartDrawingXml =
    '<w:drawing><wp:anchor><a:graphic><c:chart r:id="rIdChart1"/></a:graphic>' +
    '<wps:txbx><w:txbxContent><w:p><w:r><w:t>Node Router Diagram</w:t></w:r></w:p></w:txbxContent></wps:txbx>' +
    '</wp:anchor></w:drawing>' +
    '<mc:AlternateContent><mc:Fallback><w:pict><v:textbox><w:txbxContent><w:p><w:r><w:t>Fallback</w:t></w:r></w:p></w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent>';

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
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><w:body><w:p><w:r><w:t>Berikut laporan anggarn DIPA: </w:t></w:r><w:r>${chartDrawingXml}</w:r><w:r><w:t>sudah di analisa.</w:t></w:r></w:p></w:body></w:document>`
  );

  const docxWithChart = await zip.generateAsync({ type: 'nodebuffer' });
  const report = await scanDocumentBuffer({
    buffer: docxWithChart,
    originalName: 'laporan-ber-chart.docx',
  });

  assert.equal(report.paragraphs.length, 1);
  assert.ok(report.paragraphs[0].text.includes('anggarn'), 'Paragraf induk yang memuat chart tidak boleh hilang');
  const typo = report.issues.find((i) => i.original === 'anggarn');
  assert.ok(typo, 'Typo pada paragraf ber-chart harus tetap terdeteksi');

  const patched = await patchOriginalDocxBuffer(docxWithChart, [
    {
      id: typo.id,
      paragraphIndex: 0,
      original: 'anggarn',
      replacement: 'anggaran',
      contextBefore: 'Berikut laporan ',
      contextAfter: ' DIPA:',
      paragraphText: report.paragraphs[0].text,
    },
  ]);

  const patchedZip = await JSZip.loadAsync(patched);
  const patchedXml = await patchedZip.file('word/document.xml').async('string');
  assert.ok(patchedXml.includes('anggaran'), 'Kata harus berhasil diperbaiki');
  assert.ok(patchedXml.includes('<c:chart r:id="rIdChart1"/>'), 'Tag chart asli tidak boleh rusak/hilang');
  assert.ok(patchedXml.includes('Node Router Diagram'), 'Isi diagram tidak boleh rusak/hilang');

  // Uji DOCX yang 100% hanya berisi chart/diagram tanpa teks paragraf -> tidak boleh throw 422
  const chartOnlyZip = new JSZip();
  chartOnlyZip.file('word/document.xml', `<w:document><w:body><w:p><w:r>${chartDrawingXml}</w:r></w:p></w:body></w:document>`);
  const chartOnlyBuffer = await chartOnlyZip.generateAsync({ type: 'nodebuffer' });
  const chartOnlyReport = await scanDocumentBuffer({
    buffer: chartOnlyBuffer,
    originalName: 'hanya-diagram.docx',
  });
  assert.equal(chartOnlyReport.meta.hasMinimalSelectableText, true);
  assert.equal(chartOnlyReport.issues.length, 0);
});

test('PDF dengan diagram/chart vektor tidak error, mengembalikan koordinat boxes, dan dapat di-patch in-place dengan pdf-lib', async () => {
  // 1. PDF murni berisi gambar vektor diagram tanpa teks -> tidak boleh throw error 422
  const diagramOnlyDoc = await PDFDocument.create();
  const diagPage = diagramOnlyDoc.addPage([595, 842]);
  diagPage.drawRectangle({ x: 60, y: 500, width: 140, height: 80, color: rgb(0.2, 0.4, 0.8) });
  diagPage.drawLine({ start: { x: 200, y: 540 }, end: { x: 340, y: 540 }, thickness: 2 });
  const diagramOnlyBuf = Buffer.from(await diagramOnlyDoc.save());

  const diagramReport = await scanDocumentBuffer({
    buffer: diagramOnlyBuf,
    originalName: 'topologi-diagram.pdf',
  });
  assert.equal(diagramReport.meta.hasMinimalSelectableText, true);
  assert.equal(diagramReport.issues.length, 0);

  // 2. PDF dengan chart vektor + teks bertypo -> hasilkan koordinat boxes & patch PDF asli
  const pdfWithChart = await PDFDocument.create();
  const page = pdfWithChart.addPage([595, 842]);
  const font = await pdfWithChart.embedFont(StandardFonts.TimesRoman);
  page.drawRectangle({ x: 50, y: 600, width: 200, height: 100, color: rgb(0.85, 0.9, 0.95) });
  page.drawText('Realisasi anggarn DIPA berjalan lancar.', {
    x: 50,
    y: 540,
    size: 12,
    font,
  });

  const pdfBuf = Buffer.from(await pdfWithChart.save());
  const pdfReport = await scanDocumentBuffer({
    buffer: pdfBuf,
    originalName: 'laporan-chart.pdf',
  });

  const typoIssue = pdfReport.issues.find((i) => i.original === 'anggarn');
  assert.ok(typoIssue, 'Typo di dalam PDF ber-chart harus terdeteksi');
  assert.ok(Array.isArray(typoIssue.boxes) && typoIssue.boxes.length === 1, 'Koordinat box persentase PDF wajib ada');
  assert.equal(typoIssue.boxes[0].page, 1);
  assert.ok(typoIssue.pdfPatch, 'Data pdfPatch koordinat PDF wajib tersedia');

  const patchedPdfBuf = await patchOriginalPdfBuffer(pdfBuf, [
    {
      id: typoIssue.id,
      original: 'anggarn',
      replacement: 'anggaran',
      pdfPatch: typoIssue.pdfPatch,
    },
  ]);
  assert.equal(validateFileSignature(patchedPdfBuf, '.pdf'), 'pdf');

  // 3. Uji regresi Heading Bold 18pt ("Projek Akhir Mata Kuliah") -> menjaga ukuran 18pt, bold, dan spasi setelah kata "Proyek Akhir"
  const headingDoc = await PDFDocument.create();
  const hPage = headingDoc.addPage([595, 842]);
  const boldFont = await headingDoc.embedFont(StandardFonts.TimesRomanBold);
  const bodyFont = await headingDoc.embedFont(StandardFonts.TimesRoman);

  const headingStr = 'Projek Akhir Mata Kuliah';
  const headingWidth = boldFont.widthOfTextAtSize(headingStr, 18);
  hPage.drawText(headingStr, {
    x: (595 - headingWidth) / 2,
    y: 760,
    size: 18,
    font: boldFont,
  });
  hPage.drawText('1. Kegiatan dilaksanakan secara berkelompok oleh seluruh mahasiswa pada semester ini.', {
    x: 60,
    y: 700,
    size: 11,
    font: bodyFont,
  });

  const headingPdfBuf = Buffer.from(await headingDoc.save());
  const headingReport = await scanDocumentBuffer({
    buffer: headingPdfBuf,
    originalName: 'heading-bold.pdf',
  });

  const projekIssue = headingReport.issues.find((i) => i.original === 'Projek');
  assert.ok(projekIssue, 'Kata tidak baku "Projek" pada heading harus terdeteksi');
  assert.equal(projekIssue.pdfPatch.bold, true, 'Heading harus terdeteksi bold');
  assert.ok(projekIssue.pdfPatch.fontSize >= 17, `Ukuran font heading harus ~18pt, dapat ${projekIssue.pdfPatch.fontSize}`);

  const patchedHeadingPdf = await patchOriginalPdfBuffer(headingPdfBuf, [
    {
      id: projekIssue.id,
      original: 'Projek',
      replacement: 'Proyek',
      pdfPatch: projekIssue.pdfPatch,
    },
  ]);

  const verifyDoc = await pdfjs.getDocument({
    data: new Uint8Array(patchedHeadingPdf),
    verbosity: 0,
  }).promise;
  try {
    const verifyPage = await verifyDoc.getPage(1);
    await verifyPage.getOperatorList().catch(() => {});
    const tc = await verifyPage.getTextContent();
    const proyekItem = (tc.items || []).find((it) => it.str === 'Proyek');
    assert.ok(proyekItem, 'Kata pengganti "Proyek" harus tergambar di PDF hasil ekspor');

    const fontInfo = verifyPage.commonObjs.has(proyekItem.fontName)
      ? verifyPage.commonObjs.get(proyekItem.fontName)
      : null;
    assert.equal(fontInfo?.bold, true, 'Kata "Proyek" di PDF hasil ekspor wajib tetap Bold');

    const proyekFontSize = Math.hypot(proyekItem.transform[0], proyekItem.transform[1]);
    assert.ok(proyekFontSize >= 12, `Ukuran font pengganti harus proporsional (${proyekFontSize})`);
    assert.ok(
      proyekItem.width <= projekIssue.pdfPatch.pdfWidth + 1.5,
      `Lebar kata "Proyek" (${proyekItem.width}) tidak boleh menabrak spasi menuju "Akhir" (slot ${projekIssue.pdfPatch.pdfWidth})`
    );
    verifyPage.cleanup();
  } finally {
    await verifyDoc.destroy();
  }
});

test('Integration HTTP: endpoint health, scan text, validasi file, dan export DOCX berjalan sesuai kontrak', async () => {
  initSpellchecker();

  const server = await new Promise((resolve) => {
    const instance = app.listen(0, () => resolve(instance));
  });

  try {
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}/api`;

    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);

    const scanTextRes = await fetch(`${baseUrl}/scan/text`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Laporan anggarn DIPA dimana sudah di analisa.' }),
    });
    assert.equal(scanTextRes.status, 200);
    const scanTextBody = await scanTextRes.json();
    assert.equal(scanTextBody.success, true);

    const exportRes = await fetch(`${baseUrl}/export/docx`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName: 'nota-dinas.pdf',
        paragraphs: ['Laporan anggaran DIPA di mana sudah dianalisis.'],
        acceptedChanges: [],
      }),
    });
    assert.equal(exportRes.status, 200);
    assert.ok(
      exportRes.headers
        .get('content-type')
        ?.includes('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    );
    const arrayBuf = await exportRes.arrayBuffer();
    const exportedBuffer = Buffer.from(arrayBuf);
    assert.equal(validateFileSignature(exportedBuffer, '.docx'), 'docx');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('Golden Test Lampiran D: minimal diff XML menjaga 3 run Bold/Italic/Normal tetap 100% utuh', async () => {
  // 1. Uji unit computeMinimalDiff (hapus 1 huruf & sisip 1 spasi)
  const delDiff = computeMinimalDiff('mempengaruhi', 'memengaruhi');
  assert.equal(delDiff.prefixLen, 3);
  assert.equal(delDiff.suffixLen, 8);
  assert.equal(delDiff.minimalStartOffset, 3);
  assert.equal(delDiff.minimalEndOffset, 4);
  assert.equal(delDiff.insertedText, '');

  const insDiff = computeMinimalDiff('dimana', 'di mana');
  assert.equal(insDiff.prefixLen, 2);
  assert.equal(insDiff.suffixLen, 4);
  assert.equal(insDiff.minimalStartOffset, 2);
  assert.equal(insDiff.minimalEndOffset, 2);
  assert.equal(insDiff.insertedText, ' ');

  // 2. Uji Golden Test DOCX 3 run: Bold("Kami mem") + Italic("pengaruh") + Normal("i hasil dimana.")
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>' +
      '<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Kami mem</w:t></w:r>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:t>pengaruh</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve">i hasil dimana.</w:t></w:r>' +
      '</w:p></w:body></w:document>'
  );
  const docxBuf = await zip.generateAsync({ type: 'nodebuffer' });

  const patchedBuf = await patchOriginalDocxBuffer(docxBuf, [
    {
      id: 'golden-1',
      paragraphIndex: 0,
      original: 'mempengaruhi',
      replacement: 'memengaruhi',
      contextBefore: 'Kami ',
      contextAfter: ' hasil',
      paragraphText: 'Kami mempengaruhi hasil dimana.',
    },
    {
      id: 'golden-2',
      paragraphIndex: 0,
      original: 'dimana',
      replacement: 'di mana',
      contextBefore: 'hasil ',
      contextAfter: '.',
      paragraphText: 'Kami mempengaruhi hasil dimana.',
    },
  ]);

  const patchedZip = await JSZip.loadAsync(patchedBuf);
  const patchedXml = await patchedZip.file('word/document.xml').async('string');

  // Run 1 Bold TIDAK tersentuh sama sekali
  assert.ok(
    patchedXml.includes('<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Kami mem</w:t></w:r>'),
    `Run 1 Bold harus tetap persis "Kami mem", hasil XML: ${patchedXml}`
  );
  // Run 2 Italic hanya kehilangan huruf 'p' -> "engaruh"
  assert.ok(
    patchedXml.includes('<w:r><w:rPr><w:i/></w:rPr><w:t xml:space="preserve">engaruh</w:t></w:r>'),
    `Run 2 Italic harus menjadi "engaruh" dengan <w:i/> utuh, hasil XML: ${patchedXml}`
  );
  // Run 3 Normal hanya menyisipkan 1 spasi pada "dimana" -> "di mana"
  assert.ok(
    patchedXml.includes('<w:r><w:t xml:space="preserve">i hasil di mana.</w:t></w:r>'),
    `Run 3 Normal harus menjadi "i hasil di mana.", hasil XML: ${patchedXml}`
  );
});

test('Keamanan & Ekstraksi DOCX: skip <w:vanish/>, complex field <w:fldChar>, tolak XXE dan ZIP > 2000 entri', async () => {
  // 1. Uji skip <w:vanish/> dan <w:fldChar>
  const zip = new JSZip();
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>' +
      '<w:r><w:t xml:space="preserve">Laporan </w:t></w:r>' +
      '<w:r><w:rPr><w:vanish/></w:rPr><w:t>tersembunyii</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText> PAGE </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:t>fildtypo</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '<w:r><w:t>resmi.</w:t></w:r>' +
      '</w:p></w:body></w:document>'
  );
  const buf = await zip.generateAsync({ type: 'nodebuffer' });
  const extracted = await extractTextFromBuffer(buf, 'vanish-field.docx');
  assert.equal(extracted.paragraphs[0].text, 'Laporan resmi.');

  // 2. Uji tolak XXE (<!DOCTYPE ... <!ENTITY)
  const xxeZip = new JSZip();
  xxeZip.file(
    'word/document.xml',
    '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document><w:body><w:p><w:r><w:t>&xxe;</w:t></w:r></w:p></w:body></w:document>'
  );
  const xxeBuf = await xxeZip.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(
    () => extractTextFromBuffer(xxeBuf, 'xxe.docx'),
    (err) => err instanceof AppError && err.code === 'UNSAFE_XML'
  );

  // 3. Uji tolak ZIP dengan > 2000 entri
  const fakeZip = { files: {} };
  for (let i = 0; i < 2005; i += 1) {
    fakeZip.files[`entry-${i}.xml`] = { _data: { uncompressedSize: 10 } };
  }
  assert.throws(
    () => validateDocxZipSafety(fakeZip),
    (err) => err instanceof AppError && err.code === 'DOCX_ZIP_TOO_MANY_ENTRIES'
  );
});

test('Pipeline L1/L5/L6/L7: skip italic/monospace, penanda nama diri, kata Inggris KATA_ASING, dan docFreq >= 3', async () => {
  initSpellchecker();
  assert.equal(isEnglishWord('framework'), true);
  assert.equal(isEnglishWord('deployment'), true);
  assert.equal(isEnglishWord('anggarn'), false);

  // L1: DOCX dengan kata Inggris dicetak miring (via direct <w:i/> dan via styles.xml) & monospace -> TIDAK ditandai!
  const zip = new JSZip();
  zip.file(
    'word/styles.xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="character" w:styleId="ForeignItalic"><w:rPr><w:i/></w:rPr></w:style>' +
      '</w:styles>'
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p>' +
      '<w:r><w:t xml:space="preserve">Aplikasi memakai </w:t></w:r>' +
      '<w:r><w:rPr><w:i/></w:rPr><w:t>framework</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> dan </w:t></w:r>' +
      '<w:r><w:rPr><w:rStyle w:val="ForeignItalic"/></w:rPr><w:t>deployment</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> serta fungsi </w:t></w:r>' +
      '<w:r><w:rPr><w:rFonts w:ascii="Consolas"/></w:rPr><w:t>xyzcodefoo</w:t></w:r>' +
      '<w:r><w:t xml:space="preserve"> namun kata benchmark belum miring.</w:t></w:r>' +
      '</w:p></w:body></w:document>'
  );
  const docxBuf = await zip.generateAsync({ type: 'nodebuffer' });
  const docxReport = await scanDocumentBuffer({ buffer: docxBuf, originalName: 'eyd-l1-l6.docx' });

  const originals = docxReport.issues.map((i) => i.original);
  assert.ok(!originals.includes('framework'), 'Kata Inggris yang sudah <w:i/> tidak boleh ditandai');
  assert.ok(!originals.includes('deployment'), 'Kata Inggris italic via styles.xml tidak boleh ditandai');
  assert.ok(!originals.includes('xyzcodefoo'), 'Kode berfont monospace (Consolas) tidak boleh ditandai');

  const benchmarkIssue = docxReport.issues.find((i) => i.original === 'benchmark');
  assert.ok(benchmarkIssue, 'Kata Inggris non-italic "benchmark" harus terdeteksi sebagai KATA_ASING');
  assert.equal(benchmarkIssue.category, 'KATA_ASING');
  assert.equal(benchmarkIssue.severity, 'info');
  assert.equal(docxReport.summary.byCategory.KATA_ASING, 1);

  // L6 toggle off (showForeignInfo: false) -> kata Inggris tidak muncul sebagai KATA_ASING maupun TYPO
  const hiddenForeign = scanRawText('Tim sedang menyiapkan benchmark dan framework baru.', {
    showForeignInfo: false,
  });
  assert.equal(hiddenForeign.issues.length, 0);

  // L5: Penanda nama diri (Bapak, Dr., Jl., PT) & L7: konsistensi istilah (docFreq >= 3)
  const textReport = scanRawText(
    'Surat ditujukan kepada Bapak budi dan Dr. Siska di Jl. Sudirman melalui PT Maju.\n\n' +
      'Sistem xqwertya telah diterapkan di kantor pusat. Pengujian xqwertya berjalan lancar dan modul xqwertya siap digunakan.\n\n' +
      'Namun kata anggarn hanya muncul sekali sehingga tetap dianggap typo.'
  );
  const flaggedWords = textReport.issues.map((i) => i.original);
  assert.ok(!flaggedWords.includes('budi'), 'Nama setelah "Bapak" harus dilewati (L5)');
  assert.ok(!flaggedWords.includes('Siska'), 'Nama setelah "Dr." harus dilewati (L5)');
  assert.ok(!flaggedWords.includes('Sudirman'), 'Nama setelah "Jl." harus dilewati (L5)');
  assert.ok(!flaggedWords.includes('Maju'), 'Nama setelah "PT" harus dilewati (L5)');
  assert.ok(!flaggedWords.includes('xqwertya'), 'Istilah konsisten muncul >= 3 kali harus dilewati (L7)');
  assert.ok(flaggedWords.includes('anggarn'), 'Typo satu kali ("anggarn") harus tetap tertangkap');
});

test('Mode Review: annotateOriginalDocxBuffer menyematkan komentar Word asli tanpa mengubah satu huruf pun isi dokumen', async () => {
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

  const originalDocx = await zip.generateAsync({ type: 'nodebuffer' });
  const annotatedDocx = await annotateOriginalDocxBuffer(originalDocx, [
    {
      id: 'rev-1',
      paragraphIndex: 0,
      original: 'anggarn',
      category: 'TYPO',
      chosenSuggestion: 'anggaran',
      reviewNote: 'Perbaiki ejaan sebelum dicetak',
      reason: 'Kata "anggarn" tidak ditemukan di kamus.',
      contextBefore: 'Realisasi ',
      contextAfter: ' DIPA berjalan',
      paragraphText: 'Realisasi anggarn DIPA berjalan lancar.',
    },
  ]);

  // 1. Teks asli 100% utuh (tidak diubah paksa!)
  const extracted = await mammoth.extractRawText({ buffer: annotatedDocx });
  assert.equal(extracted.value.trim(), 'Realisasi anggarn DIPA berjalan lancar.');

  // 2. Komentar OOXML + relasi + Content_Types lengkap dan formatting <w:b/> tetap ada
  const outZip = await JSZip.loadAsync(annotatedDocx);
  const outDocXml = await outZip.file('word/document.xml').async('string');
  const outCommentsXml = await outZip.file('word/comments.xml').async('string');
  const outCtXml = await outZip.file('[Content_Types].xml').async('string');
  const outRelsXml = await outZip.file('word/_rels/document.xml.rels').async('string');

  assert.ok(outDocXml.includes('<w:commentRangeStart w:id="0"/>'));
  assert.ok(outDocXml.includes('<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>'));
  assert.ok(outDocXml.includes('<w:b/>'));
  assert.ok(outCommentsXml.includes('Catatan: Perbaiki ejaan sebelum dicetak'));
  assert.ok(outCtXml.includes('/word/comments.xml'));
  assert.ok(outRelsXml.includes('relationships/comments'));
});

test('Mode Review: annotateOriginalPdfBuffer menyematkan Highlight & Notes asli tanpa menimpa teks PDF + laporan DOCX', async () => {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595, 842]);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  page.drawText('Laporan anggarn DIPA.', { x: 60, y: 740, size: 12, font });
  const pdfBuf = Buffer.from(await pdfDoc.save());

  const report = await scanDocumentBuffer({ buffer: pdfBuf, originalName: 'review.pdf' });
  const issue = report.issues.find((i) => i.original === 'anggarn');
  assert.ok(issue);

  const annotatedPdfBuf = await annotateOriginalPdfBuffer(pdfBuf, [
    {
      ...issue,
      chosenSuggestion: 'anggaran',
      reviewNote: 'Gunakan kata anggaran',
      paragraphText: report.paragraphs[0].text,
    },
  ]);

  // Pastikan PDF masih valid dan memiliki /Annots Highlight di halaman 1 tanpa mengubah teks asli
  const verifyPdf = await PDFDocument.load(annotatedPdfBuf);
  const annots = verifyPdf.getPages()[0].node.Annots();
  assert.ok(annots && annots.size() >= 1, 'Halaman PDF wajib memiliki minimal 1 objek /Annot Highlight');

  const verifyJs = await pdfjs.getDocument({ data: new Uint8Array(annotatedPdfBuf), verbosity: 0 }).promise;
  try {
    const p1 = await verifyJs.getPage(1);
    const tc = await p1.getTextContent();
    const joined = (tc.items || []).map((it) => it.str).join('');
    assert.equal(joined, 'Laporan anggarn DIPA.');
    p1.cleanup();
  } finally {
    await verifyJs.destroy();
  }

  // Laporan DOCX dari teks langsung juga valid
  const summaryDocx = await generateReviewReportDocxBuffer({
    fileName: 'Teks Langsung',
    reviewAnnotations: [
      {
        paragraphIndex: 0,
        original: 'anggarn',
        category: 'TYPO',
        chosenSuggestion: 'anggaran',
        reason: 'Typo ejaan',
      },
    ],
  });
  assert.equal(validateFileSignature(summaryDocx, '.docx'), 'docx');
});

test('Regresi Morfologi: "menembui", "Kerana", dan "dijalan" terdeteksi sementara nama setelah "pak" dilewati', () => {
  initSpellchecker();

  const text = 'Perjalanan dinas pak suwoto menembui berbagai masalah. Kerana dia macet dijalan';
  const issues = analyzeParagraph(text, 0);
  const byOriginal = new Map(issues.map((i) => [i.original, i]));

  assert.equal(byOriginal.has('suwoto'), false, 'Nama setelah penanda "pak" harus dilewati');

  assert.ok(byOriginal.has('menembui'), '"menembui" wajib terdeteksi sebagai typo');
  assert.equal(byOriginal.get('menembui').suggestions[0], 'menemui');

  assert.ok(byOriginal.has('Kerana'), '"Kerana" wajib terdeteksi');
  assert.deepEqual(byOriginal.get('Kerana').suggestions, ['Karena']);

  assert.ok(byOriginal.has('dijalan'), '"dijalan" wajib terdeteksi sebagai tidak baku');
  assert.deepEqual(byOriginal.get('dijalan').suggestions, ['di jalan']);

  // K-T-S-P tak luluh (mempakai, mempublikasi, mengkorupsi) wajib tertangkap,
  // sedangkan klaster konsonan (mengkritik, memproses, mentransformasi) tetap sah.
  const ktspIssues = analyzeParagraph(
    'Petugas mempakai aturan lama dan mempublikasi data serta mengkorupsi waktu, padahal pimpinan mengkritik, memproses, dan mentransformasi layanan.',
    0
  );
  const ktspWords = new Set(ktspIssues.map((i) => i.original));
  assert.ok(ktspWords.has('mempakai'));
  assert.ok(ktspWords.has('mempublikasi'));
  assert.ok(ktspWords.has('mengkorupsi'));
  assert.equal(ktspWords.has('mengkritik'), false);
  assert.equal(ktspWords.has('memproses'), false);
  assert.equal(ktspWords.has('mentransformasi'), false);
});

test('Whitelist DJPb mengenali istilah PPA, PAPK, KBU, SKKI, MSKI, VERA, aplikasi & istilah perbendaharaan', () => {
  initSpellchecker();

  const text =
    'Bidang PPA, PAPK, SKKI, dan KBU pada Kanwil DJPb berkoordinasi dengan Seksi MSKI serta VERA KPPN melalui MyIntress, OMSPAN, Digipay, SINTESA, HAI-DJPb, dan Nadine untuk bimtek monev SPTJM, NTPN, serta laporan LKBUN.';
  const issues = analyzeParagraph(text, 0, { checkCapitalizedWords: true });
  assert.equal(issues.length, 0, `Tidak boleh ada false positive pada istilah DJPb: ${JSON.stringify(issues)}`);

  const encliticText = 'PPA-nya dan PAPK-nya telah diverifikasi oleh KBU.';
  const encliticIssues = analyzeParagraph(encliticText, 0, { checkCapitalizedWords: true });
  assert.equal(encliticIssues.length, 0);
});

test('Morfologi ketidak-...-an, bentuk terikat serangkai (nontunai, subkomponen), dan gabungan berimbuhan (ditatausahakan)', () => {
  initSpellchecker();

  const text =
    'Ketidakhadiran pegawai maupun ketidakhadirannya tidak menghambat ketidaksesuaian, ketidakpastian, dan ketidakberkelanjutan; transaksi nontunai pada subkomponen serta subkegiatan antarsatker tetap ditatausahakan secara seoptimal mungkin.';
  const issues = analyzeParagraph(text, 0, { checkCapitalizedWords: true });
  assert.equal(issues.length, 0, `Tidak boleh ada false positive pada kata baku: ${JSON.stringify(issues)}`);

  const typoText = 'Ketidakadiran pegawai menyebabkan tindaklanjut tertunda.';
  const typoIssues = analyzeParagraph(typoText, 0, { checkCapitalizedWords: true });
  const originals = new Set(typoIssues.map((i) => i.original));
  assert.ok(originals.has('Ketidakadiran'), 'Typo "Ketidakadiran" tetap harus terdeteksi');
  const ketidakIssue = typoIssues.find((i) => i.original === 'Ketidakadiran');
  assert.equal(ketidakIssue?.suggestions[0], 'Ketidakhadiran');
  assert.ok(originals.has('tindaklanjut'), 'Kata tidak baku "tindaklanjut" tetap harus terdeteksi');
});

test('Reduplikasi berimbuhan (Perundang-undangan, Sebenar-benarnya), istilah Inggris (Cybersecurity), dan perluasan kata tidak baku KBBI', () => {
  initSpellchecker();

  const validRedup =
    'Perundang-undangan tersebut sebenar-benarnya telah dibahas sejelas-jelasnya, dibesar-besarkan, dan saling tolong-menolong.';
  const validIssues = analyzeParagraph(validRedup, 0, { checkCapitalizedWords: true });
  assert.equal(validIssues.length, 0, `Reduplikasi baku tidak boleh ditandai: ${JSON.stringify(validIssues)}`);

  const foreignText = 'Sistem Cybersecurity, microservices, dan onboarding harus diperkuat.';
  const foreignIssues = analyzeParagraph(foreignText, 0, { checkCapitalizedWords: true });
  const byOrig = new Map(foreignIssues.map((i) => [i.original, i]));
  assert.equal(byOrig.get('Cybersecurity')?.category, 'KATA_ASING');
  assert.equal(byOrig.get('microservices')?.category, 'KATA_ASING');
  assert.equal(byOrig.get('onboarding')?.category, 'KATA_ASING');

  // Jika sudah dicetak miring (italic), istilah Inggris tidak ditandai
  const italicIssues = analyzeParagraph('Cybersecurity penting.', 0, {
    checkCapitalizedWords: true,
    marks: [{ start: 0, end: 13, italic: true, bold: false, monospace: false }],
  });
  assert.equal(italicIssues.length, 0);

  const nonstandardText =
    'Data aksesoris di brangkas harus diperbaharui dan mengkonfirmasi jadwal pasca panen non aktif tsb.';
  const nsIssues = analyzeParagraph(nonstandardText, 0);
  const nsMap = new Map(nsIssues.map((i) => [i.original, i]));
  assert.deepEqual(nsMap.get('aksesoris')?.suggestions, ['aksesori']);
  assert.deepEqual(nsMap.get('brangkas')?.suggestions, ['brankas']);
  assert.deepEqual(nsMap.get('diperbaharui')?.suggestions, ['diperbarui']);
  assert.deepEqual(nsMap.get('mengkonfirmasi')?.suggestions, ['mengonfirmasi']);
  assert.deepEqual(nsMap.get('pasca panen')?.suggestions, ['pascapanen']);
  assert.deepEqual(nsMap.get('non aktif')?.suggestions, ['nonaktif']);
  assert.deepEqual(nsMap.get('tsb')?.suggestions, ['tersebut']);

  // Typo pada reduplikasi tetap terdeteksi (termasuk bentuk tanpa akhiran wajib seperti sebenar-benar) dengan saran yang tepat
  const redupTypo = analyzeParagraph('Aturan perundag-undangan dan sebenr-benarnya serta sebenar-benar tidak berlaku.', 0);
  const redupByOrig = new Map(redupTypo.map((i) => [i.original, i]));
  assert.equal(redupByOrig.get('perundag-undangan')?.suggestions[0], 'perundang-undangan');
  assert.equal(redupByOrig.get('sebenr-benarnya')?.suggestions[0], 'sebenar-benarnya');
  assert.equal(redupByOrig.get('sebenar-benar')?.suggestions[0], 'sebenar-benarnya');

  // Gelar bertitik ganda (S.E., M.M.), elipsis (...), dan typo berulang >= 3x tetap akurat
  const titleEllipsis = analyzeParagraph(
    'Bapak Budi Santoso, S.E., M.M. menyampaikan laporan... lalu menutup rapat.',
    0
  );
  assert.equal(titleEllipsis.length, 0);

  const repeatedTypo = scanRawText(
    'Tahap satu anggarn cair.\n\nTahap dua anggarn cair.\n\nTahap tiga anggarn cair.'
  );
  assert.equal(repeatedTypo.issues.filter((i) => i.original === 'anggarn').length, 3);

  const safeName = buildSafeDownloadName('../../etc/passwd\r\nX-Injected: 1.docx', '.docx');
  assert.ok(!safeName.includes('..') && !safeName.includes('\r') && !safeName.includes('\n'));
});

test('Perluasan kosakata KBBI (insidentil, komersil, kontruksi, meminimalisir), gelar bertitik (S.Kom.), dan istilah Inggris majemuk (real-time, best-practice)', () => {
  initSpellchecker();

  const text =
    'Petugas, S.Kom. dan A.Md. menyampaikan bahwa kegiatan insidentil dan komersil perlu kontruksi baru untuk meminimalisir hambatan serta di akomodasi secara real-time sesuai best-practice.';
  const issues = analyzeParagraph(text, 0);
  const byOrig = new Map(issues.map((i) => [i.original, i]));

  assert.deepEqual(byOrig.get('insidentil')?.suggestions, ['insidental']);
  assert.deepEqual(byOrig.get('komersil')?.suggestions, ['komersial']);
  assert.deepEqual(byOrig.get('kontruksi')?.suggestions, ['konstruksi']);
  assert.deepEqual(byOrig.get('meminimalisir')?.suggestions, ['meminimalkan']);
  assert.deepEqual(byOrig.get('di akomodasi')?.suggestions, ['diakomodasi']);
  assert.equal(byOrig.get('real-time')?.category, 'KATA_ASING');
  assert.equal(byOrig.get('best-practice')?.category, 'KATA_ASING');
  assert.equal(byOrig.has('m'), false);
});
