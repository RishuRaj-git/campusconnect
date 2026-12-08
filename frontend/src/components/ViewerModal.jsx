import { useEffect, useRef, useState } from 'react';

export const fileKind = (name = '') => {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  return 'other';
};

// In-house viewer. PDFs/images render through OUR backend stream endpoint
// (correct inline Content-Type, same origin → zero CORS/CSP/worker issues).
// { file: { url, name }, onSave (optional download fn), onClose }
export default function ViewerModal({ file, onSave, onClose }) {
  const [closing, setClosing] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const closingRef = useRef(false);
  const timerRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => { setLoaded(false); }, [file?.url]);

  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    timerRef.current = setTimeout(() => onCloseRef.current?.(), 170); // let pop-out finish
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
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-5" role="dialog" aria-modal="true">
      <div className={`absolute inset-0 bg-slate-950/80 backdrop-blur-sm ${closing ? 'anim-fade-out' : 'anim-fade-in'}`} onClick={close} />
      <div className={`relative w-full ${kind === 'pdf' ? 'max-w-4xl' : 'max-w-2xl'} max-h-[94vh] flex flex-col card !p-3 sm:!p-4 ${closing ? 'pop-out' : 'pop-in'}`}>
        <div className="flex items-center gap-2 mb-2.5">
          <div className="min-w-0 flex-1">
            <h3 className="font-bold text-sm truncate">{file.title || file.name}</h3>
            {file.title && file.name && file.title !== file.name && (
              <p className="text-[11px] opacity-60 truncate">{file.name}</p>
            )}
          </div>
          {kind === 'pdf' && (
            <a href={file.url} target="_blank" rel="noopener noreferrer" className="btn-ghost text-xs !py-1.5 !px-2.5 shrink-0">
              Full screen ⤢
            </a>
          )}
          {onSave && <button className="btn-primary text-xs !py-1.5 !px-3 shrink-0" onClick={onSave}>⬇ Save</button>}
          <button className="btn-ghost text-xs !py-1.5 !px-2.5 shrink-0" onClick={close} aria-label="Close preview">✕</button>
        </div>
        <div className="relative overflow-auto rounded-xl bg-slate-100 dark:bg-slate-950 min-h-[55vh] max-h-[80vh] border border-slate-200/70 dark:border-slate-800">
          {!loaded && (kind === 'pdf' || kind === 'image') && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm opacity-70 pointer-events-none">
              <div className="w-7 h-7 rounded-full border-2 border-brand-500 border-t-transparent animate-spin" />
              <span>Loading document…</span>
            </div>
          )}
          {kind === 'image' && (
            <img src={file.url} alt={file.name} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)} className="w-full max-h-[80vh] object-contain" />
          )}
          {kind === 'pdf' && (
            <iframe src={file.url} title={file.name} onLoad={() => setLoaded(true)} className="w-full h-[76vh] rounded-xl bg-white" />
          )}
          {kind === 'other' && (
            <div className="p-8 text-center text-sm">
              <p className="text-3xl mb-2">📄</p>
              <p className="opacity-70">No in-app preview for this file type.</p>
              {onSave
                ? <button className="btn-primary text-sm mt-3" onClick={onSave}>Save to device ⬇</button>
                : <p className="opacity-60 mt-1">Use Save to view it on your device.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
