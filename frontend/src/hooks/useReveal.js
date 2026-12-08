import { useEffect } from 'react';

// Scroll reveal: adds `.in` to every `.reveal` element as it enters the viewport.
// Only inspects added nodes that contain `.reveal` elements so frequent DOM
// updates (countdown ticks, chat bubbles) never trigger full-document queries.
export default function useReveal() {
  useEffect(() => {
    const observed = new WeakSet();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('in');
          io.unobserve(e.target);
        }
      }
    }, { threshold: 0.08, rootMargin: '0px 0px -24px 0px' });

    const observeNode = (el) => {
      if (!observed.has(el) && !el.classList.contains('in')) {
        observed.add(el);
        io.observe(el);
      }
    };

    const scan = (root = document) => {
      root.querySelectorAll('.reveal:not(.in)').forEach(observeNode);
    };
    scan();

    let timer = null;
    const pendingRoots = new Set();
    const flush = () => {
      timer = null;
      for (const el of pendingRoots) {
        if (!el.isConnected) continue;
        if (el.classList?.contains('reveal')) observeNode(el);
        if (el.querySelectorAll) scan(el);
      }
      pendingRoots.clear();
    };

    const mo = new MutationObserver((mutations) => {
      let found = false;
      for (const m of mutations) {
        for (const node of m.addedNodes) {
          if (node.nodeType !== 1) continue;
          if (node.classList?.contains('reveal') || (node.querySelector && node.querySelector('.reveal:not(.in)'))) {
            pendingRoots.add(node);
            found = true;
          }
        }
      }
      if (found && !timer) {
        timer = setTimeout(flush, 50);
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      if (timer) clearTimeout(timer);
      pendingRoots.clear();
      mo.disconnect();
      io.disconnect();
    };
  }, []);
}
