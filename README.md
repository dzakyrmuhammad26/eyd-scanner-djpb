# Pemindai Typo & Kesesuaian EYD Dokumen — DJPb (v2)

Aplikasi web berarsitektur **decoupled** (Frontend & Backend terpisah) untuk memindai dokumen dinas `.docx` dan `.pdf` berbasis teks digital, meninjau perbaikan langsung pada lembar dokumen (1 kolom + *Inline Popover*), mendukung **Undo/Redo**, serta **mengunduh kembali dokumen `.docx` hasil perbaikan**.

---

## 1. Arsitektur Decoupled & Alur Kerja v2

```text
+--------------------------------------+          HTTP / JSON & Binary         +----------------------------------------+
|  client/ (React + Vite + DaisyUI 5)  |  <--------------------------------->  |  server/ (Node.js + Express REST API)  |
|  Port default: 5173                  |    POST /api/scan/file (multipart)    |  Port default: 4000                    |
|                                      |    POST /api/scan/text (JSON)         |                                        |
|  - EditorToolbar (Undo/Redo, Unduh)  |    POST /api/export/docx (.docx)      |  - Validasi magic bytes & ukuran file  |
|  - DocumentSheet (1 kolom fokus)     |    GET  /api/health                   |  - Ekstraksi cerdas DOCX & baris PDF   |
|  - IssuePopover (klik garis bawah)   |    GET  /api/dictionaries/summary     |  - Mesin 3 Lapisan + anti-false-pos    |
|                                      |                                       |  - Patch XML DOCX asli / Generate DOCX |
+--------------------------------------+                                       +----------------------------------------+
```

### Fitur Utama v2.2 (Mode Review & Anotasi Murni — Zero-Format-Risk)
1. **Human-in-the-Loop (Mode Review):** Aplikasi hanya menandai kata/tanda baca yang berpotensi bermasalah; pegawai menentukan sendiri status tiap temuan (**Tandai Perlu Revisi + catatan/rekomendasi**, atau **Kata Ini Aman / Aman Semua**). Teks dokumen tidak pernah diubah paksa secara otomatis.
2. **Tampilan Asli (Visual PDF & DOCX) + Inline Popover:** Merender dokumen asli via `pdfjs-dist` (PDF) dan `docx-preview` (DOCX) dalam 1 kolom fokus; detail temuan & tombol keputusan hanya muncul saat kata bergaris bawah diklik (atau lewat navigasi *Temuan Berikutnya*).
3. **Riwayat Undo (`Ctrl+Z`) & Redo (`Ctrl+Y`):** Setiap keputusan *Perlu Revisi* atau *Aman* dapat diurungkan/diulang seketika.
4. **Unduh Hasil Review Tanpa Risiko Rusak Format (`.docx`, `.pdf`, `.txt`):**
   - **Word Ber-komentar (`.docx`):** Menyematkan **Komentar Review Microsoft Word asli** (`word/comments.xml` + `<w:commentRangeStart>/<w:commentRangeEnd>`) langsung ke file `.docx` asli tanpa mengubah satu huruf pun isi maupun formatting/kop/chart/tabel.
   - **PDF Ber-anotasi (`.pdf`):** Menyematkan anotasi **`/Highlight` + popup catatan** bawaan standar PDF di atas halaman asli tanpa menutupi atau menulis ulang piksel teks asli.
5. **Pipeline Pemeriksaan Berlapis (L1–L7) & Keamanan Arsip:**
   - **Keamanan ZIP/XML:** Validasi *magic bytes*, batas ukuran & jumlah entri ZIP (anti *ZIP bomb*), proteksi XXE (`<!DOCTYPE`/`<!ENTITY`), serta *skip* otomatis teks tersembunyi (`<w:vanish/>`) dan *complex field* (`<w:fldChar>`).
   - **Anti-False-Positive:** Mengecualikan kata berformat *italic*/monospace (L1), email/URL/nomor surat/CamelCase, penanda nama diri (`Bapak`, `Dr.`, `Jl.`, `PT`, dll. — L5), deteksi kata bahasa Inggris non-italic sebagai info **Kata Asing (EYD V)** lewat `@cspell/dict-en_us` (L6), serta konsistensi istilah dokumen `freq >= 3` (L7).

---

## 2. Kontrak API Backend

- `GET /api/health` — Cek status server backend.
- `GET /api/dictionaries/summary` — Ringkasan jumlah entri kamus Indonesia & whitelist DJPb.
- `POST /api/scan/file` — `multipart/form-data` (`document`, opsional `checkCapitalizedWords`).
- `POST /api/scan/text` — `application/json` (`{ "text": "...", "checkCapitalizedWords": false }`).
- `POST /api/export/docx` — Mengembalikan biner `.docx` hasil perbaikan (`multipart/form-data` bila mem-patch `.docx` asli, atau `application/json` untuk men-generate `.docx` baru).

---

## 3. Cara Menjalankan (2 Terminal Terpisah)

1. **Terminal 1 (Backend):** masuk ke `djpb-eyd-scanner/server`, jalankan `npm run dev` (aktif di `http://localhost:4000`).
2. **Terminal 2 (Frontend):** masuk ke `djpb-eyd-scanner/client`, jalankan `npm run dev` (buka URL Vite yang muncul, umumnya `http://localhost:5173`).
