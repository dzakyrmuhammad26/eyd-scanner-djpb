# PRD — EjaanCek: Pemeriksa Ejaan Bahasa Indonesia untuk Dokumen Word

| | |
|---|---|
| Versi | 1.0 |
| Status | Siap implementasi |
| Nama produk | **EjaanCek** (nama kerja, boleh diganti) |
| Bahasa dokumen | Indonesia. Identifier kode, nama file, dan komentar kode dalam bahasa Inggris. Teks UI dan pesan ke pengguna dalam bahasa Indonesia. |
| Acuan ejaan | EYD Edisi V (2022), pengganti PUEBI |

---

## 0. Petunjuk untuk agen pengembang

1. Baca `AGENTS.md` dan dokumen ini sampai selesai sebelum menulis kode.
2. Kerjakan **per milestone** pada §13, berurutan. Satu milestone = satu cabang/PR. Jangan mulai milestone berikutnya sebelum *Definition of Done* (DoD) milestone saat ini terpenuhi dan terbukti: jalankan perintah verifikasinya dan tampilkan hasilnya.
3. Jika ada hal yang tidak diatur dokumen ini, pilih opsi paling sederhana, lalu catat keputusannya sebagai ADR singkat di `docs/decisions/NNNN-judul.md`.
4. Ada beberapa **[GERBANG KEPUTUSAN]**. Di sana agen wajib menjalankan eksperimen kecil, mencatat hasilnya di ADR, lalu memilih jalur sesuai kriteria tertulis.
5. Larangan keras:
   - Mengarang entri kamus, aturan ejaan, atau pasangan kata baku/tidak baku di luar Lampiran A tanpa sumber yang bisa dirujuk. Entri baru wajib ditandai `"needsReview": true`.
   - Men-scrape KBBI Daring atau sumber lain yang ketentuannya melarang.
   - Menambah dependensi di luar §7 tanpa ADR.
   - Mengirim isi dokumen pengguna ke layanan eksternal.
6. Jika sebuah klaim tentang perilaku library (nama fungsi, bentuk import, opsi) tidak pasti, **baca README/dokumentasi versi yang terpasang** atau tulis skrip uji kecil. Jangan menebak.

---

## 1. Ringkasan produk

EjaanCek adalah aplikasi web beserta API yang memeriksa dokumen `.docx` dan menandai kata yang kemungkinan salah ketik atau tidak sesuai ejaan bahasa Indonesia. Aplikasi ini **tidak** menandai nama diri, akronim, kode, URL, dan istilah asing secara keliru. Setelah pengguna menyetujui koreksi, aplikasi menerapkannya ke dokumen **tanpa merusak format** (jenis huruf, ukuran, tebal, miring, warna, dan lain-lain).

Dua masalah inti yang diselesaikan:

- **P1, terlalu banyak false positive.** Nama orang, nama lembaga, istilah teknis, dan kata Inggris ikut ditandai salah.
- **P2, format rusak setelah koreksi otomatis.** Teks pengganti tampil dengan ukuran, font, dan *weight* berbeda dari teks di sekitarnya.

## 2. Latar belakang dan akar masalah

**P1.** Logika naif "tidak ada di kamus berarti salah" tidak membedakan typo dari nama diri atau istilah asing. Solusinya adalah **pipeline berlapis**: tiap kata melewati serangkaian pemeriksaan murah dan pasti lebih dulu, dan hanya kata yang lolos semuanya yang ditandai.

**P2.** Di Word, satu paragraf (`<w:p>`) terdiri dari banyak *run* (`<w:r>`), tiap run punya format sendiri (`<w:rPr>`), dan satu kata bisa terpecah di beberapa run. Mengganti teks di level paragraf menghapus pemecahan itu. Solusinya adalah **penggantian per rentang karakter di level `<w:t>`** dengan diff minimal, tanpa menyentuh `<w:rPr>`.

## 3. Tujuan, non-tujuan, dan metrik

### Tujuan

| ID | Tujuan |
|---|---|
| G1 | Menurunkan false positive pada nama diri, istilah asing, akronim, dan kode lewat pipeline berlapis. |
| G2 | Penggantian yang menjaga format: hanya karakter yang berubah yang berubah, run lain identik. |
| G3 | Pengguna memegang kendali: tidak ada perubahan tanpa persetujuan, ada glosarium pengguna. |
| G4 | Gratis dan *self-hostable*: semua komponen open source, tanpa GPU, tanpa API berbayar. |

### Non-tujuan (di luar MVP)

Koreksi tata bahasa atau gaya kalimat; pemeriksaan tanda baca dan huruf kapital umum; pengeditan PDF/ODT/Google Docs; kolaborasi real-time; add-in Word; autentikasi multi-pengguna; aplikasi mobile.

### Metrik keberhasilan MVP

| Metrik | Target | Cara ukur |
|---|---|---|
| Precision temuan `error` | ≥ 0,85 | Evaluation harness (§14) |
| Recall typo *terdeteksi* (ada kandidat jarak edit ≤ 2) | ≥ 0,70 | Evaluation harness (§14) |
| Pelestarian format | 100% run yang tidak disentuh identik; 0 dokumen hasil yang memicu "repair" di Word | Golden test (§14) |
| Waktu proses | Dokumen 100 halaman (±30.000 kata) < 10 detik pada 2 vCPU | Benchmark (§14) |
| Memori | < 512 MB RSS untuk proses API | Benchmark (§14) |

## 4. Pengguna dan user story

**Persona:** (A) mahasiswa/penulis karya ilmiah, (B) staf administrasi atau editor kantor, (C) penyunting penerbit.

| ID | Prioritas | Cerita |
|---|---|---|
| US-1 | Must | Saya mengunggah `.docx` dan melihat daftar kata bermasalah beserta konteks kalimat dan saran. |
| US-2 | Must | Saya bisa menerima saran, mengedit manual, atau mengabaikan tiap temuan. |
| US-3 | Must | Saya bisa "Abaikan semua" untuk kata yang sama dan "Tambah ke glosarium" agar tidak ditandai lagi. |
| US-4 | Must | Saya mengunduh dokumen hasil dengan format asli utuh. |
| US-5 | Must | Nama orang, istilah bercetak miring, akronim, URL, email, dan kode tidak ditandai sebagai typo. |
| US-6 | Should | Kata asing yang tidak dicetak miring ditandai sebagai *info*, bukan *error*. |
| US-7 | Should | Bentuk tidak baku (mis. *analisa*) ditandai sebagai *peringatan* dengan saran bentuk baku. |
| US-8 | Could (V1.1) | Hasil bisa berupa komentar Word atau *tracked changes*. |
| US-9 | Could (V1.1) | Deteksi kata fungsi ganda berurutan ("yang yang"). |
| US-10 | Could (V2) | Deteksi nama diri dengan model NER. |

## 5. Ruang lingkup per fase

| Fase | Isi |
|---|---|
| **MVP** (M0–M5) | Unggah `.docx`; ekstraksi teks per paragraf (body, tabel, header, footer, footnote, endnote); pipeline L0–L8; saran; glosarium; penerapan koreksi yang menjaga format; UI tinjau; unduh hasil; Docker; CI. |
| **V1.1** (M6) | Daftar frekuensi + SymSpell untuk peringkat saran; rule engine (kata ganda); mode komentar Word dan *tracked changes*. |
| **V2** (M7) | Layanan NER (layer L9); sorotan PDF (hanya anotasi, tanpa edit); autentikasi dan workspace. |

