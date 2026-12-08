import { useEffect, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function PdfPage({ pdf, pageNumber, containerWidth, zoom, scrollRoot, onVisible }) {
  const wrapRef = useRef(null);
  const canvasRef = useRef(null);
  const [inView, setInView] = useState(pageNumber <= 2);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [rendered, setRendered] = useState(false);

  // Render pages lazily when near the viewport so large PDFs open fast on mobile
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setInView(true);
          if (entry.intersectionRatio >= 0.35) onVisible(pageNumber);
        }
      },
      { root: scrollRoot || null, rootMargin: '450px 0px', threshold: [0, 0.35] }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [pageNumber, scrollRoot, onVisible]);

  useEffect(() => {
    if (!pdf || !inView || !containerWidth) return;
    let cancelled = false;
    let renderTask = null;

    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const targetCssWidth = Math.max(240, containerWidth - 16) * zoom;
        const scale = targetCssWidth / baseViewport.width;
        const viewport = page.getViewport({ scale });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);

        setSize({ w: Math.floor(viewport.width), h: Math.floor(viewport.height) });

        const canvas = canvasRef.current;
        if (!canvas) return;
        const ctx = canvas.getContext('2d', { alpha: false });
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, viewport.width, viewport.height);

        renderTask = page.render({ canvasContext: ctx, viewport });
        await renderTask.promise;
        if (!cancelled) setRendered(true);
      } catch (err) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          console.error(`PDF page ${pageNumber} render failed:`, err);
        }
      }
    })();

    return () => {
      cancelled = true;
      if (renderTask) {
        try { renderTask.cancel(); } catch { /* ignore cancel race */ }
      }
    };
  }, [pdf, pageNumber, inView, containerWidth, zoom]);

  const fallbackHeight = Math.round(Math.max(240, containerWidth - 16) * 1.414 * zoom);

  return (
    <div
      ref={wrapRef}
      className="relative mx-auto bg-white shadow-md rounded-lg overflow-hidden shrink-0"
      style={{
        width: size.w ? `${size.w}px` : `${Math.round(Math.max(240, containerWidth - 16) * zoom)}px`,
        minHeight: size.h ? `${size.h}px` : `${fallbackHeight}px`
      }}
    >
      <canvas ref={canvasRef} className="block" />
      {!rendered && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-100 text-slate-400 text-xs">
          Page {pageNumber}…
        </div>
      )}
    </div>
  );
}

export default function PdfCanvasViewer({ url, onSave }) {
  const scrollRef = useRef(null);
  const [scrollRoot, setScrollRoot] = useState(null);
  const [containerWidth, setContainerWidth] = useState(0);
  const [pdf, setPdf] = useState(null);
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Track exact container width (adapts smoothly to phone portrait/landscape & desktop)
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    setScrollRoot(el);
    const update = () => setContainerWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  // Load PDF bytes from our authenticated same-origin stream
  useEffect(() => {
    if (!url) return;
    const ctrl = new AbortController();
    let loadedDoc = null;
    setLoading(true);
    setError('');
    setPdf(null);
    setNumPages(0);
    setCurrentPage(1);
    setZoom(1);

    (async () => {
      try {
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) {
          let msg = 'Could not load PDF.';
          try {
            const j = await res.json();
            if (j?.error) msg = j.error;
          } catch { /* non-JSON error */ }
          throw new Error(msg);
        }
        const buf = await res.arrayBuffer();
        if (ctrl.signal.aborted) return;
        const task = getDocument({ data: new Uint8Array(buf) });
        loadedDoc = await task.promise;
        if (ctrl.signal.aborted) {
          loadedDoc.destroy();
          return;
        }
        setPdf(loadedDoc);
        setNumPages(loadedDoc.numPages);
      } catch (err) {
        if (!ctrl.signal.aborted) {
          setError(err?.message || 'Could not display this PDF.');
        }
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    })();

    return () => {
      ctrl.abort();
      if (loadedDoc) loadedDoc.destroy();
    };
  }, [url]);

  const zoomOut = () => setZoom((z) => Math.max(0.75, Math.round((z - 0.25) * 100) / 100));
  const zoomIn = () => setZoom((z) => Math.min(2.5, Math.round((z + 0.25) * 100) / 100));
  const resetZoom = () => setZoom(1);

  return (
    <div className="flex flex-col h-full w-full min-h-0">
      {/* Compact touch-friendly zoom & page bar */}
      {numPages > 0 && (
        <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200/70 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 text-xs shrink-0">
          <span className="font-semibold tabular-nums opacity-80">
            Page {currentPage} / {numPages}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={zoomOut}
              disabled={zoom <= 0.75}
              className="btn-ghost !px-2.5 !py-1 text-xs disabled:opacity-40"
              aria-label="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              onClick={resetZoom}
              className="btn-ghost !px-2 !py-1 text-xs tabular-nums min-w-[3.2rem]"
              title="Reset to fit width"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={zoomIn}
              disabled={zoom >= 2.5}
              className="btn-ghost !px-2.5 !py-1 text-xs disabled:opacity-40"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        </div>
      )}

      {/* Scrollable multi-page canvas area */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto overscroll-contain bg-slate-200/80 dark:bg-slate-950 p-2 sm:p-3 space-y-3"
      >
        {loading && (
          <div className="h-full min-h-[45vh] flex flex-col items-center justify-center gap-2.5 text-sm opacity-75">
            <div className="w-8 h-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
            <span>Loading PDF…</span>
          </div>
        )}

        {!loading && error && (
          <div className="h-full min-h-[45vh] flex flex-col items-center justify-center text-center p-6 gap-3">
            <p className="text-3xl">📄</p>
            <p className="text-sm font-medium max-w-xs">{error}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {onSave && (
                <button type="button" className="btn-primary text-sm !py-1.5" onClick={onSave}>
                  ⬇ Save PDF
                </button>
              )}
              <a href={url} target="_blank" rel="noopener noreferrer" className="btn-ghost text-sm !py-1.5">
                Open in browser ⤢
              </a>
            </div>
          </div>
        )}

        {!loading && !error && pdf && containerWidth > 0 && Array.from({ length: numPages }, (_, i) => (
          <PdfPage
            key={`${i + 1}`}
            pdf={pdf}
            pageNumber={i + 1}
            containerWidth={containerWidth}
            zoom={zoom}
            scrollRoot={scrollRoot}
            onVisible={setCurrentPage}
          />
        ))}
      </div>
    </div>
  );
}
