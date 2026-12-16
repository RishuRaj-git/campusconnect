import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';

const ShareCtx = createContext(null);

function sanitizePathOrUrl(pathOrUrl) {
  if (typeof pathOrUrl !== 'string') return '/';
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return '/';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URLs
  }
  return '/';
}

function buildAbsoluteShareUrl(pathOrUrl) {
  const safe = sanitizePathOrUrl(pathOrUrl);
  if (safe.startsWith('http://') || safe.startsWith('https://')) return safe;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}${safe}`;
  }
  return `https://campusconnect-mlfb.onrender.com${safe}`;
}

function cleanText(val, maxLen = 280) {
  return String(val || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function buildShareCopy(payload) {
  const shareUrl = buildAbsoluteShareUrl(payload?.path || '/');
  const title = cleanText(payload?.title || 'CampusConnect — CUSB Campus Hub', 180);
  const badge = cleanText(payload?.badge || 'CampusConnect', 40);
  const meta = cleanText(payload?.meta || '', 120);
  const text = cleanText(payload?.text || '', 260);
  const deadline = cleanText(payload?.deadline || '', 80);

  const lines = [
    `*${title}*`,
    deadline ? `Deadline: ${deadline}` : meta ? meta : '',
    text ? `\n${text}` : '',
    `\nOpen on CampusConnect: ${shareUrl}`
  ].filter(Boolean);

  const whatsappText = lines.join('\n');
  const shortText = [
    `${badge ? `[${badge}] ` : ''}${title}`,
    deadline ? `Deadline: ${deadline}` : '',
    text ? (text.length > 140 ? `${text.slice(0, 137)}...` : text) : ''
  ].filter(Boolean).join(' — ');

  const igCaption = [
    `${title}`,
    deadline ? `Deadline: ${deadline}` : meta ? meta : '',
    text ? `\n${text}` : '',
    `\nLink: ${shareUrl}`,
    `\n#CampusConnect #CUSB #CentralUniversityOfSouthBihar #CUSBGaya`
  ].filter(Boolean).join('\n');

  return { shareUrl, title, badge, meta, text, deadline, whatsappText, shortText, igCaption };
}

function wrapCanvasText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (ctx.measureText(word).width > maxWidth) {
        let cut = word;
        while (cut.length > 4 && ctx.measureText(`${cut}...`).width > maxWidth) {
          cut = cut.slice(0, -1);
        }
        current = `${cut}...`;
      } else {
        current = word;
      }
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.length > 0) {
    const joined = lines.join(' ');
    if (joined.length < String(text || '').trim().length && !lines[maxLines - 1].endsWith('...')) {
      lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:!?]+$/, '')}...`;
    }
  }
  return lines;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const ACCENT_THEMES = {
  notice: { c1: '#4f46e5', c2: '#0ea5e9', pill: 'rgba(99, 102, 241, 0.28)', pillText: '#c7d2fe' },
  confession: { c1: '#9333ea', c2: '#ec4899', pill: 'rgba(236, 72, 153, 0.24)', pillText: '#fbcfe8' },
  pyq: { c1: '#d97706', c2: '#ea580c', pill: 'rgba(245, 158, 11, 0.24)', pillText: '#fde68a' },
  discussion: { c1: '#e11d48', c2: '#6366f1', pill: 'rgba(244, 63, 94, 0.24)', pillText: '#fecdd3' },
  teacher: { c1: '#059669', c2: '#0d9488', pill: 'rgba(16, 185, 129, 0.24)', pillText: '#a7f3d0' },
  app: { c1: '#4f46e5', c2: '#10b981', pill: 'rgba(99, 102, 241, 0.28)', pillText: '#c7d2fe' }
};

function renderShareCardToCanvas(payload) {
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const copy = buildShareCopy(payload);
  const theme = ACCENT_THEMES[payload?.kind] || ACCENT_THEMES.app;

  // Deep aurora background
  ctx.fillStyle = '#0b0a1f';
  ctx.fillRect(0, 0, W, H);

  const g1 = ctx.createRadialGradient(140, 180, 40, 140, 180, 680);
  g1.addColorStop(0, `${theme.c1}aa`);
  g1.addColorStop(1, 'transparent');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(940, 1120, 40, 940, 1120, 720);
  g2.addColorStop(0, `${theme.c2}99`);
  g2.addColorStop(1, 'transparent');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, W, H);

  // Inner glass card frame
  const pad = 72;
  drawRoundedRect(ctx, pad, pad, W - pad * 2, H - pad * 2, 44);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.stroke();

  // Top brand row
  const innerX = pad + 56;
  const innerW = W - (pad + 56) * 2;
  let y = pad + 72;

  // Emblem square
  drawRoundedRect(ctx, innerX, y, 54, 54, 14);
  const logoGrad = ctx.createLinearGradient(innerX, y, innerX + 54, y + 54);
  logoGrad.addColorStop(0, theme.c1);
  logoGrad.addColorStop(1, theme.c2);
  ctx.fillStyle = logoGrad;
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '700 24px "Outfit", system-ui, -apple-system, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.fillText('CC', innerX + 10, y + 28);

  ctx.font = '700 30px "Outfit", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText('CampusConnect', innerX + 74, y + 27);

  // Category badge on right
  const badgeText = (copy.badge || 'CUSB').toUpperCase();
  ctx.font = '700 22px "Plus Jakarta Sans", system-ui, sans-serif';
  const badgeW = Math.min(340, ctx.measureText(badgeText).width + 44);
  drawRoundedRect(ctx, innerX + innerW - badgeW, y + 5, badgeW, 44, 22);
  ctx.fillStyle = theme.pill;
  ctx.fill();
  ctx.fillStyle = theme.pillText;
  ctx.textAlign = 'center';
  ctx.fillText(badgeText, innerX + innerW - badgeW / 2, y + 28);
  ctx.textAlign = 'left';

  y += 120;

  // Optional deadline or meta callout
  if (copy.deadline || copy.meta) {
    const label = copy.deadline ? `DEADLINE: ${copy.deadline}` : copy.meta;
    ctx.font = '600 26px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = copy.deadline ? '#fbbf24' : '#94a3b8';
    const metaLines = wrapCanvasText(ctx, label, innerW, 2);
    for (const ml of metaLines) {
      ctx.fillText(ml, innerX, y);
      y += 38;
    }
    y += 18;
  }

  // Main Headline
  ctx.font = '800 54px "Outfit", system-ui, -apple-system, sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'top';
  const titleLines = wrapCanvasText(ctx, copy.title, innerW, 4);
  for (const line of titleLines) {
    ctx.fillText(line, innerX, y);
    y += 68;
  }
  y += 28;

  // Body summary box
  if (copy.text) {
    ctx.font = '500 32px "Plus Jakarta Sans", system-ui, sans-serif';
    const bodyLines = wrapCanvasText(ctx, copy.text, innerW - 64, 6);
    const boxH = Math.max(160, bodyLines.length * 48 + 56);
    drawRoundedRect(ctx, innerX, y, innerW, boxH, 28);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.stroke();

    ctx.fillStyle = '#e2e8f0';
    let by = y + 32;
    for (const bl of bodyLines) {
      ctx.fillText(bl, innerX + 32, by);
      by += 48;
    }
  }

  // Bottom CTA footer inside card
  const footerY = H - pad - 115;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(innerX, footerY - 24);
  ctx.lineTo(innerX + innerW, footerY - 24);
  ctx.stroke();

  let hostText = 'campusconnect-mlfb.onrender.com';
  try {
    hostText = new URL(copy.shareUrl).host || hostText;
  } catch { /* fallback */ }

  ctx.font = '700 26px "Outfit", system-ui, sans-serif';
  ctx.fillStyle = '#a5b4fc';
  ctx.textBaseline = 'top';
  ctx.fillText('Where your campus talks · CUSB Student Hub', innerX, footerY);

  ctx.font = '600 24px "Plus Jakarta Sans", system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(hostText, innerX, footerY + 40);

  return canvas;
}

async function generateShareCardFile(payload) {
  const canvas = renderShareCardToCanvas(payload);
  if (!canvas) return null;
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) return resolve(null);
      const safeName = cleanText(payload?.kind || 'campusconnect', 24).toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      try {
        resolve(new File([blob], `campusconnect-${safeName}.png`, { type: 'image/png' }));
      } catch {
        resolve(blob);
      }
    }, 'image/png');
  });
}

function ShareModal({ payload, onClose }) {
  const [status, setStatus] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [busyIg, setBusyIg] = useState(false);

  const copy = useMemo(() => buildShareCopy(payload), [payload]);
  const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  useEffect(() => {
    const canvas = renderShareCardToCanvas(payload);
    if (canvas) {
      try {
        setPreviewUrl(canvas.toDataURL('image/png'));
      } catch {
        setPreviewUrl('');
      }
    }
  }, [payload]);

  const flashStatus = (msg) => {
    setStatus(msg);
    setTimeout(() => setStatus((cur) => (cur === msg ? '' : cur)), 3200);
  };

  const copyText = async (val, msg) => {
    try {
      await navigator.clipboard.writeText(val);
      flashStatus(msg);
    } catch {
      flashStatus('Copy blocked by browser — select and copy manually.');
    }
  };

  const downloadCardPng = async () => {
    const file = await generateShareCardFile(payload);
    if (!file) {
      flashStatus('Could not create image card on this browser.');
      return null;
    }
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name || 'campusconnect-share-card.png';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return file;
  };

  const handleInstagramShare = async () => {
    setBusyIg(true);
    try {
      // Copy caption first so pasting into Instagram Stories/Feed/DM takes 1 tap
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(copy.igCaption).catch(() => {});
      }
      const file = await generateShareCardFile(payload);
      if (file && navigator.share && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: copy.title,
          text: copy.igCaption
        });
        flashStatus('Shared! Caption also copied if needed.');
        return;
      }
      await downloadCardPng();
      flashStatus('Story card PNG downloaded & Instagram caption copied!');
    } catch (err) {
      if (err?.name !== 'AbortError') {
        await downloadCardPng();
        flashStatus('Story card PNG downloaded & Instagram caption copied!');
      }
    } finally {
      setBusyIg(false);
    }
  };

  const handleNativeShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: copy.title,
        text: copy.shortText,
        url: copy.shareUrl
      });
    } catch {
      // user cancelled native share
    }
  };

  const waHref = `https://wa.me/?text=${encodeURIComponent(copy.whatsappText)}`;
  const tgHref = `https://t.me/share/url?url=${encodeURIComponent(copy.shareUrl)}&text=${encodeURIComponent(copy.shortText)}`;
  const xHref = `https://twitter.com/intent/tweet?text=${encodeURIComponent(copy.shortText)}&url=${encodeURIComponent(copy.shareUrl)}`;
  const liHref = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(copy.shareUrl)}`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 anim-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Share on social media"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto chat-sheet-up"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-brand-600 dark:text-accent-400">
              Share {copy.badge || 'CampusConnect'}
            </span>
            <h2 className="font-display font-bold text-lg leading-snug text-slate-900 dark:text-white line-clamp-2 mt-0.5">
              {copy.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="w-8 h-8 rounded-full grid place-items-center bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Social Platform Buttons */}
        <div className="grid grid-cols-2 gap-2">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current" aria-hidden="true">
              <path d="M12 2a10 10 0 0 0-8.66 15l-1.2 4.38 4.5-1.18A10 10 0 1 0 12 2Zm5.6 14.12c-.24.68-1.4 1.3-1.94 1.38-.5.07-1.14.1-1.84-.12-.43-.14-.98-.32-1.68-.62-2.96-1.28-4.88-4.27-5.03-4.47-.15-.2-1.2-1.6-1.2-3.05 0-1.45.76-2.16 1.03-2.46.27-.3.59-.37.78-.37h.56c.18 0 .42-.07.66.5.24.58.83 2.02.9 2.17.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.54-.15.15-.3.32-.13.62.17.3.78 1.28 1.67 2.07 1.15 1.02 2.12 1.34 2.42 1.49.3.15.48.12.66-.08.18-.2.75-.87.95-1.17.2-.3.4-.25.67-.15.27.1 1.72.81 2.02.96.3.15.5.22.57.34.08.12.08.7-.16 1.38Z" />
            </svg>
            <span>WhatsApp</span>
          </a>

          <button
            type="button"
            onClick={handleInstagramShare}
            disabled={busyIg}
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 bg-gradient-to-r from-fuchsia-600 via-pink-600 to-amber-500 hover:opacity-95 text-white text-sm font-semibold shadow-sm transition-opacity cursor-pointer disabled:opacity-60"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
              <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
              <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
            </svg>
            <span>{busyIg ? 'Preparing…' : 'Instagram'}</span>
          </button>

          <a
            href={tgHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 bg-sky-500 hover:bg-sky-400 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current" aria-hidden="true">
              <path d="M9.78 18.65l.28-4.23 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 13.3 3.64 12c-.88-.25-.89-.86.2-1.3l15.97-6.16c.73-.33 1.43.18 1.15 1.3l-2.72 12.81c-.19.91-.74 1.13-1.5.71L12.6 16.3l-1.99 1.93c-.23.23-.42.42-.83.42z" />
            </svg>
            <span>Telegram</span>
          </a>

          <a
            href={xHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-200 text-white dark:text-slate-950 text-sm font-semibold shadow-sm transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current" aria-hidden="true">
              <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
            </svg>
            <span>X / Twitter</span>
          </a>

          <a
            href={liHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 bg-blue-700 hover:bg-blue-600 text-white text-sm font-semibold shadow-sm transition-colors"
          >
            <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0 fill-current" aria-hidden="true">
              <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
            </svg>
            <span>LinkedIn</span>
          </a>

          {canNativeShare ? (
            <button
              type="button"
              onClick={handleNativeShare}
              className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors cursor-pointer"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="18" cy="5" r="3" />
                <circle cx="6" cy="12" r="3" />
                <circle cx="18" cy="19" r="3" />
                <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
              </svg>
              <span>More Apps</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => copyText(copy.igCaption, 'Caption copied for Instagram / groups!')}
              className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-semibold transition-colors cursor-pointer"
            >
              <span>Copy Caption</span>
            </button>
          )}
        </div>

        {/* Instagram Story / Status Card Preview & Download */}
        {previewUrl && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Instagram Story / Status Card
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Ready-to-post image card for IG Stories, Feed &amp; WhatsApp Status
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPreview((s) => !s)}
                className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline shrink-0 cursor-pointer"
              >
                {showPreview ? 'Hide card' : 'Preview card'}
              </button>
            </div>
            {showPreview && (
              <img
                src={previewUrl}
                alt="CampusConnect shareable card preview"
                className="w-48 mx-auto rounded-xl border border-slate-300/60 dark:border-slate-700 shadow-md"
              />
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await downloadCardPng();
                  if (ok) flashStatus('Card PNG downloaded — ready for IG Story / Status!');
                }}
                className="btn-ghost !py-1.5 !px-3 text-xs font-semibold flex-1 cursor-pointer"
              >
                Download Card PNG
              </button>
              <button
                type="button"
                onClick={() => copyText(copy.igCaption, 'IG caption & hashtags copied!')}
                className="btn-ghost !py-1.5 !px-3 text-xs font-semibold flex-1 cursor-pointer"
              >
                Copy IG Caption
              </button>
            </div>
          </div>
        )}

        {/* Direct Copy Link / Full Message Row */}
        <div className="flex items-center gap-2">
          <input
            type="text"
            readOnly
            value={copy.shareUrl}
            aria-label="Share link"
            onClick={(e) => e.currentTarget.select()}
            className="input !py-2 text-xs flex-1 min-w-0 font-mono opacity-85"
          />
          <button
            type="button"
            onClick={() => copyText(copy.shareUrl, 'Link copied!')}
            className="btn-primary !py-2 !px-3.5 text-xs shrink-0 cursor-pointer"
          >
            Copy Link
          </button>
        </div>

        {status && (
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-500/30 rounded-xl px-3 py-2 text-center anim-fade-in">
            {status}
          </p>
        )}
      </div>
    </div>
  );
}

export function ShareProvider({ children }) {
  const [payload, setPayload] = useState(null);

  const openShare = useCallback((nextPayload) => {
    setPayload(nextPayload || {
      kind: 'app',
      badge: 'CUSB Student Hub',
      title: 'CampusConnect — Where Your Campus Talks',
      text: 'Live CUSB notice summaries, previous year question papers, exam countdowns, teacher reviews & anonymous confessions.',
      path: '/'
    });
  }, []);

  const closeShare = useCallback(() => setPayload(null), []);

  const value = useMemo(() => ({ openShare, closeShare }), [openShare, closeShare]);

  return (
    <ShareCtx.Provider value={value}>
      {children}
      {payload && <ShareModal payload={payload} onClose={closeShare} />}
    </ShareCtx.Provider>
  );
}

export function useShare() {
  const ctx = useContext(ShareCtx);
  if (!ctx) {
    return { openShare: () => {}, closeShare: () => {} };
  }
  return ctx;
}

export function ShareButton({ payload, compact = false, label = 'Share', className = '' }) {
  const { openShare } = useShare();

  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openShare(payload);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Share ${payload?.title || 'item'}`}
      title="Share to WhatsApp, Instagram & social media"
      className={`inline-flex items-center gap-1.5 rounded-xl border border-slate-300/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 cursor-pointer ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'
      } ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="w-3.5 h-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <circle cx="18" cy="5" r="3" />
        <circle cx="6" cy="12" r="3" />
        <circle cx="18" cy="19" r="3" />
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
      </svg>
      {!compact && <span>{label}</span>}
    </button>
  );
}