---

## 6. Persyaratan fungsional

### 6.1 Ingest dan validasi

- **FR-I1** Hanya menerima `.docx` (WordprocessingML), maksimal `MAX_FILE_MB` (default 20). Tolak `.doc`, `.docm`, `.dotx` dengan pesan yang jelas.
- **FR-I2** Validasi: signature ZIP (`PK\x03\x04`); ada `[Content_Types].xml` dan `word/document.xml`; jumlah entri ZIP ≤ 2.000 dan total ukuran terdekompresi ≤ 200 MB (cegah zip bomb). Tidak ada ekstraksi ke disk: semua dibaca dari memori.
- **FR-I3** Dokumen terenkripsi atau terproteksi: tolak dengan pesan "Dokumen terenkripsi tidak didukung."

### 6.2 Ekstraksi teks

Part yang diproses: `word/document.xml`, `word/header*.xml`, `word/footer*.xml`, `word/footnotes.xml`, `word/endnotes.xml`. Part `comments.xml` tidak diperiksa.

- **FR-E1** Unit pemeriksaan adalah paragraf `<w:p>`. Teks paragraf dibangun dari isi `<w:t>` secara berurutan, termasuk `<w:t>` di dalam `w:hyperlink`, `w:ins`, `w:sdt`, dan `w:smartTag`. `w:delText` dan `w:instrText` tidak ikut. Elemen non-teks disisipkan sebagai **segmen virtual** (tidak bisa diedit) agar kata tidak menyatu secara keliru: `w:tab` → `"\t"`, `w:br`/`w:cr` → `"\n"`, `w:noBreakHyphen` → `"\u2011"`, `w:softHyphen` → `""`, `w:sym` → `"\uFFFC"`.
- **FR-E2** Bangun peta `segments[]` dengan bentuk `{ el: Element | null, start, end, attrs }`. `el = null` untuk segmen virtual. Offset dalam satuan UTF-16 code unit.
- **FR-E3** Atribut efektif tiap segmen: `italic`, `hidden` (`w:vanish`), `monospace`, `lang` (`w:lang/@w:val`), `inField`. Font monospace: Consolas, Courier New, Courier, Lucida Console, Source Code Pro, Menlo, Monaco, Cascadia Code, Cascadia Mono.
- **FR-E4** Cetak miring efektif: format langsung pada run (`w:i`) menang. Jika tidak ada, resolusikan lewat style (character style via `w:rStyle` → paragraph style → rantai `w:basedOn` → `docDefaults` di `styles.xml`). Nilai `w:val` = `0`, `false`, atau `off` berarti mati. Penyederhanaan ini (tanpa semantik *toggle property* penuh) diterima di MVP dan dicatat di ADR.
- **FR-E5** Untuk `mc:AlternateContent`, proses hanya isi `mc:Choice`, abaikan `mc:Fallback` supaya teks text box tidak terhitung ganda.
- **FR-E6** Teks di dalam field kompleks (antara `w:fldChar` begin dan end) dan paragraf yang seluruhnya tersembunyi **tidak diperiksa dan tidak boleh diubah**.
- **FR-E7** Hitung bahasa dominan dokumen dari proporsi karakter per `w:lang` (fallback ke `docDefaults`). Run yang bahasanya berawalan `en` di dalam dokumen dominan `id-*` dianggap teks asing dan dilewati (layer L1). Jika bahasa dominan bukan `id-*`, sinyal ini dimatikan, supaya dokumen berbahasa Indonesia yang salah ditandai `en-US` oleh Word tidak lolos tanpa diperiksa.

### 6.3 Tokenisasi

- **FR-T1** *Masking* sebelum tokenisasi: rentang berikut tidak diperiksa: URL (`https?://\S+`, `www\.\S+`), email, nama berkas (`\S+\.(docx?|xlsx?|pptx?|pdf|png|jpe?g|zip)\b`), dan identifier dengan garis bawah (`\w+_\w+`).
- **FR-T2** Regex token: `/\p{L}+(?:[-’']\p{L}+)*/gu`. Mendukung tanda hubung dan apostrof lurus maupun melengkung.
- **FR-T3** Untuk pencarian kamus gunakan `lower = word.toLocaleLowerCase('id-ID')`. Simpan `word` asli untuk tampilan dan penggantian.

### 6.4 Pipeline pemeriksaan berlapis

Urutan layer **normatif**: layer pertama yang memutuskan menang. Tiap layer adalah modul terpisah.

| ID | Layer | Aturan | Hasil |
|---|---|---|---|
| L0 | Pola non-kata | Lewati token yang: mengandung digit; panjang < `MIN_WORD_LENGTH` (3); akronim (semua huruf kapital dan panjang ≤ `ACRONYM_MAX_LEN`, 6); camelCase/PascalCase (`\p{Ll}\p{Lu}` di dalam token). | skip |
| L1 | Format dan bahasa | Lewati bila segmen: miring (efektif), tersembunyi, monospace, di dalam field, atau bahasa run `en` di dokumen dominan `id` (FR-E7). | skip |
| L2 | Glosarium pengguna | Cocok dengan istilah di glosarium aktif (case-insensitive, kecuali istilah ditandai case-sensitive). | skip |
| L3 | Tidak baku → baku | Ada di `data/baku/tidak-baku.json` (kunci huruf kecil). | issue `warning`, kategori `nonstandard`, saran = bentuk baku dengan pola kapitalisasi dipertahankan |
| L4 | Kamus Indonesia | Valid jika: (a) lolos engine Hunspell apa adanya, atau (b) untuk token kapital, lolos dalam bentuk `lower`, atau (c) untuk token ber-tanda-hubung: seluruh token lolos, atau setiap bagiannya lolos. | skip |
| L5 | Nama diri (heuristik) | Awalan huruf kapital **dan** bukan awal kalimat; ATAU didahului penanda nama (Lampiran E); ATAU kapital di awal kalimat tetapi muncul ≥ 2 kali di dokumen. | skip |
| L6 | Kata Inggris | Lolos engine Hunspell `en_US` (bentuk `lower`). | issue `info`, kategori `foreign-word`, pesan "Kata asing. Pertimbangkan cetak miring (EYD V).", tanpa saran ganti |
| L7 | Konsistensi dokumen | Bentuk `lower` muncul ≥ `DOC_FREQ_THRESHOLD` (3) kali di seluruh dokumen. | skip |
| L8 | Kedekatan | Ambil kandidat dari engine, saring jarak Levenshtein ≤ `MAX_EDIT_DISTANCE` (2). **Jika tidak ada kandidat, jangan tandai.** | issue `error`, kategori `typo`, saran ≤ 5 |
| L9 | Veto NER (V2) | `NameDetector` menyatakan token bagian entitas PER/ORG/LOC/GPE dengan skor ≥ 0,8. | skip |

**Definisi "awal kalimat"** (untuk L5): awal paragraf, awal sel tabel, awal item daftar atau judul; atau setelah `.`, `?`, `!`, `…` diikuti spasi (boleh didahului tanda kutip atau kurung pembuka). Setelah `:` **bukan** awal kalimat.

