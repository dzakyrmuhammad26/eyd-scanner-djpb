import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.join(__dirname, '../dist');

const BANNED_THIRD_PARTY_PATTERNS = [
  /googletagmanager\.com/i,
  /google-analytics\.com/i,
  /clarity\.ms/i,
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
  /cdnjs\.cloudflare\.com/i,
];

function fail(message) {
  console.error(`[SECURITY AUDIT FAILED] ${message}`);
  process.exit(1);
}

if (!existsSync(distDir)) {
  fail('Folder dist/ tidak ditemukan. Jalankan "npm run build" terlebih dahulu.');
}

// 1. Verifikasi index.html: CSP ketat & nol aset eksternal
const indexPath = path.join(distDir, 'index.html');
if (!existsSync(indexPath)) fail('dist/index.html tidak ditemukan.');
const indexHtml = readFileSync(indexPath, 'utf8');

if (!indexHtml.includes('http-equiv="Content-Security-Policy"')) {
  fail('Meta Content-Security-Policy tidak ditemukan di dist/index.html.');
}
for (const requiredDirective of [
  "script-src 'self'",
  "connect-src 'self'",
  "frame-src 'none'",
  "object-src 'none'",
]) {
  if (!indexHtml.includes(requiredDirective)) {
    fail(`Directive CSP wajib "${requiredDirective}" tidak ditemukan di dist/index.html.`);
  }
}
if (/script-src[^;]*'unsafe-inline'/i.test(indexHtml)) {
  fail("CSP produksi tidak boleh mengizinkan 'unsafe-inline' pada script-src.");
}
if (/<(?:script|link)\b[^>]*(?:src|href)=["']https?:\/\//i.test(indexHtml)) {
  fail('Ditemukan tag <script> atau <link> eksternal di dist/index.html.');
}

// 2. Verifikasi kamus lokal & security headers ikut terbundel
for (const requiredFile of ['dict/id-id.trie', 'dict/en-us.trie.gz', '_headers']) {
  const fullPath = path.join(distDir, requiredFile);
  if (!existsSync(fullPath) || statSync(fullPath).size === 0) {
    fail(`Berkas wajib "${requiredFile}" tidak ditemukan atau kosong di dist/.`);
  }
}

// 3. Audit seluruh aset JS/CSS di dist/assets/ untuk memastikan nol tracker / CDN pihak ketiga
const assetsDir = path.join(distDir, 'assets');
if (existsSync(assetsDir)) {
  const files = readdirSync(assetsDir).filter((f) => /\.(?:js|mjs|css)$/i.test(f));
  for (const file of files) {
    const content = readFileSync(path.join(assetsDir, file), 'utf8');
    for (const pattern of BANNED_THIRD_PARTY_PATTERNS) {
      if (pattern.test(content)) {
        fail(`Ditemukan referensi pihak ketiga (${pattern}) pada dist/assets/${file}.`);
      }
    }
  }
}

console.log('[SECURITY AUDIT PASSED] CSP ketat, nol tracker/CDN eksternal, dan seluruh aset dibundel lokal.');
