import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const PROD_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const DEV_CSP = [
  "default-src 'none'",
  "script-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "connect-src 'self' ws: wss:",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  "frame-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function cspMetaPlugin() {
  return {
    name: 'inject-csp-meta',
    transformIndexHtml(html, ctx) {
      const policy = ctx?.server ? DEV_CSP : PROD_CSP;
      const metaTag = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
      return html.replace('<!-- CSP_META_PLACEHOLDER -->', metaTag);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cspMetaPlugin()],
});