- **FR-P1** Setiap layer mengimplementasikan interface `Layer` (lihat §10), dapat diaktifkan atau dinonaktifkan lewat konfigurasi, dan punya unit test berbasis tabel (≥ 10 kasus per layer).
- **FR-P2** Setiap `Issue` menyimpan `layer` dan `confidence` untuk keperluan debugging dan evaluasi.
- **FR-P3** Engine ejaan berada di balik interface `SpellEngine { correct(word): boolean; suggest(word): string[] }` supaya bisa ditukar (`NspellEngine` atau `HunspellCliEngine`).
- **FR-P4** Kata yang sama (`lower`) yang diabaikan pengguna ("Abaikan semua") disembunyikan di klien. "Tambah ke glosarium" menyimpannya ke server dan dihormati pemeriksaan berikutnya.

### 6.5 Saran koreksi

- **FR-S1** Pertahankan pola kapitalisasi kata asli (`kata` → `Kata` → `KATA`).
- **FR-S2** Urutan saran: jarak edit naik. (V1.1: lalu frekuensi korpus turun.)
- **FR-S3** Maksimal 5 saran per temuan.

### 6.6 Penerapan koreksi (inti penyelesaian P2)

- **FR-A1** Penggantian hanya boleh mengubah **teks** elemen `<w:t>`. `<w:rPr>`, `<w:pPr>`, atribut, dan elemen saudara tidak disentuh.
- **FR-A2** *Diff minimal*: hitung awalan dan akhiran yang sama antara kata asli dan pengganti, lalu ubah hanya bagian tengah yang berbeda. Contoh: `dimana` → `di mana` hanya menyisipkan satu spasi; `mempengaruhi` → `memengaruhi` hanya menghapus `p`.
- **FR-A3** Jika rentang melintasi beberapa `<w:t>`, teks pengganti ditaruh di `<w:t>` pertama yang tersentuh, dan bagian yang tercakup dihapus dari `<w:t>` lainnya. Elemen `<w:t>` yang jadi kosong tetap dipertahankan.
- **FR-A4** Setiap `<w:t>` yang dimodifikasi dan teksnya diawali atau diakhiri spasi wajib mendapat `xml:space="preserve"`.
- **FR-A5** Terapkan beberapa koreksi dalam satu paragraf **dari belakang ke depan** agar offset tidak bergeser.
- **FR-A6** Deteksi tumpang tindih: dua koreksi yang rentangnya beririsan ditolak dan dilaporkan dalam hasil (`skipped[]` dengan alasan `overlap`).
- **FR-A7** Verifikasi sebelum menerapkan: teks paragraf pada `[start, end)` harus sama dengan `word` pada temuan. Jika tidak, lewati dan laporkan `stale`.
- **FR-A8** Semua entri ZIP lain disalin **apa adanya**. Hanya part XML yang berubah yang ditulis ulang. `[Content_Types].xml` tetap entri pertama.
- **FR-A9** Dokumen hasil harus terbuka di Microsoft Word tanpa dialog *repair*, dan lolos konversi `libreoffice --headless` dalam smoke test (opsional di CI).
- **FR-A10** **[GERBANG KEPUTUSAN]** Strategi serialisasi XML. Mulai dengan DOM (`@xmldom/xmldom`). Wajib ada uji *round-trip* (parse lalu serialize tanpa perubahan) pada seluruh fixture. Jika hasilnya tidak identik secara kanonik (mis. deklarasi XML, prefiks namespace, atau `mc:Ignorable` berubah), ganti ke strategi **string splicing** berbasis posisi dengan parser SAX (mis. `saxes`) pada XML mentah, sehingga hanya isi `<w:t>` yang berubah. Catat keputusan di ADR.
- **FR-A11** (V1.1) Mode komentar: tambah `word/comments.xml`, relasi, content-type, serta `commentRangeStart/End` dan `commentReference` untuk tiap temuan.
- **FR-A12** (V1.1) Mode *tracked changes*: bungkus dengan `w:del` dan `w:ins` (author "EjaanCek", tanggal ISO-8601), salin `<w:rPr>` run asal ke kedua sisi.

### 6.7 Glosarium

- **FR-G1** CRUD istilah. Ada glosarium default "Umum". Opsi *case-sensitive* per istilah. Impor/ekspor `.txt` (satu istilah per baris).
- **FR-G2** Pengguna memilih satu atau lebih glosarium aktif saat memeriksa.

### 6.8 Antarmuka web

Layar dan perilaku (semua teks di `apps/web/src/locales/id.ts`):

1. **Unggah.** Dropzone `.docx`, pilih glosarium, opsi (tampilkan "kata asing" dan "tidak baku"), tombol **Periksa**.
2. **Proses.** Indikator kemajuan (polling status job), `aria-live="polite"`.
3. **Tinjau.**
   - Ringkasan jumlah `error`, `warning`, `info`, dan filter chip.
   - Daftar temuan dikelompokkan per paragraf: konteks ±40 karakter dengan kata disorot.
   - Aksi per temuan: **Terima saran** (dropdown bila saran > 1), **Edit…**, **Abaikan**, **Abaikan semua "kata"**, **Tambah ke glosarium**.
   - Aksi massal: "Terima semua peringatan tidak baku", "Abaikan semua info".
   - Status per temuan: tertunda / diterima / diabaikan. Pintasan keyboard: `J`/`K` pindah, `Enter` terima, `I` abaikan.
   - Tombol utama **Terapkan & unduh**.
4. **Selesai.** Ringkasan (n diterapkan, m dilewati beserta alasan), tombol unduh, "Periksa dokumen lain".
5. **Glosarium.** Tabel istilah, tambah, hapus, impor/ekspor.

Semua layar punya state *loading*, *error*, dan *kosong*. Kontras warna memenuhi WCAG AA dan seluruh aksi bisa dijangkau keyboard. MVP **tidak** merender pratinjau dokumen; konteks cukup berupa cuplikan teks.

---

## 7. Teknologi dan tools

Kebijakan versi: gunakan **versi stabil terbaru** saat instalasi, commit `package-lock.json`, dan pin versi *exact* untuk `nspell` dan `node-symspell`. Hindari memasang versi paket yang dirilis kurang dari 14 hari. Jalankan `npm audit --omit=dev` di CI (gagal pada severity *high*).

### 7.1 Runtime dan backend

| Komponen | Tool | Alasan / catatan |
|---|---|---|
| Runtime | Node.js LTS aktif (≥ 22) | Dukungan `\p{L}` Unicode, `worker_threads`, `fetch`. |
| Bahasa | TypeScript (`strict: true`) | Kontrak tipe lintas paket. |
| Modul | ESM (`"type": "module"`) | Beberapa paket (mis. `dictionary-en`) hanya ESM. Paket CJS (`nspell`, `node-symspell`) diimpor sebagai default import. Verifikasi bentuk import di README versi terpasang. |
| Monorepo | npm workspaces | Tanpa tool tambahan. |
| Web framework | Express (stabil terbaru, 5.x) | Pilihan pemilik produk. |
| Upload | `multer` (`memoryStorage`) | File ≤ 20 MB, diproses di memori. |
| Validasi | `zod` | Skema request/response dibagi lewat `packages/shared`. |
| Logging | `pino`, `pino-http` | JSON log. **Dilarang** mencatat isi dokumen. |
| Keamanan HTTP | `helmet`, `cors`, `express-rate-limit` | Lihat §12. |
| Worker | `piscina` | Pool `worker_threads` agar event loop tidak terblokir. |
| Database | SQLite via `better-sqlite3` | Cukup untuk glosarium. Jalur migrasi ke PostgreSQL dicatat di ADR. |
| Dev runner | `tsx` | Menjalankan TS langsung saat pengembangan. |

