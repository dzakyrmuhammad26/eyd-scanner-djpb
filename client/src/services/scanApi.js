const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:4000').replace(
  /\/+$/,
  ''
);

async function parseJsonResponse(response) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    if (!response.ok) {
      throw new Error(`Permintaan gagal dengan status HTTP ${response.status}.`);
    }
    throw new Error('Respons server bukan format JSON yang valid.');
  }

  if (!response.ok || payload?.success === false) {
    const message =
      payload?.error?.message || `Permintaan gagal dengan status HTTP ${response.status}.`;
    const err = new Error(message);
    err.code = payload?.error?.code || 'REQUEST_FAILED';
    err.status = response.status;
    throw err;
  }

  return payload.data;
}

export async function checkHealth() {
  try {
    const response = await fetch(`${API_BASE_URL}/api/health`);
    return await parseJsonResponse(response);
  } catch {
    throw new Error(
      `Tidak dapat terhubung ke server backend (${API_BASE_URL}). Pastikan server Express sudah berjalan.`
    );
  }
}

export async function getDictionarySummary() {
  const response = await fetch(`${API_BASE_URL}/api/dictionaries/summary`);
  return parseJsonResponse(response);
}

export async function scanDocumentFile(file, options = {}) {
  const formData = new FormData();
  formData.append('document', file);
  if (options.checkCapitalizedWords) {
    formData.append('checkCapitalizedWords', 'true');
  }
  if (options.showForeignInfo === false) {
    formData.append('showForeignInfo', 'false');
  } else {
    formData.append('showForeignInfo', 'true');
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/scan/file`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      `Koneksi ke server (${API_BASE_URL}) gagal saat mengunggah dokumen. Pastikan server backend aktif.`
    );
  }

  return parseJsonResponse(response);
}

export async function scanRawText(text, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/scan/text`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        text,
        checkCapitalizedWords: Boolean(options.checkCapitalizedWords),
        showForeignInfo: options.showForeignInfo !== false,
      }),
    });
  } catch {
    throw new Error(
      `Koneksi ke server (${API_BASE_URL}) gagal saat memindai teks. Pastikan server backend aktif.`
    );
  }

  return parseJsonResponse(response);
}

export async function exportAnnotatedPdf({ sourceFile, fileName, reviewAnnotations }) {
  if (!(sourceFile instanceof File)) {
    throw new Error('File PDF asli diperlukan untuk mengekspor PDF ber-anotasi.');
  }

  const formData = new FormData();
  formData.append('document', sourceFile);
  formData.append(
    'payload',
    JSON.stringify({
      mode: 'review',
      fileName,
      reviewAnnotations,
    })
  );

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/export/pdf`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      `Koneksi ke server (${API_BASE_URL}) gagal saat menyiapkan unduhan PDF ber-anotasi.`
    );
  }

  if (!response.ok) {
    let errMsg = `Gagal mengekspor PDF (HTTP ${response.status}).`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) errMsg = errBody.error.message;
    } catch {
      // Gunakan pesan default
    }
    throw new Error(errMsg);
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const matchName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
  const base = (fileName || 'dokumen').replace(/\.[^.]+$/, '');
  const downloadName = matchName || `${base}_beranotasi.pdf`;

  const blob = await response.blob();
  return { blob, downloadName };
}

export async function exportAnnotatedDocx({ sourceFile, fileName, reviewAnnotations }) {
  const isOriginalDocx =
    sourceFile instanceof File && sourceFile.name.toLowerCase().endsWith('.docx');

  let response;
  try {
    if (isOriginalDocx) {
      const formData = new FormData();
      formData.append('document', sourceFile);
      formData.append(
        'payload',
        JSON.stringify({
          mode: 'review',
          fileName,
          reviewAnnotations,
        })
      );
      response = await fetch(`${API_BASE_URL}/api/export/docx`, {
        method: 'POST',
        body: formData,
      });
    } else {
      response = await fetch(`${API_BASE_URL}/api/export/docx`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          mode: 'review',
          fileName,
          reviewAnnotations,
        }),
      });
    }
  } catch {
    throw new Error(
      `Koneksi ke server (${API_BASE_URL}) gagal saat menyiapkan unduhan dokumen Word.`
    );
  }

  if (!response.ok) {
    let errMsg = `Gagal mengekspor dokumen (HTTP ${response.status}).`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) errMsg = errBody.error.message;
    } catch {
      // Gunakan pesan default
    }
    throw new Error(errMsg);
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const matchName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
  const base = (fileName || 'dokumen').replace(/\.[^.]+$/, '');
  const downloadName = matchName || `${base}_hasil_review.docx`;

  const blob = await response.blob();
  return { blob, downloadName };
}

export async function exportReviewedPdf({ sourceFile, fileName, acceptedChanges }) {
  if (!(sourceFile instanceof File)) {
    throw new Error('File PDF asli diperlukan untuk mengekspor PDF.');
  }

  const formData = new FormData();
  formData.append('document', sourceFile);
  formData.append(
    'payload',
    JSON.stringify({
      fileName,
      acceptedChanges,
    })
  );

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/export/pdf`, {
      method: 'POST',
      body: formData,
    });
  } catch {
    throw new Error(
      `Koneksi ke server (${API_BASE_URL}) gagal saat menyiapkan unduhan PDF.`
    );
  }

  if (!response.ok) {
    let errMsg = `Gagal mengekspor PDF (HTTP ${response.status}).`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) errMsg = errBody.error.message;
    } catch {
      // Gunakan pesan default
    }
    throw new Error(errMsg);
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const matchName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
  const base = (fileName || 'dokumen').replace(/\.[^.]+$/, '');
  const downloadName = matchName || `${base}_diperbaiki.pdf`;

  const blob = await response.blob();
  return { blob, downloadName };
}

export async function exportReviewedDocx({
  sourceFile,
  fileName,
  reviewedParagraphs,
  acceptedChanges,
}) {
  const isOriginalDocx =
    sourceFile instanceof File && sourceFile.name.toLowerCase().endsWith('.docx');

  let response;
  try {
    if (isOriginalDocx) {
      const formData = new FormData();
      formData.append('document', sourceFile);
      formData.append(
        'payload',
        JSON.stringify({
          fileName,
          paragraphs: reviewedParagraphs,
          acceptedChanges,
        })
      );
      response = await fetch(`${API_BASE_URL}/api/export/docx`, {
        method: 'POST',
        body: formData,
      });
    } else {
      response = await fetch(`${API_BASE_URL}/api/export/docx`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fileName,
          paragraphs: reviewedParagraphs,
          acceptedChanges,
        }),
      });
    }
  } catch {
    throw new Error(
      `Koneksi ke server (${API_BASE_URL}) gagal saat menyiapkan unduhan dokumen.`
    );
  }

  if (!response.ok) {
    let errMsg = `Gagal mengekspor dokumen (HTTP ${response.status}).`;
    try {
      const errBody = await response.json();
      if (errBody?.error?.message) errMsg = errBody.error.message;
    } catch {
      // Gunakan pesan default
    }
    throw new Error(errMsg);
  }

  const disposition = response.headers.get('Content-Disposition') || '';
  const matchName = disposition.match(/filename="?([^";]+)"?/i)?.[1];
  const base = (fileName || 'dokumen').replace(/\.[^.]+$/, '');
  const downloadName = matchName || `${base}_diperbaiki.docx`;

  const blob = await response.blob();
  return { blob, downloadName };
}
