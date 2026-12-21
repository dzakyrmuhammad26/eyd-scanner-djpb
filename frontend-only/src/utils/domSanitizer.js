const DANGEROUS_ELEMENTS_SELECTOR =
  'iframe, script, object, embed, applet, base, meta, link, form, input, button, textarea, select, foreignObject, noscript';

const SAFE_DATA_IMAGE_REGEX = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=\s]+$/i;
const SAFE_HREF_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

function stripControlAndWhitespace(str) {
  let out = '';
  for (let i = 0; i < str.length; i += 1) {
    if (str.charCodeAt(i) > 0x20) {
      out += str[i];
    }
  }
  return out;
}

/**
 * Memeriksa apakah nilai atribut href aman (tidak mengandung javascript:, vbscript:, data:, dll.).
 */
export function isSafeHref(rawHref) {
  if (!rawHref || typeof rawHref !== 'string') return false;
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('#')) return true;

  // Hilangkan karakter kontrol/whitespace tersembunyi sebelum pengecekan skema
  const normalized = stripControlAndWhitespace(trimmed);
  try {
    const parsed = new URL(normalized, 'https://placeholder.invalid');
    if (parsed.origin === 'https://placeholder.invalid' && !/^[a-z][a-z0-9+.-]*:/i.test(normalized)) {
      return false;
    }
    return SAFE_HREF_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Memeriksa apakah sumber gambar berasal dari data URI bitmap lokal dokumen atau blob same-origin.
 * Menolak URL eksternal (anti tracking pixel) dan SVG data URI (anti script tersembunyi).
 */
export function isSafeImageUrl(rawUrl, currentOrigin = '') {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;

  if (SAFE_DATA_IMAGE_REGEX.test(trimmed)) {
    return true;
  }

  if (trimmed.toLowerCase().startsWith('blob:')) {
    if (!currentOrigin) return true;
    return trimmed.startsWith(`blob:${currentOrigin}/`);
  }

  return false;
}

/**
 * Membersihkan CSS hasil konversi DOCX dari @import, expression(), behavior,
 * serta url(...) eksternal yang dapat digunakan untuk eksfiltrasi data.
 */
export function sanitizeCssText(cssText) {
  if (!cssText || typeof cssText !== 'string') return '';

  return cssText
    .replace(/@import\b[^;]*(?:;|$)/gi, '')
    .replace(/expression\s*\([^)]*\)/gi, 'none')
    .replace(/(?:-moz-binding|behavior)\s*:[^;]*(?:;|$)/gi, '')
    .replace(/url\s*\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, _quote, innerUrl) => {
      if (isSafeImageUrl(innerUrl)) {
        return match;
      }
      return 'none';
    });
}

/**
 * Sanitasi DOM pasca-render dari docx-preview untuk menutup vektor XSS:
 * - Hapus iframe/script/object/embed/form/foreignObject
 * - Hapus seluruh event handler (on*) dan atribut berbahaya (srcdoc, formaction)
 * - Validasi href pada <a> dan src/href pada gambar
 * - Bersihkan <style> dan inline style dari url() eksternal / @import
 */
export function sanitizeDocxRenderedContainer(containerEl) {
  if (!containerEl || typeof containerEl.querySelectorAll !== 'function') return;

  const currentOrigin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';

  const dangerousNodes = containerEl.querySelectorAll(DANGEROUS_ELEMENTS_SELECTOR);
  dangerousNodes.forEach((node) => node.remove());

  const allNodes = containerEl.querySelectorAll('*');
  allNodes.forEach((el) => {
    const tag = el.tagName ? el.tagName.toLowerCase() : '';

    if (el.attributes) {
      const attrs = Array.from(el.attributes);
      for (const attr of attrs) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on') || name === 'srcdoc' || name === 'formaction' || name === 'action') {
          el.removeAttribute(attr.name);
        }
      }
    }

    if (tag === 'style') {
      el.textContent = sanitizeCssText(el.textContent || '');
      return;
    }

    const inlineStyle = el.getAttribute?.('style');
    if (inlineStyle && /(?:url\s*\(|@import|expression\s*\(|behavior|-moz-binding)/i.test(inlineStyle)) {
      el.setAttribute('style', sanitizeCssText(inlineStyle));
    }

    if (tag === 'a') {
      const href = el.getAttribute('href');
      if (!isSafeHref(href)) {
        el.removeAttribute('href');
      } else if (!href.trim().startsWith('#')) {
        el.setAttribute('rel', 'noopener noreferrer');
        el.setAttribute('target', '_blank');
      }
    }

    if (tag === 'img' || tag === 'image') {
      for (const attrName of ['src', 'href', 'xlink:href']) {
        const val = el.getAttribute(attrName);
        if (val !== null && !isSafeImageUrl(val, currentOrigin)) {
          el.removeAttribute(attrName);
        }
      }
    }
  });
}