### 7.2 Inti pemeriksaan (`packages/core`)

| Komponen | Tool | Catatan |
|---|---|---|
| Baca/tulis paket docx | `jszip` | Salin entri yang tidak berubah apa adanya (FR-A8). |
| Parser XML | `@xmldom/xmldom` | Lihat gerbang FR-A10; cadangan: `saxes` untuk string splicing. |
| Engine kamus Indonesia | `nspell` + `id_ID.aff`/`id_ID.dic` dari **hunspell-id** (LGPL-3.0) | **[GERBANG KEPUTUSAN M1]** nspell hanya mendukung sebagian opsi afiks Hunspell. Uji dulu; cadangan: `HunspellCliEngine` lewat `child_process` (`hunspell -d id_ID -a`), atau binding native `nodehun`. Di Docker: `apt-get install hunspell hunspell-id`. |
| Kamus Inggris | `nspell` + `dictionary-en` | Instance terpisah (nspell tidak bisa menggabung kamus bahasa berbeda). |
| Jarak edit | `fastest-levenshtein` | Penyaring kandidat L8. |
| Tokenisasi | Regex Unicode bawaan JS | Tanpa library. |
| Peta tidak baku | `data/baku/tidak-baku.json` | Seed di Lampiran A. |
| (V1.1) Saran + frekuensi | `node-symspell` (pin exact) + daftar frekuensi **Leipzig Corpora Collection** (CC BY 4.0) | Repo `node-symspell` tidak aktif sejak 2022: uji dan pin. Sebelum dipakai, kamus Hunspell perlu diekspansi dengan `unmunch` menjadi daftar bentuk kata. |
| (V1.1, opsional) Stemmer | `sastrawijs` (MIT), alternatif `stemin` | **Default mati** (`STEM_FALLBACK=false`). Aktifkan hanya jika eval menunjukkan recall naik tanpa precision turun. Stemmer agresif bisa meloloskan typo. |
| (V2) NER | Layanan terpisah FastAPI + `transformers` + `cahya/bert-base-indonesian-NER`; alternatif Transformers.js + model ONNX | Hanya untuk kalimat yang masih punya kandidat setelah L5. Timeout 2 detik, gagal berarti lanjut tanpa veto. Akurasi NER Indonesia terbatas: perlakukan sebagai sinyal tambahan, bukan penentu tunggal. |

### 7.3 Frontend (`apps/web`)

React + Vite + TypeScript, Tailwind CSS, `@tanstack/react-query`, `react-router`. Tanpa UI kit berat. Komponen dibuat sendiri dan dijaga kecil.

### 7.4 Kualitas, test, infra

| Area | Tool |
|---|---|
| Unit/integrasi | Vitest, `supertest` |
| Komponen UI | Testing Library |
| E2E | Playwright (M5) |
| Generator fixture docx | paket `docx` (devDependency) + XML manual via `jszip` untuk struktur yang tidak bisa dibuat `docx` (text box, field, style miring) |
| Lint/format | ESLint (flat config) + `typescript-eslint`, Prettier |
| Container | Docker multi-stage (`node:*-slim`), `docker-compose` |
| CI | GitHub Actions: `lint` → `typecheck` → `test` → `eval` → `audit` |

---

## 8. Struktur repositori

```
ejaancek/
├── AGENTS.md                      # konvensi agen (dibaca otomatis oleh Antigravity)
├── docs/
│   ├── PRD.md
│   └── decisions/                 # ADR: 0001-spike-nspell.md, 0002-xml-serialization.md, ...
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── server.ts          # bootstrap + graceful shutdown
│   │   │   ├── app.ts             # susun middleware + routes (diekspor untuk supertest)
│   │   │   ├── config.ts          # baca env, validasi zod
│   │   │   ├── routes/            # jobs.ts, glossaries.ts, health.ts
│   │   │   ├── services/          # job-store.ts, glossary-service.ts
│   │   │   ├── workers/           # check-worker.ts, apply-worker.ts (piscina)
│   │   │   ├── middleware/        # upload.ts, error-handler.ts, rate-limit.ts
│   │   │   └── db/                # schema.sql, migrate.ts, glossary-repo.ts
│   │   └── test/
│   └── web/
│       └── src/
│           ├── main.tsx
│           ├── pages/             # UploadPage, ReviewPage, DonePage, GlossaryPage
│           ├── components/        # IssueCard, IssueFilters, Dropzone, ...
│           ├── api/               # klien API bertipe (pakai packages/shared)
│           └── locales/id.ts      # semua teks UI
├── packages/
│   ├── core/                      # TANPA dependensi Express. Murni logika, bisa jalan di worker/CLI.
│   │   ├── src/
│   │   │   ├── index.ts
│   │   │   ├── types.ts
│   │   │   ├── tokenizer.ts       # masking + regex token
│   │   │   ├── docx/              # open.ts, extract.ts, styles.ts, apply.ts, save.ts
│   │   │   ├── spell/             # engine.ts (interface), nspell-engine.ts, hunspell-cli-engine.ts
│   │   │   ├── pipeline/
│   │   │   │   ├── run.ts         # susun layer, kumpulkan Issue
│   │   │   │   └── layers/        # l0-pattern.ts ... l8-proximity.ts, l9-ner.ts (V2)
│   │   │   ├── dictionaries/      # loader.ts, baku.ts, glossary.ts
│   │   │   └── ner/               # name-detector.ts (interface), noop.ts, http.ts (V2)
│   │   └── test/
│   │       ├── fixtures/          # build-fixtures.ts + *.docx hasil generate
│   │       ├── unit/
│   │       └── golden/
│   └── shared/                    # skema zod + tipe API (dipakai api dan web)
├── data/
│   ├── dict/                      # id_ID.aff/.dic, LICENSE (diunduh skrip, tidak di-commit jika besar)
│   ├── baku/tidak-baku.json
│   ├── names/markers.json         # penanda nama diri (Lampiran E)
│   └── freq/                      # (V1.1) id_freq.txt
├── eval/
│   ├── dataset/                   # *.jsonl
│   ├── make-typos.ts              # injeksi typo sintetis
│   └── run.ts                     # hitung precision/recall per layer
├── scripts/
│   ├── fetch-dictionaries.ts
│   └── spike-nspell.ts
├── Dockerfile
├── docker-compose.yml
├── .github/workflows/ci.yml
├── THIRD_PARTY_NOTICES.md
├── tsconfig.base.json
└── package.json                   # workspaces: apps/*, packages/*
```

**Aturan dependensi:** `apps/*` boleh mengimpor `packages/*`; `packages/core` tidak boleh mengimpor `apps/*` dan tidak boleh mengimpor Express.

---

## 9. Arsitektur dan alur data

