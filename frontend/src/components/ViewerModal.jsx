import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const PdfCanvasViewer = lazy(() => import('./PdfCanvasViewer'));

export const fileKind = (name = '') => {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  return 'other';
};

// Full-viewport portal viewer: renders directly into document.body so ancestor
// transforms (e.g. page-enter) never clip or trap it behind the navbar, and
// uses PdfCanvasViewer so PDFs render crisply on Android Chrome & iOS Safari.
export default function ViewerModal({ file, onSave, onClose }) {
  const [closing, setClosing] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const closingRef = useRef(false);
  const timerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => { setImgLoaded(false); }, [file?.url]);

  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timerRef.current = setTimeout(() => onCloseRef.current?.(), 170);
  };

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', esc);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', esc);
      document.body.style.overflow = prevOverflow;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (!file) return null;
  const kind = fileKind(file.name);

  const modal = (
    <div
      className="fixed inset-0 z-[9999] flex items-stretch sm:items-center justify-center p-0 sm:p-5 h-[100dvh] w-screen"
      role="dialog"
      aria-modal="true"
      aria-label={file.title || file.name || 'Document viewer'}
    >
      <div
        className={`absolute inset-0 bg-slate-950/85 backdrop-blur-sm ${closing ? 'anim-fade-out' : 'anim-fade-in'}`}
        onClick={close}
      />

      <div
        className={`relative z-10 w-full flex flex-col bg-white dark:bg-slate-900 border-0 sm:border border-slate-200/80 dark:border-slate-800 shadow-2xl overflow-hidden ${
          kind === 'pdf'
            ? 'h-[100dvh] sm:h-[90dvh] sm:max-w-4xl rounded-none sm:rounded-2xl'
            : 'h-[100dvh] sm:h-auto sm:max-h-[90dvh] sm:max-w-3xl rounded-none sm:rounded-2xl'
        } ${closing ? 'pop-out' : 'pop-in'}`}
      >
        {/* Top bar — always visible, mobile-first tap targets */}
        <div className="flex items-center gap-2 px-3 py-2.5 sm:px-4 sm:py-3 border-b border-slate-200/80 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shrink-0">
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-sm sm:text-base truncate leading-tight">
              {file.title || file.name}
            </h3>
            {file.title && file.name && file.title !== file.name && (
              <p className="text-[11px] opacity-60 truncate">{file.name}</p>
            )}
          </div>
          {kind === 'pdf' && (
            <a
              href={file.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-ghost text-xs !px-2.5 !py-2 shrink-0"
              title="Open in new tab"
            >
              <span className="hidden sm:inline">Open </span>⤢
            </a>
          )}
          {onSave && (
            <button
              type="button"
              className="btn-primary text-xs !px-3 !py-2 shrink-0"
              onClick={onSave}
            >
              ⬇ Save
            </button>
          )}
          <button
            type="button"
            className="btn-ghost text-sm !px-3 !py-1.5 shrink-0 font-semibold"
            onClick={close}
            aria-label="Close preview"
          >
            ✕
          </button>
        </div>

        {/* Viewer body */}
        <div className="relative flex-1 min-h-0 flex flex-col bg-slate-100 dark:bg-slate-950">
          {kind === 'pdf' && (
            <Suspense
              fallback={
                <div className="flex-1 flex flex-col items-center justify-center gap-2.5 text-sm opacity-75">
                  <div className="w-8 h-8 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
                  <span>Preparing PDF reader…</span>
                </div>
              }
            >
              <PdfCanvasViewer url={file.url} onSave={onSave} />
            </Suspense>
          )}

          {kind === 'image' && (
            <div className="relative flex-1 min-h-[50vh] overflow-auto overscroll-contain flex items-center justify-center p-2 sm:p-4">
              {!imgLoaded && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm opacity-70 pointer-events-none">
                  <div className="w-7 h-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
                  <span>Loading image…</span>
                </div>
              )}
              <img
                src={file.url}
                alt={file.name}
                onLoad={() => setImgLoaded(true)}
                onError={() => setImgLoaded(true)}
                className="max-w-full max-h-[82dvh] object-contain rounded-lg"
              />
            </div>
          )}

          {kind === 'other' && (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-sm">
              <p className="text-3xl mb-2">📄</p>
              <p className="opacity-70">No in-app preview for this file type.</p>
              {onSave
                ? <button type="button" className="btn-primary text-sm mt-3" onClick={onSave}>Save to device ⬇</button>
                : <p className="opacity-60 mt-1">Use Save to view it on your device.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
