/**
 * Robust HTML Sanitizer & Normalizer for Editorial Blog Articles
 * Specifically engineered to clean messy clipboard pastes from Google Docs,
 * Microsoft Word, Notion, and web articles.
 *
 * Guarantees:
 * 1. Zero executable script injection or unsafe attributes.
 * 2. Normalizes non-standard tags into semantic HTML.
 * 3. Strips unsightly inline styles (mso-*, font-family, pt font sizes).
 * 4. Preserves headings, bold, italic, lists, quotes, tables, and images.
 */

const ALLOWED_TAGS = new Set([
  'H1',
  'H2',
  'H3',
  'H4',
  'P',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'DEL',
  'STRIKE',
  'UL',
  'OL',
  'LI',
  'BLOCKQUOTE',
  'A',
  'IMG',
  'FIGURE',
  'FIGCAPTION',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'TH',
  'TD',
  'HR',
  'BR',
]);

/**
 * Sanitizes and normalizes pasted HTML into clean, semantic article markup.
 */
export function sanitizeArticleHtml(dirtyHtml: string): string {
  if (!dirtyHtml || typeof window === 'undefined') return '';

  const parser = new DOMParser();
  const doc = parser.parseFromString(dirtyHtml, 'text/html');

  // Remove dangerous nodes completely
  const dangerousSelectors = [
    'script',
    'style',
    'meta',
    'link',
    'object',
    'embed',
    'iframe',
    'form',
    'input',
    'textarea',
    'button',
    'svg',
    'xml',
  ];
  dangerousSelectors.forEach((sel) => {
    doc.querySelectorAll(sel).forEach((el) => el.remove());
  });

  // Clean elements recursively
  cleanNode(doc.body);

  return doc.body.innerHTML;
}

function cleanNode(node: Node) {
  const children = Array.from(node.childNodes);

  for (const child of children) {
    if (child.nodeType === Node.COMMENT_NODE) {
      child.remove();
      continue;
    }

    if (child.nodeType === Node.TEXT_NODE) {
      continue;
    }

    if (child.nodeType === Node.ELEMENT_NODE) {
      const el = child as HTMLElement;
      const tagName = el.tagName.toUpperCase();

      // If tag is not allowed, replace with its text/children
      if (!ALLOWED_TAGS.has(tagName)) {
        // If div or span, unwrap its children into parent
        if (tagName === 'DIV' || tagName === 'SPAN' || tagName === 'SECTION' || tagName === 'ARTICLE') {
          cleanNode(el);
          while (el.firstChild) {
            el.parentNode?.insertBefore(el.firstChild, el);
          }
          el.remove();
        } else {
          el.remove();
        }
        continue;
      }

      // Strip dangerous attributes (e.g. onerror, onclick, style, id, etc.)
      const attrs = Array.from(el.attributes);
      for (const attr of attrs) {
        const attrName = attr.name.toLowerCase();

        // Strip any event handler
        if (attrName.startsWith('on')) {
          el.removeAttribute(attr.name);
          continue;
        }

        // Strip inline styles to prevent broken fonts/colors from Word/Google Docs
        if (attrName === 'style' || attrName === 'class' || attrName === 'id') {
          el.removeAttribute(attr.name);
          continue;
        }

        // Validate links
        if (tagName === 'A' && attrName === 'href') {
          const href = attr.value.trim().toLowerCase();
          if (
            href.startsWith('javascript:') ||
            href.startsWith('data:') ||
            href.startsWith('vbscript:')
          ) {
            el.removeAttribute('href');
          } else {
            el.setAttribute('target', '_blank');
            el.setAttribute('rel', 'noopener noreferrer');
          }
          continue;
        }

        // Validate images
        if (tagName === 'IMG' && attrName === 'src') {
          const src = attr.value.trim();
          if (src.toLowerCase().startsWith('javascript:')) {
            el.remove();
          }
          continue;
        }

        // Keep only safe attributes: href, src, alt, title, colspan, rowspan
        const safeAttrs = ['href', 'src', 'alt', 'title', 'colspan', 'rowspan'];
        if (!safeAttrs.includes(attrName)) {
          el.removeAttribute(attr.name);
        }
      }

      // Tag normalization
      if (tagName === 'B') {
        const strong = document.createElement('strong');
        strong.innerHTML = el.innerHTML;
        el.replaceWith(strong);
        cleanNode(strong);
        continue;
      }

      if (tagName === 'I') {
        const em = document.createElement('em');
        em.innerHTML = el.innerHTML;
        el.replaceWith(em);
        cleanNode(em);
        continue;
      }

      cleanNode(el);
    }
  }
}