```
Browser (React)
  │ 1. POST /api/v1/jobs        (multipart: file .docx + options)
  ▼
Express API ── validasi (FR-I*) ──► JobStore (memori + direktori temp, TTL)
  │ 2. enqueue
  ▼
Piscina worker ── packages/core ──► openDocx → extract paragraf/segmen
  │                                  → pipeline L0..L8 → Issue[]
  │ 3. simpan Issue[] ke JobStore
  ▼
Browser polling  GET /api/v1/jobs/:id  → GET /api/v1/jobs/:id/issues
  │ 4. POST /api/v1/jobs/:id/apply   { fixes: [...] }
  ▼
Piscina worker ── re-parse → verifikasi (FR-A7) → applyFixes → save
  │ 5. GET /api/v1/jobs/:id/download   (stream .docx)
  ▼
Job + berkas temp dihapus setelah TTL atau 5 menit setelah unduhan
```

Prinsip: dokumen tidak disimpan permanen. Ekstraksi bersifat **deterministik**, sehingga `issueId` yang sama dihasilkan di tahap 3 dan dapat diverifikasi ulang di tahap 4.

---

## 10. Model data dan tipe inti

```ts
// packages/core/src/types.ts
export type Severity = 'error' | 'warning' | 'info';
export type Category = 'typo' | 'nonstandard' | 'foreign-word' | 'rule';
export type LayerId = 'L0'|'L1'|'L2'|'L3'|'L4'|'L5'|'L6'|'L7'|'L8'|'L9';

export interface Segment {
  el: Element | null;          // null = segmen virtual (tab, br, dst.), tidak bisa diedit
  start: number;               // offset di teks paragraf (UTF-16)
  end: number;
  italic: boolean;
  hidden: boolean;
  monospace: boolean;
  inField: boolean;
  lang?: string;
}

export interface ParagraphModel {
  partPath: string;            // mis. "word/document.xml"
  index: number;               // urutan paragraf dalam part
  text: string;
  segments: Segment[];
}

export interface Issue {
  id: string;                  // hash stabil(partPath, index, start, end, word)
  partPath: string;
  paragraphIndex: number;
  start: number;
  end: number;
  word: string;
  context: string;             // ±40 karakter di sekitar kata
  severity: Severity;
  category: Category;
  layer: LayerId;
  confidence: number;          // 0..1
  suggestions: string[];
  message: string;             // bahasa Indonesia
}

export interface LayerContext {
  paragraph: ParagraphModel;
  docFreq: Map<string, number>;     // frekuensi bentuk lower di seluruh dokumen
  glossary: Set<string>;
  config: PipelineConfig;
  idEngine: SpellEngine;
  enEngine: SpellEngine;
  nameDetector?: NameDetector;      // V2
}

export type Decision =
  | { kind: 'pass' }                                  // lanjut ke layer berikutnya
  | { kind: 'skip'; reason: string }                  // jelas bukan typo
  | { kind: 'flag'; issue: Omit<Issue, 'id' | 'context' | 'partPath' | 'paragraphIndex'> };

export interface Layer {
  id: LayerId;
  enabled(config: PipelineConfig): boolean;
  run(token: Token, ctx: LayerContext): Decision;
}

export interface SpellEngine {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

export interface NameDetector {
  entitiesIn(sentence: string): Promise<Array<{ start: number; end: number; label: string; score: number }>>;
}

export interface Fix { issueId: string; replacement: string }
export interface ApplyResult {
  applied: string[];
  skipped: Array<{ issueId: string; reason: 'overlap' | 'stale' | 'not-editable' }>;
}
```

### Skema SQLite (`apps/api/src/db/schema.sql`)

```sql
CREATE TABLE IF NOT EXISTS glossaries (
  id         TEXT PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS glossary_terms (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  glossary_id    TEXT NOT NULL REFERENCES glossaries(id) ON DELETE CASCADE,
  term           TEXT NOT NULL,
  term_lower     TEXT NOT NULL,
  case_sensitive INTEGER NOT NULL DEFAULT 0,
  note           TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (glossary_id, term_lower)
);

INSERT OR IGNORE INTO glossaries (id, name) VALUES ('default', 'Umum');
```

Job **tidak** disimpan di SQLite. Job hidup di memori dan direktori temp dengan TTL.

---

## 11. Kontrak API (`/api/v1`)

Semua respons error: `{ "error": { "code": "STRING_CODE", "message": "Pesan bahasa Indonesia", "details"?: any } }`.

| Method & path | Fungsi | Request | Respons sukses |
|---|---|---|---|
| `GET /health` | Cek hidup | – | `200 { "status": "ok", "version": "x.y.z" }` |
| `POST /jobs` | Mulai pemeriksaan | multipart: `file` (.docx), `options` (JSON) | `202 { "jobId": "uuid" }` |
| `GET /jobs/:id` | Status | – | `200 { "jobId", "status": "queued"\|"running"\|"done"\|"failed", "progress": 0..1, "summary"?: { "error": n, "warning": n, "info": n } }` |
| `GET /jobs/:id/issues` | Daftar temuan | query: `severity?`, `category?`, `limit?`, `cursor?` | `200 { "issues": Issue[], "nextCursor"?: string }` |
| `POST /jobs/:id/apply` | Terapkan koreksi | `{ "fixes": Fix[], "mode": "replace" }` (V1.1: `"comments"`, `"tracked"`) | `200 { "applied": string[], "skipped": [...], "downloadUrl": "/api/v1/jobs/:id/download" }` |
| `GET /jobs/:id/download` | Unduh hasil | – | `200` stream `.docx` (`Content-Disposition: attachment; filename="<nama>-koreksi.docx"`) |
| `DELETE /jobs/:id` | Hapus job lebih awal | – | `204` |
| `GET /glossaries` | Daftar glosarium | – | `200 { "glossaries": [{ "id", "name", "termCount" }] }` |
| `POST /glossaries` | Buat glosarium | `{ "name" }` | `201 { "id", "name" }` |
| `GET /glossaries/:id/terms` | Daftar istilah | – | `200 { "terms": [...] }` |
| `POST /glossaries/:id/terms` | Tambah istilah | `{ "term", "caseSensitive"?, "note"? }` | `201 {...}` |
| `DELETE /glossaries/:id/terms/:termId` | Hapus istilah | – | `204` |
| `POST /glossaries/:id/import` | Impor `.txt` | multipart: `file` | `200 { "added": n, "skipped": n }` |
| `GET /glossaries/:id/export` | Ekspor `.txt` | – | `200 text/plain` |

**`options` pada `POST /jobs`:**

```json
{
  "glossaryIds": ["default"],
  "showForeignInfo": true,
  "showNonstandard": true
}
```

**Kode error:** `FILE_TOO_LARGE` (413), `UNSUPPORTED_FORMAT` (415), `INVALID_DOCX` (422), `ENCRYPTED_DOCX` (422), `JOB_NOT_FOUND` (404), `JOB_EXPIRED` (410), `JOB_NOT_READY` (409), `VALIDATION_ERROR` (400), `RATE_LIMITED` (429), `INTERNAL` (500).

---

## 12. Persyaratan non-fungsional, keamanan, konfigurasi

### 12.1 Performa dan keandalan

- Kamus dan engine dimuat **sekali** saat worker start, bukan per request.
- Pemeriksaan berjalan di worker pool; event loop Express tidak boleh terblokir lebih dari 50 ms.
- Target: lihat tabel metrik §3. Batas waktu job: 60 detik, lalu `failed` dengan kode `TIMEOUT`.
- *Graceful shutdown*: berhenti menerima request, selesaikan job berjalan (maks 10 detik), tutup pool dan DB.

### 12.2 Keamanan dan privasi

