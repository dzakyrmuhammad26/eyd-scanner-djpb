# AGENTS.md — EjaanCek

Pemeriksa ejaan bahasa Indonesia untuk dokumen `.docx`. Spesifikasi lengkap ada di `docs/PRD.md`. **Baca PRD sebelum mengerjakan tugas apa pun.**

## Identitas proyek

- Monorepo npm workspaces: `apps/api` (Express), `apps/web` (React + Vite), `packages/core` (logika murni), `packages/shared` (skema zod + tipe API).
- Stack: Node.js LTS (≥ 22), TypeScript strict, ESM, Express, Vitest, Playwright, SQLite (`better-sqlite3`), `piscina`.
- Inti pemeriksaan: `nspell` + kamus hunspell-id, pipeline berlapis L0–L9, penerapan koreksi per `<w:t>` dengan diff minimal.

## Perintah

```
npm run lint          # ESLint
npm run typecheck     # tsc --noEmit di semua workspace
npm test              # Vitest (unit + integrasi)
npm run test:golden   # golden test docx
npm run eval          # precision/recall pada dataset
npm run e2e           # Playwright
npm run bench         # benchmark dokumen 100 halaman
```

## Cara kerja

1. Kerjakan **satu milestone** pada PRD §13 per sesi. Jangan lompat ke milestone berikutnya.
2. Mulai dengan rencana singkat (daftar tugas), lalu implementasikan.
3. Setelah selesai, jalankan perintah verifikasi milestone, tampilkan hasilnya, dan berhenti. Jangan klaim selesai tanpa bukti hasil perintah.
4. Satu milestone = satu cabang. Commit memakai Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
5. Keputusan arsitektur yang tidak diatur PRD dicatat sebagai ADR di `docs/decisions/NNNN-judul.md`.
6. Pada **[GERBANG KEPUTUSAN]**, jalankan eksperimen, catat angka di ADR, baru pilih jalur.

## Aturan kode

- Identifier, nama file, komentar: bahasa Inggris. Teks UI dan pesan ke pengguna: bahasa Indonesia, disimpan di `apps/web/src/locales/id.ts` atau konstanta pesan di `packages/core`.
- `packages/core` **tidak boleh** mengimpor Express atau apa pun dari `apps/*`.
- Tanpa `any` kecuali dengan komentar alasan. Validasi semua input eksternal dengan zod.
- Fungsi murni dan kecil. Satu layer pipeline = satu berkas = satu tanggung jawab.
- Setiap layer dan fungsi pengubah XML wajib punya test.

## Aturan keselamatan dokumen (jangan dilanggar)

- Penggantian teks **hanya** pada isi `<w:t>`. Jangan pernah mengubah `<w:rPr>`, `<w:pPr>`, atribut, atau elemen saudara.
- Jangan menimpa teks level paragraf (`paragraph.text = ...`) atau menggabung run.
- Gunakan diff minimal (awalan/akhiran sama dipertahankan). Terapkan beberapa koreksi dalam satu paragraf dari belakang ke depan.
- Jika ragu, **jangan ubah**: lewati dan laporkan sebagai `skipped`.
- Salin entri ZIP yang tidak berubah apa adanya.
- Jangan mengekstrak ZIP ke disk. Jangan mencatat isi dokumen di log.

## Larangan

- Jangan mengarang entri kamus, aturan ejaan, atau pasangan baku/tidak baku di luar Lampiran A PRD tanpa sumber. Entri baru wajib `"needsReview": true`.
- Jangan men-scrape KBBI Daring atau situs yang ketentuannya melarang.
- Jangan menambah dependensi di luar PRD §7 tanpa ADR. Jangan memasang versi paket yang dirilis < 14 hari.
- Jangan mengirim isi dokumen ke layanan eksternal.
- Jangan menebak API library. Baca README versi terpasang atau tulis skrip uji kecil.
- Jangan melemahkan atau menghapus test agar build hijau.

## Definition of Done (berlaku untuk semua milestone)

- `lint`, `typecheck`, dan `test` hijau; perintah khusus milestone (PRD §13) hijau.
- Tidak ada `TODO` tanpa nomor isu atau ADR.
- Dokumentasi (README/ADR) diperbarui bila perilaku berubah.
- Ringkasan hasil verifikasi ditempel di deskripsi PR.
