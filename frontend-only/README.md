# EjaanCek DJPb — Versi 100% Frontend (Client-Side)

Versi ini menjalankan **seluruh** pemindaian EYD V / KBBI / daftar istilah DJPb, ekstraksi dokumen `.docx` & `.pdf`, serta ekspor komentar Word (`word/comments.xml`), laporan DOCX, dan anotasi PDF (`/Highlight` + `/Contents`) **sepenuhnya di browser pengguna**.

Tidak ada backend server dan tidak ada dokumen atau teks dinas yang dikirim keluar dari perangkat pengguna. Meskipun demikian, sesuai tata kelola keamanan informasi, pengguna **dilarang memproses dokumen berklasifikasi Rahasia atau Sangat Rahasia** pada aplikasi ini.

## Kontrol Keamanan Bawaan
- **Anti-XSS & Sanitasi DOCX**: `renderAltChunks: false`, sanitasi pasca-render DOM/CSS (`src/utils/domSanitizer.js`), pemblokiran hyperlink `javascript:`, serta rendering teks melalui Text Node React (`<Nomor Surat>` tetap utuh).
- **Anti-Eksfiltrasi (*Defense in Depth*)**: Content Security Policy ketat (`script-src 'self'`, `connect-src 'self'`, `frame-src 'none'`, `object-src 'none'`) pada hasil build HTML serta konfigurasi header statis (`public/_headers` dan `vercel.json`).
- **Komputer Bersama**: tanpa `localStorage`/`sessionStorage`/`IndexedDB`/cookie, `spellCheck={false}` & `autoComplete="off"`, tombol *Bersihkan Sesi*, auto-clear setelah 15 menit tidak aktif, serta pembersihan saat `pagehide`.
- **Nol Tracker & Supply Chain**: seluruh library, kamus lokal (`public/dict/`), dan aset dibundel lokal tanpa CDN/tracker eksternal; gunakan `npm ci` dengan `package-lock.json`.
- **Anti Browser Hang (Client-Side DoS)**: eksekusi di dedicated Web Worker dengan timeout 25 detik + tombol *Batalkan*, proteksi ZIP bomb (50 MB / rasio maks. 100×), batas 100 halaman PDF, batas 3.000 temuan / 5.000 paragraf, serta lazy rendering canvas PDF.

## Menjalankan Secara Lokal

```bash
cd frontend-only
npm ci
npm run dev
```

## Pengujian, Build & Audit Keamanan

```bash
npm run lint
npm test
npm run build
npm run audit:security
```

Hasil build statis berada di folder `dist/` dan dapat langsung di-host di static hosting mana pun (Cloudflare Pages, Vercel, Netlify, GitHub Pages, atau intranet statis).