- Validasi file sesuai FR-I1 sampai FR-I3. Nama berkas dari pengguna tidak dipakai sebagai path.
- Parsing XML tanpa resolusi entitas eksternal atau DTD. Tolak dokumen yang mengandung `<!DOCTYPE` dengan entitas.
- `helmet` aktif; CORS hanya untuk `CORS_ORIGIN`; `express-rate-limit` pada `POST /jobs` dan endpoint glosarium.
- Dokumen hanya ada di memori dan direktori temp berizin `0700`. Hapus setelah `JOB_TTL_MIN` atau 5 menit setelah unduhan.
- Log **tidak boleh** memuat isi dokumen, nama kata yang diperiksa, atau isi glosarium. Cukup `jobId`, ukuran, durasi, dan jumlah temuan.
- Tidak ada panggilan jaringan keluar dengan isi dokumen. Satu-satunya pengecualian adalah `NER_URL` milik sendiri (V2).
- MVP tanpa autentikasi: glosarium bersifat global per instance. Dokumentasikan ini di README dan tambahkan autentikasi di V2 sebelum dipakai multi-pengguna.

### 12.3 Observabilitas

Log JSON dengan `requestId`. Endpoint `/health`. Metrik sederhana (jumlah job, durasi p50/p95) dicatat ke log.

### 12.4 Konfigurasi (`.env`, divalidasi `zod` di `config.ts`)

| Variabel | Default | Keterangan |
|---|---|---|
| `PORT` | `3000` | Port API |
| `NODE_ENV` | `development` | |
| `LOG_LEVEL` | `info` | |
| `CORS_ORIGIN` | `http://localhost:5173` | |
| `RATE_LIMIT_PER_MIN` | `30` | |
| `MAX_FILE_MB` | `20` | FR-I1 |
| `JOB_TTL_MIN` | `30` | |
| `JOB_TIMEOUT_SEC` | `60` | |
| `WORKER_THREADS` | `max(1, cpu-1)` | Ukuran pool |
| `DB_PATH` | `./data/ejaancek.sqlite` | |
| `DICT_DIR` | `./data/dict` | |
| `MIN_WORD_LENGTH` | `3` | L0 |
| `ACRONYM_MAX_LEN` | `6` | L0 |
| `DOC_FREQ_THRESHOLD` | `3` | L7 |
| `MAX_EDIT_DISTANCE` | `2` | L8 |
| `ENABLE_FOREIGN_INFO` | `true` | L6 |
| `ENABLE_NONSTANDARD` | `true` | L3 |
| `STEM_FALLBACK` | `false` | V1.1 |
| `NER_URL` | *(kosong = nonaktif)* | V2 |

---

## 13. Milestone

Estimasi usaha: **S** (kecil), **M** (sedang), **L** (besar). Tiap milestone diakhiri dengan perintah verifikasi yang harus dijalankan dan hasilnya ditampilkan.

### M0 — Fondasi repo (S)

- [ ] Inisialisasi npm workspaces (`apps/api`, `apps/web`, `packages/core`, `packages/shared`), `tsconfig.base.json` (strict), ESLint, Prettier, Vitest.
- [ ] `apps/api`: Express minimal dengan `GET /health`, `config.ts` (zod), `pino`, penanganan error terpusat.
- [ ] Salin `AGENTS.md` ke root dan `docs/PRD.md`. Buat `docs/decisions/0000-template.md`.
- [ ] `Dockerfile` multi-stage dan `docker-compose.yml`.
- [ ] GitHub Actions: lint → typecheck → test → audit.

**DoD:** `npm run lint && npm run typecheck && npm test` hijau; `docker compose up` melayani `GET /health` → `200`; CI hijau.

### M1 — Core: baca/tulis docx dan spike kamus (M)

- [ ] `build-fixtures.ts` yang menghasilkan fixture F01–F13 (§14.2).
- [ ] `docx/open.ts`, `docx/extract.ts` (FR-E1–E7), `docx/styles.ts` (resolusi italic), `docx/save.ts` (FR-A8).
- [ ] Uji *round-trip* pada semua fixture. **[GERBANG FR-A10]** putuskan DOM vs string splicing. Tulis `docs/decisions/0002-xml-serialization.md`.
- [ ] `scripts/fetch-dictionaries.ts` mengunduh kamus hunspell-id dan menyimpan berkas lisensinya di `data/dict/`.
- [ ] `scripts/spike-nspell.ts` **[GERBANG KEPUTUSAN]**: muat `id_ID.aff/.dic` dengan nspell, uji Lampiran B.
  - Jika ≥ 95% kata valid lolos **dan** ≥ 90% kata salah ditandai → pakai `NspellEngine`.
  - Jika tidak → implementasikan `HunspellCliEngine` di balik interface `SpellEngine` dan ulangi uji.
  - Catat angka, kata yang gagal, dan keputusan di `docs/decisions/0001-spike-nspell.md`.

**DoD:** `npm test -w packages/core` hijau; round-trip lolos; ADR 0001 dan 0002 ada dan berisi angka hasil uji.

### M2 — Pipeline L0–L8 dan evaluation harness (L)

- [ ] `tokenizer.ts` (masking FR-T1, regex FR-T2).
- [ ] Layer L0–L8 sebagai modul terpisah dengan unit test tabel (≥ 10 kasus tiap layer).
- [ ] `pipeline/run.ts`: hitung `docFreq` dulu (satu putaran), lalu jalankan layer per token, hasilkan `Issue[]` dengan `id` stabil.
- [ ] `data/baku/tidak-baku.json` dari Lampiran A.
- [ ] `eval/`: dataset (§14.3), `make-typos.ts`, `run.ts` yang menghitung precision/recall total dan per layer.

**DoD:** `npm run eval` melaporkan precision `error` ≥ 0,85 dan recall (typo terdeteksi) ≥ 0,70 pada dataset; ringkasan ditempel di PR.

### M3 — Penerapan koreksi yang menjaga format (M)

- [ ] `docx/apply.ts` memenuhi FR-A1–A8 (diff minimal, `xml:space`, urutan belakang-ke-depan, tumpang tindih, verifikasi `stale`).
- [ ] Golden test: untuk tiap fixture, setelah penerapan, semua node di luar `<w:t>` yang ditargetkan identik dengan aslinya (bandingkan setelah kanonisasi).
- [ ] Uji khusus: `mempengaruhi` → `memengaruhi` melintasi tiga run (Lampiran D) dengan `<w:rPr>` ketiga run tidak berubah.
- [ ] Smoke test opsional: konversi hasil dengan `libreoffice --headless --convert-to pdf` sukses.

**DoD:** `npm run test:golden` hijau; tidak ada satu pun golden test yang menunjukkan `<w:rPr>` berubah.

### M4 — API, worker, glosarium (M)

- [ ] Semua endpoint §11 dengan skema zod dan tipe di `packages/shared`.
- [ ] `piscina` worker untuk check dan apply; `JobStore` dengan TTL dan pembersihan.
- [ ] Repository SQLite untuk glosarium, impor/ekspor `.txt`.
- [ ] Hardening §12.2 (batas ZIP, helmet, rate limit, header unduhan).
- [ ] Benchmark: fixture F12 (100 halaman) < 10 detik, RSS < 512 MB.

**DoD:** `npm test -w apps/api` hijau (supertest mencakup alur unggah → issues → apply → unduh, dan tiap kode error); benchmark memenuhi target.

### M5 — Antarmuka web (M)

