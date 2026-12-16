import { useEffect } from 'react';

// Dynamic <title>, meta description, canonical URL, OpenGraph & Twitter tags per route
// so crawlers and social link previews accurately index each page.
const BASE = 'CampusConnect';

function upsertMeta(selector, attrName, attrValue, content) {
  let el = document.querySelector(selector);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

export function usePageMeta({ title, description, noindex = false } = {}) {
  useEffect(() => {
    const fullTitle = title ? `${title} | ${BASE}` : `${BASE} — CUSB Student Hub, PYQs & Notices AI`;
    document.title = fullTitle;

    if (description) {
      upsertMeta('meta[name="description"]', 'name', 'description', description);
      upsertMeta('meta[property="og:description"]', 'property', 'og:description', description);
      upsertMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description);
    }

    upsertMeta('meta[property="og:title"]', 'property', 'og:title', fullTitle);
    upsertMeta('meta[name="twitter:title"]', 'name', 'twitter:title', fullTitle);

    if (typeof window !== 'undefined' && window.location) {
      const canonicalUrl = `${window.location.origin}${window.location.pathname}`;
      let canonical = document.querySelector('link[rel="canonical"]');
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.setAttribute('rel', 'canonical');
        document.head.appendChild(canonical);
      }
      canonical.setAttribute('href', canonicalUrl);
      upsertMeta('meta[property="og:url"]', 'property', 'og:url', canonicalUrl);
      const imageUrl = `${window.location.origin}/og-image.jpg`;
      upsertMeta('meta[property="og:image"]', 'property', 'og:image', imageUrl);
      upsertMeta('meta[name="twitter:image"]', 'name', 'twitter:image', imageUrl);
    }

    upsertMeta(
      'meta[name="robots"]',
      'name',
      'robots',
      noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1'
    );
  }, [title, description, noindex]);
}
