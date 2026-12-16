import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../api';
import { usePageMeta } from '../hooks/usePageMeta';
import { ShareButton } from '../components/ShareSheet';

const DEFAULT_CATEGORIES = [
  { id: 'all', label: 'All Important', shortLabel: 'All', description: 'Latest urgent university notices, exam updates & deadlines', seedUrl: 'https://www.cusb.ac.in/' },
  { id: 'exams', label: 'Exams & Results', shortLabel: 'Exams', description: 'Exam schedules, admit cards, form deadlines & results', seedUrl: 'https://www.cusb.ac.in/examination/' },
  { id: 'admissions', label: 'Admissions & CUET', shortLabel: 'Admissions', description: 'UG/PG/PhD cut-offs, merit lists & counselling schedules', seedUrl: 'https://www.cusb.ac.in/admission/' },
  { id: 'academics', label: 'Academic & Calendar', shortLabel: 'Academics', description: 'Academic calendar, semester registration & holidays', seedUrl: 'https://www.cusb.ac.in/academics/' },
  { id: 'hostel', label: 'Hostels & Scholarships', shortLabel: 'Hostel', description: 'Hostel allotment lists, mess fees & fellowships', seedUrl: 'https://www.cusb.ac.in/' },
  { id: 'recruitment', label: 'Jobs & Tenders', shortLabel: 'Jobs', description: 'Faculty, project staff recruitment & interviews', seedUrl: 'https://www.cusb.ac.in/' }
];