- [ ] Layar §6.8, klien API bertipe, semua teks di `locales/id.ts`.
- [ ] Aksi per temuan dan massal, pintasan keyboard, state loading/error/kosong.
- [ ] Playwright: unggah → tinjau → terima satu saran dan abaikan satu → unduh; verifikasi berkas hasil.
- [ ] README: cara menjalankan lokal dan lewat Docker, batasan MVP (tanpa autentikasi).

**DoD:** `npm run e2e` hijau; pemeriksaan aksesibilitas dasar (fokus keyboard, label, kontras) lolos; README lengkap.

### M6 — V1.1 (L)

- [ ] SymSpell + daftar frekuensi (skrip `build-frequency.ts`, atribusi CC BY di `THIRD_PARTY_NOTICES.md`); peringkat saran berdasarkan jarak lalu frekuensi.
- [ ] Rule engine sederhana (`rules.json`) dengan satu aturan awal: kata fungsi ganda berurutan (*yang yang*, *di di*, *dan dan*, *untuk untuk*, *dengan dengan*, *dari dari*, *pada pada*) → `warning`, kategori `rule`.
- [ ] Mode komentar Word (FR-A11) dan *tracked changes* (FR-A12) dengan golden test dan uji buka di LibreOffice.
- [ ] (Opsional, berdasarkan eval) `STEM_FALLBACK`.

**DoD:** eval tidak turun dari baseline M2; golden test mode baru hijau.

### M7 — V2 (L)

- [ ] `services/ner` (FastAPI, Dockerfile, profil compose `ner`), implementasi `HttpNameDetector`, layer L9, uji degradasi saat layanan mati.
- [ ] Sorotan PDF (anotasi saja).
- [ ] Autentikasi dan workspace untuk glosarium.

**DoD:** eval dengan L9 aktif menurunkan false positive nama diri tanpa menurunkan recall lebih dari 2 poin.

---

## 14. Pengujian dan evaluasi

### 14.1 Piramida pengujian

| Level | Isi | Perintah |
|---|---|---|
| Unit | Tiap layer, tokenizer, diff minimal, resolusi style | `npm test` |
| Golden | Fixture docx → ekstraksi → apply → bandingkan XML | `npm run test:golden` |
| Integrasi | Endpoint API dengan `supertest` | `npm test -w apps/api` |
| Eval | Precision/recall pada dataset | `npm run eval` |
| E2E | Alur lengkap di browser | `npm run e2e` |
| Performa | Fixture F12 | `npm run bench` |

### 14.2 Fixture docx wajib

| ID | Kasus |
|---|---|
| F01 | Kata terpecah di 3 run berformat berbeda (Lampiran D) |
| F02 | Tabel, termasuk tabel bersarang |
| F03 | Header dan footer |
| F04 | Footnote dan endnote |
| F05 | Hyperlink yang berisi typo |
| F06 | Text box (`mc:AlternateContent`) |
| F07 | Miring lewat character style dan paragraph style |
| F08 | Field kompleks (nomor halaman/TOC) dan teks tersembunyi |
| F09 | `w:ins` dan `w:del` (`w:delText`) |
| F10 | Daftar bernomor dan heading |
| F11 | Dokumen `id-ID` dengan run `en-US` |
| F12 | Dokumen sintetis 100 halaman |
| F13 | Emoji (surrogate pair), tab, line break, NBSP di antara kata |

Fixture yang tidak bisa dibuat oleh paket `docx` (F06, F07, F08, F09) dibuat dengan menulis XML langsung lalu di-zip dengan `jszip`.

### 14.3 Dataset evaluasi

Format JSONL, satu objek per baris:

```json
{"id":"c-001","text":"Budi Santoso memakai framework Laravel untuk proyek PT Maju Jaya.","expected":[],"note":"nama + istilah asing, harus bersih"}
{"id":"t-001","text":"Pemerintah akan membangun jalan baru beerapa bulan lagi.","expected":[{"start":37,"end":44,"word":"beerapa","type":"typo"}]}
```

- Minimal **300 kalimat**: 150 bersih (padat nama orang, lembaga, istilah teknis, kata Inggris, akronim) dan 150 dengan typo hasil injeksi.
- Typo diinjeksi oleh `make-typos.ts`: hapus huruf, gandakan huruf, tukar dua huruf bersebelahan, ganti dengan huruf tetangga di keyboard QWERTY.
- Kalimat ditulis sendiri (sintetis) dan **ditinjau manusia**. Jangan menyalin teks berhak cipta.
- Definisi: **precision** = TP/(TP+FP) untuk temuan `error`; **recall** dihitung hanya pada typo yang punya kandidat jarak edit ≤ 2 (sistem memang sengaja tidak menandai yang lebih jauh).
- CI gagal jika precision atau recall turun lebih dari 2 poin dari baseline yang di-commit (`eval/baseline.json`).

---

## 15. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| nspell tidak mendukung sebagian aturan afiks `id_ID.aff` | Banyak kata berimbuhan dianggap salah | Gerbang M1; `HunspellCliEngine` di balik interface yang sama. |
| Serialisasi `xmldom` mengubah XML | Dokumen memicu *repair* di Word | Uji round-trip; cadangan string splicing (FR-A10). |
| Cakupan kamus untuk istilah baru atau serapan terbatas | False positive | Pipeline berlapis, L7 (frekuensi dokumen), glosarium, evaluasi berkala. |
| Typo konsisten ≥ 3 kali lolos di L7 | False negative | Diterima di MVP dan didokumentasikan. V1.1: tetap tandai bila ada kandidat jarak 1 dengan frekuensi korpus tinggi. |
| Stemmer meloloskan typo | False negative | Default mati; aktifkan hanya bila eval mendukung. |
| Struktur docx kompleks (field, text box, style bertingkat) | Salah baca atau salah tulis | Fixture F06–F09, kebijakan "jika ragu, jangan ubah" (FR-E6, FR-A7). |
| NER Indonesia kurang akurat | Veto keliru | Hanya sinyal tambahan, ambang skor 0,8, timeout dan degradasi mulus. |
| `node-symspell` tidak aktif dikembangkan | Bug atau memori besar | Pin exact, uji, siap diganti implementasi sendiri. |
| Lisensi kamus (LGPL-3.0) dan korpus (CC BY) | Kepatuhan | Simpan kamus sebagai berkas data terpisah, sertakan lisensi dan atribusi di `THIRD_PARTY_NOTICES.md`. Pemilik produk memastikan kepatuhan bila dirilis komersial. |
| Penggunaan KBBI Daring tanpa izin | Hukum | Dilarang di §0. |

## 16. Lisensi dan atribusi

`THIRD_PARTY_NOTICES.md` wajib berisi: hunspell-id (LGPL-3.0, sumber `shuLhan/hunspell-id`), kamus Inggris dari `dictionary-en` (sesuai lisensi paket), daftar frekuensi Leipzig Corpora (CC BY 4.0) bila dipakai, dan lisensi seluruh dependensi produksi (hasilkan dengan alat seperti `license-checker`). Pastikan lisensi seluruh dependensi produksi kompatibel dengan rencana distribusi.

## 17. Pertanyaan terbuka (keputusan pemilik produk)

Agen memakai nilai default di bawah ini kecuali pemilik produk mengubahnya.

