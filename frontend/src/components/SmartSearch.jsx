import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import api from '../api';
import { SaveButton, useSaved } from '../context/SavedContext';

const RECENT_KEY = 'cc_recent_searches';

function readRecent() {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecent(term) {
  const clean = term.trim();
  if (clean.length < 2) return readRecent();
  const next = [clean, ...readRecent().filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  return next;
}

const FILTER_TABS = [
  { id: 'all', label: 'All' },
  { id: 'pyqs', label: 'PYQs' },
  { id: 'discussions', label: 'Q&A' },
  { id: 'confessions', label: 'Confessions' },
  { id: 'teachers', label: 'Teachers' },
  { id: 'exams', label: 'Exams' }
];

const QUICK_JUMPS = [
  { to: '/confessions', icon: '🎭', title: 'Anonymous Confessions', desc: 'Speak freely with zero identity tracking' },
  { to: '/saved', icon: '🔖', title: 'Saved Items', desc: 'Your bookmarked papers, Q&A, teachers & posts' },
  { to: '/pyq', icon: '📚', title: 'PYQ Bank', desc: 'Browse & download previous year papers' },
  { to: '/discussions', icon: '❓', title: 'Campus Queries', desc: 'Ask questions and upvote answers' },
  { to: '/teachers', icon: '👩‍🏫', title: 'Teachers Directory', desc: 'Ratings, reviews & teacher-linked notes' },
  { to: '/exams', icon: '⏳', title: 'Exam Countdowns', desc: 'Upcoming schedule & hurry mode' }
];

const EMPTY_RESULTS = { query: '', total: 0, discussions: [], pyqs: [], teachers: [], confessions: [], exams: [] };

export default function SmartSearch({ open, onClose }) {
  const nav = useNavigate();
  const { count: savedCount } = useSaved();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState('all');
  const [results, setResults] = useState(EMPTY_RESULTS);
  const [loading, setLoading] = useState(false);
  const [recent, setRecent] = useState(() => readRecent());
  const inputRef = useRef(null);
  const reqIdRef = useRef(0);

  // Focus input when opened + lock body scroll
  useEffect(() => {
    if (!open) return;
    setRecent(readRecent());
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const runSearch = useCallback(async (queryText, activeTab) => {
    const clean = queryText.trim();
    if (clean.length < 2) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      return;
    }
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const { data } = await api.get('/search', { params: { q: clean, type: activeTab } });
      if (reqId === reqIdRef.current) {
        setResults(data || EMPTY_RESULTS);
      }
    } catch {
      if (reqId === reqIdRef.current) setResults(EMPTY_RESULTS);
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const clean = q.trim();
    if (clean.length < 2) {
      setResults(EMPTY_RESULTS);
      setLoading(false);
      return;
    }
    const timer = setTimeout(() => runSearch(clean, tab), 210);
    return () => clearTimeout(timer);
  }, [q, tab, open, runSearch]);

  if (!open) return null;

  const go = (path, recordTerm = '') => {
    if (recordTerm) setRecent(saveRecent(recordTerm));
    onClose();
    nav(path);
  };

  const pickRecent = (term) => {
    setQ(term);
    inputRef.current?.focus();
  };

  const clearRecent = () => {
    try { localStorage.removeItem(RECENT_KEY); } catch { /* ignore */ }
    setRecent([]);
  };

  const cleanQ = q.trim();
  const hasQuery = cleanQ.length >= 2;

  const showSection = (name, arr) => (tab === 'all' || tab === name) && arr.length > 0;

  return (
    <div
      className="fixed inset-0 z-[90] flex items-start justify-center bg-slate-950/60 backdrop-blur-sm px-3 pt-12 sm:pt-20 pb-6 anim-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="Smart Search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-white/95 dark:bg-slate-900/95 backdrop-blur-2xl shadow-2xl overflow-hidden pop-in flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Header */}
        <div className="flex items-center gap-2.5 px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800">
          <svg viewBox="0 0 24 24" className="w-5 h-5 text-slate-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search PYQs, Q&A, confessions, teachers, exams…"
            className="flex-1 bg-transparent text-base sm:text-[15px] outline-none placeholder:text-slate-400"
            maxLength={100}
          />
          {q && (
            <button
              type="button"
              onClick={() => { setQ(''); inputRef.current?.focus(); }}
              className="text-xs px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Clear search"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-medium px-3 py-1.5 rounded-full border border-slate-200 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white hover:bg-slate-200/80 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            aria-label="Close search"
          >
            Close
          </button>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-200/70 dark:border-slate-800 overflow-x-auto" role="tablist" aria-label="Search categories">
          {FILTER_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-brand-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Results / Quick Jumps Body */}
        <div className="overflow-y-auto p-3 sm:p-4 space-y-4">
          {!hasQuery && (
            <>
              {recent.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
                    <span className="font-semibold">Recent searches</span>
                    <button type="button" onClick={clearRecent} className="hover:text-slate-900 dark:hover:text-white">
                      Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recent.map((term) => (
                      <button
                        key={term}
                        type="button"
                        onClick={() => pickRecent(term)}
                        className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Quick jump</p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {QUICK_JUMPS.map((item) => (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => go(item.to)}
                      className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800 hover:border-brand-500/40 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-left transition-all"
                    >
                      <span className="text-lg shrink-0">{item.icon}</span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold truncate">
                          {item.title}
                          {item.to === '/saved' && savedCount > 0 ? ` (${savedCount})` : ''}
                        </p>
                        <p className="text-xs opacity-65 truncate">{item.desc}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {hasQuery && loading && (
            <div className="space-y-2 py-2">
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
              <div className="skeleton h-12 w-full" />
            </div>
          )}

          {hasQuery && !loading && results.total === 0 && (
            <div className="text-center py-8 space-y-2">
              <p className="text-sm font-medium">No matches found for &ldquo;{cleanQ}&rdquo;</p>
              <p className="text-xs opacity-65">Try a different keyword or jump directly into a section:</p>
              <div className="flex flex-wrap justify-center gap-2 pt-2">
                <button type="button" onClick={() => go(`/pyq?q=${encodeURIComponent(cleanQ)}`, cleanQ)} className="btn-ghost text-xs !py-1.5">
                  Search in PYQs
                </button>
                <button type="button" onClick={() => go(`/discussions?q=${encodeURIComponent(cleanQ)}`, cleanQ)} className="btn-ghost text-xs !py-1.5">
                  Search in Q&amp;A
                </button>
                <button type="button" onClick={() => go(`/confessions?q=${encodeURIComponent(cleanQ)}`, cleanQ)} className="btn-ghost text-xs !py-1.5">
                  Search in Confessions
                </button>
              </div>
            </div>
          )}

          {hasQuery && !loading && results.total > 0 && (
            <div className="space-y-4">
              {showSection('pyqs', results.pyqs) && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">PYQ Bank ({results.pyqs.length})</h3>
                  {results.pyqs.map((p) => (
                    <div key={p._id} className="flex items-center gap-2 p-2.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors">
                      <button
                        type="button"
                        onClick={() => go(`/pyq?q=${encodeURIComponent(p.title)}`, cleanQ)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-sm font-semibold truncate">{p.title}</p>
                        <p className="text-xs opacity-65 truncate">
                          {p.branch} · {p.subject} · {p.year}
                          {p.examType && p.examType !== 'Other' ? ` · ${p.examType}` : ''}
                        </p>
                      </button>
                      <SaveButton
                        compact
                        itemType="pyq"
                        refId={p._id}
                        snapshot={{
                          title: p.title,
                          subtitle: `${p.branch} · ${p.subject} · ${p.year}`,
                          meta: p.fileName || p.examType || 'PYQ Paper',
                          link: `/pyq?q=${encodeURIComponent(p.title)}`
                        }}
                      />
                    </div>
                  ))}
                </section>
              )}

              {showSection('discussions', results.discussions) && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Campus Q&amp;A ({results.discussions.length})</h3>
                  {results.discussions.map((d) => (
                    <div key={d._id} className="flex items-center gap-2 p-2.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors">
                      <button
                        type="button"
                        onClick={() => go(`/discussions?q=${encodeURIComponent(d.title)}`, cleanQ)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-sm font-semibold truncate">{d.title}</p>
                        <p className="text-xs opacity-65 truncate">
                          Asked by {d.author} · {d.answersCount} {d.answersCount === 1 ? 'answer' : 'answers'} · {d.likesCount} {d.likesCount === 1 ? 'like' : 'likes'}
                        </p>
                      </button>
                      <SaveButton
                        compact
                        itemType="discussion"
                        refId={d._id}
                        snapshot={{
                          title: d.title,
                          subtitle: d.content || `Asked by ${d.author}`,
                          meta: `${d.answersCount} answers`,
                          link: `/discussions?q=${encodeURIComponent(d.title)}`
                        }}
                      />
                    </div>
                  ))}
                </section>
              )}

              {showSection('confessions', results.confessions) && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Anonymous Confessions ({results.confessions.length})</h3>
                  {results.confessions.map((c) => (
                    <div key={c._id} className="flex items-center gap-2 p-2.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors">
                      <button
                        type="button"
                        onClick={() => go(`/confessions?q=${encodeURIComponent(c.title || c.body.slice(0, 40))}`, cleanQ)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-sm font-semibold truncate">{c.title || c.body}</p>
                        <p className="text-xs opacity-65 truncate">
                          {c.category} · #{c.number} · {c.alias} · {c.replyCount} {c.replyCount === 1 ? 'reply' : 'replies'}
                        </p>
                      </button>
                      <SaveButton
                        compact
                        itemType="confession"
                        refId={c._id}
                        snapshot={{
                          title: c.title || c.body.slice(0, 90),
                          subtitle: c.body,
                          meta: `${c.category} · Anonymous #${c.number}`,
                          link: `/confessions?q=${encodeURIComponent(c.title || c.body.slice(0, 40))}`
                        }}
                      />
                    </div>
                  ))}
                </section>
              )}

              {showSection('teachers', results.teachers) && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Teachers ({results.teachers.length})</h3>
                  {results.teachers.map((t) => (
                    <div key={t._id} className="flex items-center gap-2 p-2.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors">
                      <button
                        type="button"
                        onClick={() => go(`/teachers/${t._id}`, cleanQ)}
                        className="flex-1 min-w-0 text-left"
                      >
                        <p className="text-sm font-semibold truncate">{t.name}</p>
                        <p className="text-xs opacity-65 truncate">
                          {t.department || 'Faculty'}
                          {t.subjects?.length ? ` · ${t.subjects.slice(0, 3).join(', ')}` : ''}
                          {` · ${t.ratingCount || 0} ratings`}
                        </p>
                      </button>
                      <SaveButton
                        compact
                        itemType="teacher"
                        refId={t._id}
                        snapshot={{
                          title: t.name,
                          subtitle: t.subjects?.join(', ') || t.department || 'Campus Faculty',
                          meta: `${t.department || 'Faculty'} · ${t.ratingCount || 0} ratings`,
                          link: `/teachers/${t._id}`
                        }}
                      />
                    </div>
                  ))}
                </section>
              )}

              {showSection('exams', results.exams) && (
                <section className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Upcoming Exams ({results.exams.length})</h3>
                  {results.exams.map((ex) => (
                    <button
                      key={ex._id}
                      type="button"
                      onClick={() => go('/exams', cleanQ)}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-slate-100/80 dark:hover:bg-slate-800/70 transition-colors"
                    >
                      <p className="text-sm font-semibold truncate">{ex.title}</p>
                      <p className="text-xs opacity-65 truncate">
                        {[ex.subject, ex.branch, ex.examDate ? new Date(ex.examDate).toLocaleDateString([], { day: 'numeric', month: 'short' }) : '', ex.venue].filter(Boolean).join(' · ')}
                      </p>
                    </button>
                  ))}
                </section>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