function isSafeHttpUrl(url) {
  if (typeof url !== 'string' || !url.trim()) return false;
  try {
    const parsed = new URL(url.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function priorityStyle(priority) {
  if (priority === 'urgent') {
    return {
      badge: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30',
      border: 'border-l-rose-500',
      label: 'Urgent'
    };
  }
  if (priority === 'important') {
    return {
      badge: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
      border: 'border-l-indigo-500',
      label: 'Important'
    };
  }
  return {
    badge: 'bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-400/30',
    border: 'border-l-slate-400 dark:border-l-slate-600',
    label: 'Update'
  };
}

function formatDateTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return '';
  }
}

function formatShortDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function NoticesAgent() {
  usePageMeta({
    title: 'CUSB Notices AI',
    description: 'Smart AI summary agent that extracts key dates, deadlines, and student actions from Central University of South Bihar (cusb.ac.in) notices, PDFs, and screenshots.'
  });

  // Start directly on Live CUSB Scan with preloaded disk-cached notices
  const [mode, setMode] = useState('digest'); // 'digest' | 'summarize'
  const [categories, setCategories] = useState(DEFAULT_CATEGORIES);

  // Summarize Notice state
  const [inputType, setInputType] = useState('file'); // 'file' | 'text' | 'url'
  const [noticeFile, setNoticeFile] = useState(null);
  const [noticeUrl, setNoticeUrl] = useState('');
  const [noticeText, setNoticeText] = useState('');
  const [question, setQuestion] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [sumLoading, setSumLoading] = useState(false);
  const [sumError, setSumError] = useState('');
  const [sumErrorCode, setSumErrorCode] = useState('');
  const [summary, setSummary] = useState(null);
  const [checkedSteps, setCheckedSteps] = useState({});
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef(null);

  // Live CUSB Scan state
  const [category, setCategory] = useState('all');
  const [focus, setFocus] = useState('');
  const [digestLoading, setDigestLoading] = useState(true);
  const [digestError, setDigestError] = useState('');
  const [digestErrorCode, setDigestErrorCode] = useState('');
  const [digest, setDigest] = useState(null);
  const scanReqIdRef = useRef(0);

  useEffect(() => {
    api.get('/notices-agent/sources')
      .then(({ data }) => {
        if (Array.isArray(data?.categories) && data.categories.length > 0) {
          setCategories(data.categories);
        }
      })
      .catch(() => {});
  }, []);

  const loadPreloadedCategory = useCallback(async (targetCat) => {
    const reqId = ++scanReqIdRef.current;
    setDigestLoading(true);
    setDigestError('');
    setDigestErrorCode('');
    try {
      const { data } = await api.get('/notices-agent/preloaded', {
        params: { category: targetCat }
      });
      if (reqId !== scanReqIdRef.current) return;
      setDigest(data);
    } catch (err) {
      if (reqId !== scanReqIdRef.current) return;
      setDigestErrorCode(err.response?.data?.code || '');
      setDigestError(err.response?.data?.error || 'Could not load preloaded cusb.ac.in notices right now.');
    } finally {
      if (reqId === scanReqIdRef.current) setDigestLoading(false);
    }
  }, []);

  // Automatically preload saved CUSB notices on initial open
  useEffect(() => {
    loadPreloadedCategory('all');
  }, [loadPreloadedCategory]);

  const handleFileSelect = (file) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setSumError('File is larger than 10 MB. Please upload a smaller PDF or screenshot.');
      return;
    }
    setSumError('');
    setSumErrorCode('');
    setNoticeFile(file);
  };

  const runSummarize = async (e, overrideUrl) => {
    if (e) e.preventDefault();
    setSumError('');
    setSumErrorCode('');

    const isOverride = overrideUrl !== undefined;
    const activeType = isOverride ? 'url' : inputType;

    if (activeType === 'file') {
      if (!noticeFile) {
        setSumError('Select or drop a CUSB notice PDF or screenshot first.');
        return;
      }
      setSumLoading(true);
      setSummary(null);
      setCheckedSteps({});
      try {
        const fd = new FormData();
        fd.append('file', noticeFile);
        if (question.trim()) fd.append('question', question.trim());
        const { data } = await api.post('/notices-agent/summarize-file', fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
        setSummary(data);
      } catch (err) {
        setSumError(err.response?.data?.error || 'Could not analyze this file. Please try another PDF or screenshot.');
      } finally {
        setSumLoading(false);
      }
      return;
    }

    const targetUrl = isOverride ? overrideUrl : (activeType === 'url' ? noticeUrl.trim() : '');
    const targetText = isOverride ? '' : (activeType === 'text' ? noticeText.trim() : '');

    if (!targetUrl && !targetText) {
      setSumError(activeType === 'url' ? 'Paste an official cusb.ac.in notice or PDF link first.' : 'Paste the notice text to summarize.');
      return;
    }

    setSumLoading(true);
    setSummary(null);
    setCheckedSteps({});
    try {
      const { data } = await api.post('/notices-agent/summarize', {
        url: targetUrl,
        text: targetText,
        question: question.trim()
      });
      setSummary(data);
    } catch (err) {
      setSumErrorCode(err.response?.data?.code || '');
      setSumError(err.response?.data?.error || 'Could not summarize this notice. Try uploading the PDF or pasting the text.');
    } finally {
      setSumLoading(false);
    }
  };

  const runScan = useCallback(async (opts = {}) => {
    const targetCat = opts.category ?? category;
    const targetFocus = opts.focus !== undefined ? opts.focus : focus;
    const forceRefresh = Boolean(opts.forceRefresh);
    const reqId = ++scanReqIdRef.current;

    setDigestLoading(true);
    setDigestError('');
    setDigestErrorCode('');
    try {
      const { data } = await api.post('/notices-agent/scan', {
        category: targetCat,
        focus: targetFocus,
        forceRefresh
      });
      if (reqId !== scanReqIdRef.current) return;
      setDigest(data);
    } catch (err) {
      if (reqId !== scanReqIdRef.current) return;
      setDigestErrorCode(err.response?.data?.code || '');
      setDigestError(err.response?.data?.error || 'Could not fetch cusb.ac.in notices right now.');
    } finally {
      if (reqId === scanReqIdRef.current) setDigestLoading(false);
    }
  }, [category, focus]);

  const handleSelectCategory = (catId) => {
    setCategory(catId);
    setFocus('');
    loadPreloadedCategory(catId);
  };

  const openInDeepSummarizer = (url) => {
    if (!isSafeHttpUrl(url)) return;
    setMode('summarize');
    setInputType('url');
    setNoticeUrl(url);
    setQuestion('');
    setSumError('');
    runSummarize(null, url);
  };

  const copySummaryText = async () => {
    if (!summary) return;
    const lines = [
      `📌 ${summary.title}`,
      summary.issuedDate ? `Issued: ${summary.issuedDate}` : '',
      summary.whoItAffects ? `For: ${summary.whoItAffects}` : '',
      '',
      `TL;DR: ${summary.tldr}`,
      summary.keyDates?.length
        ? `\nKey Dates:\n${summary.keyDates.map((d) => `• ${d.label}: ${d.date}`).join('\n')}`
        : '',
      summary.keyPoints?.length
        ? `\nKey Points:\n${summary.keyPoints.map((k) => `• ${k}`).join('\n')}`
        : '',
      summary.actionChecklist?.length
        ? `\nAction Steps:\n${summary.actionChecklist.map((a, i) => `${i + 1}. ${a}`).join('\n')}`
        : '',
      summary.sourceUrl ? `\nSource: ${summary.sourceUrl}` : ''
    ].filter(Boolean).join('\n');

    try {
      await navigator.clipboard.writeText(lines);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard denial
    }
  };

  const activeCategoryObj = categories.find((c) => c.id === category) || categories[0];

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 to-slate-900 text-white grid place-items-center shadow-sm shrink-0">
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
              <path d="M5 19h14" />
            </svg>
          </span>
          <div>
            <h1 className="font-display font-bold text-xl sm:text-2xl leading-tight">
              CUSB Notices AI
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
              Extracts deadlines, key points &amp; action steps from <span className="font-semibold text-slate-800 dark:text-slate-200">cusb.ac.in</span> notices, PDFs &amp; screenshots
            </p>
          </div>
        </div>
        <a
          href="https://www.cusb.ac.in/"
          target="_blank"
          rel="noopener noreferrer"
          className="btn-ghost text-xs sm:text-sm inline-flex items-center gap-1.5 shrink-0"
        >
          <span>Open cusb.ac.in</span>
          <span aria-hidden>↗</span>
        </a>
      </div>

      {/* Mode Switcher — Live CUSB Scan first */}
      <div className="inline-grid grid-cols-2 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full sm:w-auto">
        <button
          type="button"
          onClick={() => setMode('digest')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            mode === 'digest'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Live CUSB Scan
        </button>
        <button
          type="button"
          onClick={() => setMode('summarize')}
          className={`px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
            mode === 'summarize'
              ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Summarize Notice
        </button>
      </div>

      {/* ==================== TAB 1: SUMMARIZE NOTICE (PDF / SCREENSHOT / TEXT / URL) ==================== */}
      {mode === 'summarize' && (
        <div className="space-y-4">
          <form onSubmit={runSummarize} className="card space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Choose Input
              </p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'file', label: 'Upload PDF / Image' },
                  { id: 'text', label: 'Paste Text' },
                  { id: 'url', label: 'cusb.ac.in Link' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => { setInputType(opt.id); setSumError(''); setSumErrorCode(''); }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                      inputType === opt.id
                        ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {inputType === 'file' && (
              <div className="space-y-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf,image/png,image/jpeg,image/webp"
                  onChange={(e) => handleFileSelect(e.target.files?.[0])}
                  className="hidden"
                />
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInputRef.current?.click(); } }}
                  onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    handleFileSelect(e.dataTransfer?.files?.[0]);
                  }}
                  className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                    dragActive
                      ? 'border-brand-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                      : 'border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 hover:border-brand-400'
                  }`}
                >
                  {noticeFile ? (
                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <span className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-300 grid place-items-center shrink-0">
                        <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                          <path d="M14 2v6h6" />
                        </svg>
                      </span>
                      <div className="text-left min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate max-w-[240px] sm:max-w-sm">
                          {noticeFile.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {formatBytes(noticeFile.size)} · Click to replace
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setNoticeFile(null); if (fileInputRef.current) fileInputRef.current.value = ''; }}
                        className="text-xs font-semibold text-rose-600 dark:text-rose-400 hover:underline px-2 py-1 cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                        Drop a CUSB notice PDF or screenshot here, or tap to browse
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Supports PDF circulars and PNG / JPG / WebP screenshots (up to 10 MB)
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {inputType === 'text' && (
              <div className="space-y-1.5">
                <textarea
                  rows={5}
                  value={noticeText}
                  onChange={(e) => setNoticeText(e.target.value)}
                  placeholder="Paste any CUSB circular, exam schedule, fee notification, or WhatsApp notice forward here…"
                  maxLength={25000}
                  className="input text-sm leading-relaxed"
                  required
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Extracts TL;DR, affected students, exact deadlines, key rules, and a checkable action list.
                </p>
              </div>
            )}

            {inputType === 'url' && (
              <div className="space-y-1.5">
                <input
                  type="url"
                  value={noticeUrl}
                  onChange={(e) => setNoticeUrl(e.target.value)}
                  placeholder="https://www.cusb.ac.in/... (supports notice pages and direct .pdf links)"
                  className="input text-sm"
                  required
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Accepts official <b>cusb.ac.in</b> pages, PDF circulars, and CUSB Samarth portal links.
                </p>
              </div>
            )}

            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Optional: Ask a specific question (e.g., What is the late fee for 3rd semester?)"
              maxLength={240}
              className="input text-sm"
            />

            <button
              type="submit"
              disabled={sumLoading}
              className="btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 text-sm disabled:opacity-60 cursor-pointer"
            >
              {sumLoading ? (
                <>
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                  <span>Extracting Key Details…</span>
                </>
              ) : (
                <span>Summarize &amp; Extract Key Info</span>
              )}
            </button>
          </form>

          {sumError && (
            <div className="rounded-2xl border border-rose-500/30 bg-rose-50/90 dark:bg-rose-950/30 p-4 space-y-2.5">
              <p className="text-sm text-rose-700 dark:text-rose-300 font-medium">{sumError}</p>
              {sumErrorCode === 'CUSB_UNREACHABLE' && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => { setInputType('file'); setSumError(''); setSumErrorCode(''); }}
                    className="btn-primary text-xs !py-1.5 !px-3 cursor-pointer"
                  >
                    Upload PDF / Screenshot
                  </button>
                  <button
                    type="button"
                    onClick={() => { setInputType('text'); setSumError(''); setSumErrorCode(''); }}
                    className="btn-ghost text-xs cursor-pointer"
                  >
                    Paste Notice Text
                  </button>
                </div>
              )}
            </div>
          )}

          {sumLoading && (
            <div className="card space-y-3" aria-busy="true">
              <div className="skeleton h-6 w-2/3" />
              <div className="skeleton h-16 w-full" />
              <div className="skeleton h-24 w-full" />
            </div>
          )}

          {summary && !sumLoading && (
            <article className="card space-y-4 anim-fade-up">
              {/* Top Meta & Copy Button */}
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${priorityStyle(summary.priority).badge}`}>
                      {priorityStyle(summary.priority).label}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-semibold">
                      {summary.category}
                    </span>
                    {summary.issuedDate && (
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        {summary.issuedDate}
                      </span>
                    )}
                    {summary.fileName && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[200px]">
                        · {summary.fileName}
                      </span>
                    )}
                  </div>
                  <h2 className="font-display font-bold text-lg sm:text-xl leading-snug text-slate-900 dark:text-white">
                    {summary.title}
                  </h2>
                  {summary.whoItAffects && (
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                      Affects: <span className="font-semibold text-slate-700 dark:text-slate-200">{summary.whoItAffects}</span>
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <ShareButton
                    payload={{
                      kind: 'notice',
                      badge: `CUSB Notice · ${summary.category || 'Update'}`,
                      title: summary.title,
                      deadline: summary.keyDates?.[0] ? `${summary.keyDates[0].label}: ${summary.keyDates[0].date}` : '',
                      meta: summary.whoItAffects || '',
                      text: summary.tldr,
                      path: '/notices'
                    }}
                  />
                  <button
                    type="button"
                    onClick={copySummaryText}
                    className="btn-ghost text-xs shrink-0 cursor-pointer"
                  >
                    {copied ? '✓ Copied' : 'Copy Summary'}
                  </button>
                </div>
              </div>

              {/* TL;DR */}
              <div className="rounded-xl bg-indigo-50/90 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-500/30 p-3.5 space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                  TL;DR
                </p>
                <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed font-medium">
                  {summary.tldr}
                </p>
              </div>

              {/* Direct Answer to Student Question */}
              {summary.answerToQuestion && (
                <div className="rounded-xl bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-500/30 p-3.5 space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    Answer to Your Question
                  </p>
                  <p className="text-sm text-slate-800 dark:text-slate-100 leading-relaxed">
                    {summary.answerToQuestion}
                  </p>
                </div>
              )}

              {/* Key Dates Grid */}
              {summary.keyDates?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Important Dates &amp; Deadlines
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {summary.keyDates.map((d, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/25 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2"
                      >
                        <span className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200">{d.label}</span>
                        <span className="text-xs font-bold text-amber-800 dark:text-amber-300 shrink-0 tabular-nums">{d.date}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Key Points */}
              {summary.keyPoints?.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Key Takeaways
                  </h3>
                  <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300">
                    {summary.keyPoints.map((pt, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="text-brand-600 dark:text-accent-400 font-bold mt-0.5">•</span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Interactive Action Checklist */}
              {summary.actionChecklist?.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Student Action Checklist
                  </h3>
                  <div className="space-y-1.5">
                    {summary.actionChecklist.map((step, i) => {
                      const done = Boolean(checkedSteps[i]);
                      return (
                        <label
                          key={i}
                          className={`flex items-start gap-2.5 rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors ${
                            done
                              ? 'border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 line-through opacity-70'
                              : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={done}
                            onChange={() => setCheckedSteps((p) => ({ ...p, [i]: !p[i] }))}
                            className="mt-1 accent-indigo-600 shrink-0"
                          />
                          <span>{step}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Required Documents */}
              {summary.requiredDocuments?.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Required Documents
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {summary.requiredDocuments.map((doc, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-slate-700"
                      >
                        {doc}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {isSafeHttpUrl(summary.sourceUrl) && (
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800">
                  <a
                    href={summary.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline break-all"
                  >
                    Open Original Notice ({summary.sourceUrl}) ↗
                  </a>
                </div>
              )}
            </article>
          )}
        </div>
      )}

      {/* ==================== TAB 2: LIVE CUSB SCAN ==================== */}
      {mode === 'digest' && (
        <div className="space-y-4">
          <div className="card space-y-3.5">
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Choose CUSB Notice Section
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {categories.map((cat) => {
                  const active = cat.id === category;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleSelectCategory(cat.id)}
                      className={`text-left px-3 py-2.5 rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                          : 'bg-slate-50/90 dark:bg-slate-900/80 border-slate-200/80 dark:border-slate-800 hover:border-brand-400/50 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <span className="block text-xs sm:text-sm font-bold leading-snug">{cat.label}</span>
                      <span className={`block text-[11px] mt-0.5 line-clamp-1 ${active ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}`}>
                        {cat.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={(e) => { e.preventDefault(); runScan(); }}
              className="flex flex-col sm:flex-row gap-2 pt-1"
            >
              <input
                type="text"
                value={focus}
                onChange={(e) => setFocus(e.target.value)}
                placeholder="Optional topic filter (e.g., end-sem date sheet, CUET PG cut-off, hostel fee)…"
                maxLength={160}
                className="input flex-1 text-sm"
              />
              <div className="flex gap-2 shrink-0">
                <button
                  type="submit"
                  disabled={digestLoading}
                  className="btn-primary flex-1 sm:flex-none inline-flex items-center justify-center gap-2 text-sm disabled:opacity-60 cursor-pointer"
                >
                  {digestLoading ? (
                    <>
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                      <span>Scanning…</span>
                    </>
                  ) : (
                    <span>Scan cusb.ac.in</span>
                  )}
                </button>
                {digest && !digestLoading && (
                  <button
                    type="button"
                    onClick={() => runScan({ forceRefresh: true })}
                    title="Force fresh scan"
                    aria-label="Refresh scan"
                    className="btn-ghost px-3 text-sm cursor-pointer"
                  >
                    ↻
                  </button>
                )}
              </div>
            </form>
          </div>

          {digestError && (
            <div className="rounded-2xl border border-amber-500/35 bg-amber-50/90 dark:bg-amber-950/30 p-4 space-y-3">
              <p className="text-sm text-amber-900 dark:text-amber-200 font-medium leading-relaxed">{digestError}</p>
              <div className="flex flex-wrap items-center gap-2">
                {digestErrorCode === 'CUSB_UNREACHABLE' && (
                  <a
                    href={activeCategoryObj?.seedUrl || 'https://www.cusb.ac.in/'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-ghost text-xs"
                  >
                    Open CUSB Page ↗
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => { setMode('summarize'); setInputType('file'); }}
                  className="btn-primary text-xs !py-1.5 !px-3 cursor-pointer"
                >
                  Upload PDF / Screenshot
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('summarize'); setInputType('text'); }}
                  className="btn-ghost text-xs cursor-pointer"
                >
                  Paste Notice Text
                </button>
                <button
                  type="button"
                  onClick={() => runScan({ forceRefresh: true })}
                  className="btn-ghost text-xs cursor-pointer"
                >
                  Retry Scan
                </button>
              </div>
            </div>
          )}

          {digestLoading && (
            <div className="space-y-3" aria-busy="true">
              <div className="card space-y-2.5">
                <p className="text-xs font-semibold text-brand-600 dark:text-accent-400">
                  Fetching live {activeCategoryObj?.label || 'CUSB'} page from cusb.ac.in…
                </p>
                <div className="skeleton h-4 w-5/6" />
                <div className="skeleton h-4 w-2/3" />
              </div>
              <div className="skeleton h-32 w-full rounded-2xl" />
            </div>
          )}

          {digest && !digestLoading && (
            <div className="space-y-3.5 anim-fade-up">
              {digest.briefing && (
                <div className="rounded-2xl bg-gradient-to-br from-slate-900 to-indigo-950 text-white p-4 sm:p-5 border border-indigo-500/30 shadow-md space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">
                      AI Briefing · {digest.categoryLabel}
                    </span>
                    <span className="text-[11px] text-slate-300 tabular-nums">
                      Updated {formatDateTime(digest.fetchedAt)}
                      {digest.nextRenewalAt ? ` · Auto-renews ${formatShortDate(digest.nextRenewalAt)}` : ` · Renews every ${digest.renewIntervalDays || 7}d`}
                    </span>
                  </div>
                  <p className="text-sm sm:text-[15px] leading-relaxed text-slate-100">
                    {digest.briefing}
                  </p>
                </div>
              )}

              {digest.notices?.length > 0 ? (
                <div className="space-y-3">
                  {digest.notices.map((n, idx) => {
                    const style = priorityStyle(n.priority);
                    const safeHref = isSafeHttpUrl(n.sourceUrl) ? n.sourceUrl : '';
                    return (
                      <article key={`${n.title}-${idx}`} className={`card border-l-4 ${style.border} space-y-2.5`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${style.badge}`}>
                              {style.label}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-semibold">
                              {n.category}
                            </span>
                            {n.date && <span className="text-[11px] text-slate-500 dark:text-slate-400">{n.date}</span>}
                          </div>
                          {n.deadline && (
                            <span className="px-2.5 py-0.5 rounded-md bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30 text-[11px] font-bold">
                              Deadline: {n.deadline}
                            </span>
                          )}
                        </div>

                        <div>
                          <h3 className="font-display font-bold text-base sm:text-[17px] leading-snug text-slate-900 dark:text-white">
                            {n.title}
                          </h3>
                          {n.whoItAffects && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              Affects: <span className="font-medium text-slate-700 dark:text-slate-300">{n.whoItAffects}</span>
                            </p>
                          )}
                        </div>

                        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{n.summary}</p>

                        {n.actionItems?.length > 0 && (
                          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5 space-y-1">
                            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              What to do
                            </p>
                            <ul className="space-y-1 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                              {n.actionItems.map((step, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <span className="text-brand-600 dark:text-accent-400 font-bold mt-0.5">•</span>
                                  <span>{step}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60 dark:border-slate-800/80">
                          <div className="flex flex-wrap items-center gap-3 min-w-0">
                            {safeHref && (
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline truncate"
                              >
                                Official Source ↗
                              </a>
                            )}
                            {safeHref && (safeHref.includes('cusb.ac.in') || safeHref.includes('samarth.')) ? (
                              <button
                                type="button"
                                onClick={() => openInDeepSummarizer(safeHref)}
                                className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-brand-600 hover:text-white transition-colors cursor-pointer"
                              >
                                Deep Summarize →
                              </button>
                            ) : null}
                          </div>
                          <ShareButton
                            payload={{
                              kind: 'notice',
                              badge: `CUSB · ${n.category || 'Notice'}`,
                              title: n.title,
                              deadline: n.deadline || '',
                              meta: n.whoItAffects || (n.date ? `Issued ${n.date}` : ''),
                              text: n.summary,
                              path: '/notices'
                            }}
                          />
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="card text-center py-6 space-y-2">
                  <p className="text-sm font-semibold">No matching notices found on that page.</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Try clearing the topic filter or uploading the specific notice PDF in the Summarize Notice tab.
                  </p>
                </div>
              )}

              {digest.sources?.length > 0 && (
                <div className="card !p-3.5 space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Extracted Official CUSB Links
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {digest.sources.map((s, idx) => (
                      isSafeHttpUrl(s.url) ? (
                        <a
                          key={`${s.url}-${idx}`}
                          href={s.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 hover:border-brand-500/50 text-slate-700 dark:text-slate-300 truncate max-w-xs"
                        >
                          {s.title} ↗
                        </a>
                      ) : null
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