| # | Pertanyaan | Default yang dipakai |
|---|---|---|
| 1 | Nama produk | EjaanCek |
| 2 | Perlu autentikasi di rilis pertama? | Tidak (lihat §12.2) |
| 3 | Frontend | React + Vite (sebagai asumsi) |
| 4 | Database | SQLite |
| 5 | Mode keluaran utama | Ganti langsung (komentar/tracked changes di V1.1) |
| 6 | Hosting | Self-host dengan Docker |

---

## Lampiran A — Seed `data/baku/tidak-baku.json`

Format: kunci = bentuk tidak baku (huruf kecil), nilai = bentuk baku. Seed ini **harus diverifikasi pemilik produk terhadap KBBI/EYD V sebelum rilis**. Agen tidak boleh menambah entri tanpa sumber, dan entri baru wajib `needsReview`.

```json
{
  "analisa": "analisis",
  "resiko": "risiko",
  "aktifitas": "aktivitas",
  "efektifitas": "efektivitas",
  "produktifitas": "produktivitas",
  "kreatifitas": "kreativitas",
  "kwitansi": "kuitansi",
  "kwalitas": "kualitas",
  "kwantitas": "kuantitas",
  "apotik": "apotek",
  "sholat": "salat",
  "nafas": "napas",
  "sekedar": "sekadar",
  "frekwensi": "frekuensi",
  "ijin": "izin",
  "hakekat": "hakikat",
  "praktek": "praktik",
  "nasehat": "nasihat",
  "silahkan": "silakan",
  "obyek": "objek",
  "subyek": "subjek",
  "trampil": "terampil",
  "ketrampilan": "keterampilan",
  "detil": "detail",
  "cidera": "cedera",
  "komplit": "komplet",
  "jaman": "zaman",
  "propinsi": "provinsi",
  "sistim": "sistem",
  "atlit": "atlet",
  "karir": "karier",
  "telpon": "telepon",
  "antri": "antre",
  "nomer": "nomor",
  "ekstrim": "ekstrem",
  "metoda": "metode",
  "azas": "asas",
  "tehnik": "teknik",
  "tehnologi": "teknologi",
  "merubah": "mengubah",
  "dirubah": "diubah",
  "mempengaruhi": "memengaruhi",
  "mensukseskan": "menyukseskan",
  "mengkonsumsi": "mengonsumsi",
  "standard": "standar",
  "hirarki": "hierarki",
  "prosentase": "persentase",
  "perduli": "peduli",
  "ambulan": "ambulans",
  "dimana": "di mana",
  "kemana": "ke mana",
  "disini": "di sini",
  "disana": "di sana",
  "diatas": "di atas",
  "dibawah": "di bawah",
  "didalam": "di dalam",
  "diluar": "di luar",
  "kedalam": "ke dalam"
}
```

## Lampiran B — Daftar uji gerbang kamus (M1)

**Kata valid (harus lolos, target ≥ 95%):**
memberdayakan, keterbukaannya, pertanggungjawaban, mempertanggungjawabkan, berkesinambungan, ketidakpastian, penyelenggaraan, dimaksudkan, menyelesaikan, kebijaksanaan, perekonomian, pembangunan, diselenggarakan, kepemimpinan, bermasyarakat, terdepan, mengakibatkan, ketergantungan, pemberdayaan, memperhatikan, pemerintahan, berpengalaman, kesejahteraan, mengembangkan, dipertimbangkan, penelitian, kemampuan, keputusan, dokumen, mengimplementasikan.

**Kata salah (harus ditandai, target ≥ 90%):**
beerapa, mengerjakn, pemerintahn, keputusn, pembangunann, dokumne, penelitan, sepertinyaa, dilakukakn, memperhtikan, kesejahteran, berpengalamn.

**Daftar tambahan (dicatat hasilnya, tidak masuk kriteria lulus):** kata ulang dan majemuk ber-tanda-hubung: anak-anak, buku-buku, sayur-mayur, perundang-undangan, berbalas-balasan, tiba-tiba, mata-mata, hati-hati.

Catatan: kata valid yang gagal karena kamus memang tidak memuatnya dicatat di ADR dan diputuskan pemilik produk (tambahkan ke kamus lokal bersumber atau terima sebagai false positive).

## Lampiran C — Contoh payload

`GET /api/v1/jobs/{id}/issues`:

```json
{
  "issues": [
    {
      "id": "b7c1f0e2a9d4",
      "partPath": "word/document.xml",
      "paragraphIndex": 12,
      "start": 37,
      "end": 44,
      "word": "beerapa",
      "context": "…membangun jalan baru beerapa bulan lagi.",
      "severity": "error",
      "category": "typo",
      "layer": "L8",
      "confidence": 0.9,
      "suggestions": ["beberapa"],
      "message": "Kemungkinan salah ketik."
    },
    {
      "id": "1d93aa40be77",
      "partPath": "word/document.xml",
      "paragraphIndex": 14,
      "start": 20,
      "end": 27,
      "word": "analisa",
      "context": "…hasil analisa data menunjukkan…",
      "severity": "warning",
      "category": "nonstandard",
      "layer": "L3",
      "confidence": 0.95,
      "suggestions": ["analisis"],
      "message": "Bentuk tidak baku. Bentuk baku: analisis."
    }
  ]
}
```

`POST /api/v1/jobs/{id}/apply`:

```json
{
  "mode": "replace",
  "fixes": [
    { "issueId": "b7c1f0e2a9d4", "replacement": "beberapa" },
    { "issueId": "1d93aa40be77", "replacement": "analisis" }
  ]
}
```

Respons:

```json
{
  "applied": ["b7c1f0e2a9d4", "1d93aa40be77"],
  "skipped": [],
  "downloadUrl": "/api/v1/jobs/3f2a…/download"
}
```

## Lampiran D — Contoh kata terpecah di beberapa run (fixture F01)

Teks paragraf: `Kami mempengaruhi hasil.`

```xml
<w:p>
  <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Kami mem</w:t></w:r>
  <w:r><w:rPr><w:i/></w:rPr><w:t>pengaruh</w:t></w:r>
  <w:r><w:t>i hasil.</w:t></w:r>
</w:p>
```

Temuan: `mempengaruhi` pada `[5, 17)` → saran `memengaruhi`. Diff minimal menghapus satu karakter `p` (indeks 8). Hasil yang benar:

```xml
<w:p>
  <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Kami mem</w:t></w:r>
  <w:r><w:rPr><w:i/></w:rPr><w:t>engaruh</w:t></w:r>
  <w:r><w:t>i hasil.</w:t></w:r>
</w:p>
```

Ketiga `<w:rPr>` (tebal, miring, polos) tidak berubah sedikit pun. Inilah perilaku yang diuji golden test M3.

## Lampiran E — Penanda nama diri (L5)

Gelar dan sapaan: Bapak, Pak, Ibu, Bu, Sdr., Sdri., Saudara, Saudari, Tn., Ny., Nn., Dr., Dra., Drs., Prof., Ir., H., Hj., KH, Ust., Kol., Mayor, Kapt., Brigjen, Letjen, Jenderal.

Badan usaha dan wilayah: PT, CV, UD, Jl., Jalan, Kab., Kec., Desa.

Aturan: token tepat setelah penanda dianggap nama diri dan dilewati (L5), meskipun diketik huruf kecil. Daftar ini disimpan sebagai konfigurasi (`data/names/markers.json`), bukan hard-coded.
