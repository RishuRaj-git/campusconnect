import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { usePageMeta } from '../hooks/usePageMeta';

const MAX_PERSONAL_EXAMS = 2;
const EXAM_TYPES = ['Mid-Term', 'End-Term', 'Internal', 'Practical', 'Other'];
const EMPTY_FORM = { title: '', subject: '', branch: '', examDate: '', examType: 'End-Term', venue: '' };

export function useNow(step = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!step) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), step);
    return () => clearInterval(t);
  }, [step]);
  return now;
}

// Whole-calendar-day difference: an exam later today is "0 days" (TODAY),
// tomorrow is 1 — not a rounded 0.5/1.5 like raw millisecond division.
export function daysUntil(target, now = Date.now()) {
  const midnight = (d) => {
    const x = new Date(d);
    return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  };
  return Math.round((midnight(target) - midnight(now)) / 86400000);
}

export function diffParts(target, now) {
  let s = Math.max(0, Math.floor((new Date(target).getTime() - now) / 1000));
  const d = Math.floor(s / 86400); s %= 86400;
  const h = Math.floor(s / 3600); s %= 3600;
  const m = Math.floor(s / 60);
  return { d, h, m, s: s % 60 };
}

// chill (>30d) → soon (≤30d) → hurry (≤7d)
export function urgency(days) {
  if (days <= 7) return 'hurry';
  if (days <= 30) return 'soon';
  return 'chill';
}

const pad = (n) => String(n).padStart(2, '0');

export function CountdownDigits({ target, now }) {
  const { d, h, m, s } = diffParts(target, now);
  const cells = [[d, 'days'], [pad(h), 'hrs'], [pad(m), 'min'], [pad(s), 'sec']];
  return (
    <div className="flex items-center gap-1.5">
      {cells.map(([v, label], i) => (
        <span key={label} className="flex items-center gap-1.5">
          <span className="flex flex-col items-center">
            <span className="count-digit">{v}</span>
            <span className="text-[10px] opacity-60 mt-0.5">{label}</span>
          </span>
          {i < 3 && <span className="font-bold opacity-40 -mt-4">:</span>}
        </span>
      ))}
    </div>
  );
}

// Sleek one-liner: illuminating pointer, constantly blinking, leaving a trail.
export function HurryLine({ exam, days, editable = false }) {
  if (!exam) return null;
  const dayNum = new Date(exam.examDate).getDate();
  return (
    <Link to="/exams" title={editable ? 'Click to edit exam dates' : 'View exam schedule'} className="sleek-line anim-fade-in hover:border-red-500/60 transition-colors">
      <span className="pointer" aria-hidden />
      <span className="text-sm font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
        {exam.isPersonal ? exam.title : `Semester exam on ${dayNum}`} <span className="opacity-40">·</span>{' '}
        <span className="text-red-500">{days === 0 ? 'today' : `${days} day${days !== 1 ? 's' : ''} left`}</span>
      </span>
      <span className="text-xs opacity-40 ml-auto shrink-0">{editable ? '✎ edit' : 'view →'}</span>
    </Link>
  );
}

// Home-page widget: next upcoming exam (personal or campus) with live countdown
export function ExamCountdown() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [count, setCount] = useState(0);
  const [personalCount, setPersonalCount] = useState(0);

  const next = items[0] || null;
  const now = useNow(next ? 1000 : null);

  useEffect(() => {
    let cancelled = false;
    api.get('/exams', { params: { limit: 6 } })
      .then((r) => {
        if (cancelled) return;
        const list = Array.isArray(r.data) ? r.data : [];
        setItems(list);
        setCount(Number(r.headers['x-total-count']) || list.length);
        const headerPersonal = Number(r.headers['x-personal-count']);
        setPersonalCount(Number.isFinite(headerPersonal) ? headerPersonal : list.filter((e) => e.isPersonal).length);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user]);

  if (!next) {
    return (
      <Link to="/exams" className="card lift reveal flex items-center justify-between gap-3">
        <div>
          <h3 className="font-bold">📝 Exam Season</h3>
          <p className="text-sm opacity-70">
            {user ? 'Add up to 2 personal exam countdowns of your own.' : 'No exam dates yet — add up to 2 personal exam countdowns.'}
          </p>
        </div>
        <span className="btn-primary text-sm whitespace-nowrap shrink-0">+ Add Exam</span>
      </Link>
    );
  }

  const days = Math.max(0, daysUntil(next.examDate, now));
  const level = urgency(days);
  const extraPersonal = items.filter((e) => e.isPersonal && e._id !== next._id);

  return (
    <div className="space-y-2">
      {level === 'hurry' && <HurryLine exam={next} days={days} />}
      <div className={`card lift reveal ${level === 'hurry' ? 'hurry border-red-500/60' : level === 'soon' ? 'border-amber-400/60' : ''}`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className={`text-xs font-bold uppercase tracking-widest ${level === 'hurry' ? 'text-red-600 hurry-blink' : 'opacity-60'}`}>
              {next.isPersonal
                ? (level === 'hurry' ? '🔥 My exam — hurry up!' : '⭐ My personal countdown')
                : (level === 'hurry' ? '🔥 Exam week — hurry up!' : level === 'soon' ? '⏳ Coming soon' : '📝 Next exam')}
            </p>
            <h3 className="font-display font-bold text-xl truncate">{next.title}</h3>
            <p className="text-sm opacity-60">
              {next.subject ? `${next.subject} • ` : ''}
              {next.branch ? `${next.branch} • ` : ''}
              {new Date(next.examDate).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            </p>
          </div>
          <CountdownDigits target={next.examDate} now={now} />
        </div>

        {extraPersonal.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
            {extraPersonal.slice(0, 2).map((pe) => {
              const pDays = Math.max(0, daysUntil(pe.examDate, now));
              return (
                <div key={pe._id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-medium">
                    <span className="text-brand-600 dark:text-accent-400 mr-1.5">Personal</span>
                    {pe.title}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                    {pDays === 0 ? 'TODAY!' : `${pDays}d left`}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap gap-2 mt-3">
          <Link to="/exams" className="btn-ghost text-sm !py-1.5">
            {user && personalCount < MAX_PERSONAL_EXAMS
              ? `+ My Exam (${personalCount}/${MAX_PERSONAL_EXAMS})`
              : `All ${count} exam${count === 1 ? '' : 's'} →`}
          </Link>
          <Link to="/pyq" className="btn-primary text-sm !py-1.5">Revise PYQs</Link>
        </div>
      </div>
    </div>
  );
}

export function ExamsPage() {
  const { user, isAdmin } = useAuth();
  usePageMeta({ title: 'Exam Season', description: 'Semester exam dates and personal live countdowns on CampusConnect.' });

  const [exams, setExams] = useState([]);
  const [showAll, setShowAll] = useState(false);

  // Personal countdown form state (available to every logged-in user, max 2)
  const [personalForm, setPersonalForm] = useState(EMPTY_FORM);
  const [savingPersonal, setSavingPersonal] = useState(false);
  const [personalError, setPersonalError] = useState('');

  // Official campus-wide exam form state (admin only)
  const [campusOpen, setCampusOpen] = useState(false);
  const [campusForm, setCampusForm] = useState(EMPTY_FORM);
  const [savingCampus, setSavingCampus] = useState(false);
  const [campusError, setCampusError] = useState('');

  // Inline delete confirmation (iframe-safe, avoids window.confirm)
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [feedback, setFeedback] = useState('');

  const personalExams = exams.filter((e) => e.isPersonal);
  const officialExams = exams.filter((e) => !e.isPersonal);
  const personalRemaining = Math.max(0, MAX_PERSONAL_EXAMS - personalExams.length);

  // Tick every second when user has upcoming personal countdowns so digits stay live
  const hasUpcomingPersonal = personalExams.some((e) => new Date(e.examDate).getTime() > Date.now());
  const now = useNow(hasUpcomingPersonal ? 1000 : 30000);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/exams', {
        params: {
          includeAllPersonal: 1,
          ...(showAll ? { all: 1 } : {})
        }
      });
      setExams(Array.isArray(data) ? data : []);
    } catch {
      // keep the current list on transient errors
    }
  }, [showAll]);

  useEffect(() => { load(); }, [load, user]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(''), 3000);
    return () => clearTimeout(t);
  }, [feedback]);

  const submitPersonal = async (e) => {
    e.preventDefault();
    setPersonalError('');
    if (personalExams.length >= MAX_PERSONAL_EXAMS) {
      setPersonalError(`You can add a maximum of ${MAX_PERSONAL_EXAMS} personal exam countdowns.`);
      return;
    }
    const when = new Date(personalForm.examDate);
    if (Number.isNaN(when.getTime())) {
      setPersonalError('Please pick a valid date and time.');
      return;
    }
    setSavingPersonal(true);
    try {
      await api.post('/exams', {
        ...personalForm,
        scope: 'personal',
        examDate: when.toISOString()
      });
      setPersonalForm(EMPTY_FORM);
      setFeedback('Personal exam countdown added.');
      await load();
    } catch (err) {
      setPersonalError(err.response?.data?.error || 'Could not add personal exam countdown.');
    } finally {
      setSavingPersonal(false);
    }
  };

  const submitCampus = async (e) => {
    e.preventDefault();
    setCampusError('');
    const when = new Date(campusForm.examDate);
    if (Number.isNaN(when.getTime())) {
      setCampusError('Please pick a valid date and time.');
      return;
    }
    setSavingCampus(true);
    try {
      await api.post('/exams', {
        ...campusForm,
        scope: 'campus',
        examDate: when.toISOString()
      });
      setCampusForm(EMPTY_FORM);
      setCampusOpen(false);
      setFeedback('Official campus exam added.');
      await load();
    } catch (err) {
      setCampusError(err.response?.data?.error || 'Could not add campus exam.');
    } finally {
      setSavingCampus(false);
    }
  };

  const confirmDelete = async (exam) => {
    setDeletingId(exam._id);
    try {
      await api.delete(`/exams/${exam._id}`);
      setConfirmDeleteId(null);
      setFeedback(`Deleted "${exam.title}".`);
      await load();
    } catch (err) {
      setFeedback(err.response?.data?.error || 'Delete failed.');
    } finally {
      setDeletingId(null);
    }
  };

  const hurryOne = exams.map((e) => ({ e, days: daysUntil(e.examDate, now) })).find((x) => x.days <= 7 && x.days >= 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display font-bold text-2xl">📝 Exam Season</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track official campus dates and add up to {MAX_PERSONAL_EXAMS} private countdowns of your own.
          </p>
        </div>
        {feedback && (
          <p className="text-xs font-medium text-brand-600 dark:text-accent-400 anim-fade-in">
            {feedback}
          </p>
        )}
      </div>

      {hurryOne && <HurryLine exam={hurryOne.e} days={hurryOne.days} editable={isAdmin} />}

      {/* ---------- Section 1: My Personal Exam Countdowns (Max 2 per user) ---------- */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 px-0.5">
          <h3 className="font-display font-bold text-base sm:text-lg">My Personal Countdowns</h3>
          {user && (
            <span className={`text-xs font-semibold tabular-nums ${personalRemaining === 0 ? 'text-amber-600 dark:text-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>
              {personalExams.length} / {MAX_PERSONAL_EXAMS} used
            </span>
          )}
        </div>

        {!user ? (
          <div className="card flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold text-sm">Add your own exam countdowns</p>
              <p className="text-xs opacity-70 mt-0.5">
                Log in to create up to {MAX_PERSONAL_EXAMS} private exam countdowns visible only to you.
              </p>
            </div>
            <Link to="/auth" className="btn-primary text-xs !py-2 shrink-0">Login / Sign up</Link>
          </div>
        ) : (
          <>
            {personalExams.length > 0 && (
              <div className="space-y-2.5">
                {personalExams.map((e) => {
                  const isPast = new Date(e.examDate).getTime() <= now;
                  const days = daysUntil(e.examDate, now);
                  const level = isPast ? 'done' : urgency(days);
                  const confirming = confirmDeleteId === e._id;

                  return (
                    <div
                      key={e._id}
                      className={`card lift border-l-4 ${
                        level === 'hurry'
                          ? 'hurry border-l-red-500 border-red-500/50'
                          : level === 'soon'
                            ? 'border-l-amber-400 border-amber-400/50'
                            : 'border-l-brand-500 dark:border-l-accent-400'
                      }`}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2 mb-0.5">
                            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-brand-600 dark:text-accent-400">
                              <span>Personal</span>
                              <span className="opacity-40">·</span>
                              <span className="text-slate-500 dark:text-slate-400">{e.examType}</span>
                            </div>
                          </div>
                          <h4 className="font-display font-bold text-lg leading-snug break-words">
                            {level === 'hurry' ? '🔥 ' : ''}{e.title}
                          </h4>
                          <p className="text-xs opacity-65 mt-0.5">
                            {e.subject ? `${e.subject} • ` : ''}
                            {e.venue ? `📍 ${e.venue} • ` : ''}
                            📅 {new Date(e.examDate).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>

                        <div className="flex flex-wrap sm:flex-col items-center sm:items-end justify-between gap-2.5 shrink-0">
                          {isPast ? (
                            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                              Completed ✅
                            </span>
                          ) : (
                            <CountdownDigits target={e.examDate} now={now} />
                          )}

                          {confirming ? (
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs opacity-70">Remove?</span>
                              <button
                                type="button"
                                disabled={deletingId === e._id}
                                onClick={() => confirmDelete(e)}
                                className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-500 active:scale-95 transition-transform"
                              >
                                {deletingId === e._id ? 'Deleting…' : 'Yes'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="btn-ghost !px-2.5 !py-1 text-xs"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(e._id)}
                              className="btn-ghost !px-2.5 !py-1 text-xs font-medium text-red-600 dark:text-red-400"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {personalRemaining > 0 ? (
              <form onSubmit={submitPersonal} className="card space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <h4 className="font-bold text-sm">+ Add personal countdown</h4>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Private to you · {personalRemaining} slot{personalRemaining === 1 ? '' : 's'} left
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  <input
                    className="input"
                    placeholder="Exam title * (e.g. DBMS Mid-Term)"
                    value={personalForm.title}
                    onChange={(e) => setPersonalForm({ ...personalForm, title: e.target.value })}
                    maxLength={120}
                    required
                  />
                  <input
                    className="input"
                    type="datetime-local"
                    aria-label="Exam date and time"
                    value={personalForm.examDate}
                    onChange={(e) => setPersonalForm({ ...personalForm, examDate: e.target.value })}
                    required
                  />
                  <input
                    className="input"
                    placeholder="Subject (optional)"
                    value={personalForm.subject}
                    onChange={(e) => setPersonalForm({ ...personalForm, subject: e.target.value })}
                    maxLength={80}
                  />
                  <select
                    className="input"
                    aria-label="Exam type"
                    value={personalForm.examType}
                    onChange={(e) => setPersonalForm({ ...personalForm, examType: e.target.value })}
                  >
                    {EXAM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                  <input
                    className="input sm:col-span-2"
                    placeholder="Venue / room (optional)"
                    value={personalForm.venue}
                    onChange={(e) => setPersonalForm({ ...personalForm, venue: e.target.value })}
                    maxLength={120}
                  />
                </div>
                {personalError && <p className="text-xs font-medium text-red-600 dark:text-red-400">{personalError}</p>}
                <button type="submit" disabled={savingPersonal} className="btn-primary text-sm">
                  {savingPersonal ? 'Adding…' : 'Add Countdown'}
                </button>
              </form>
            ) : (
              <div className="rounded-xl border border-amber-400/40 bg-amber-50/70 dark:bg-amber-950/25 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                You&apos;ve reached the maximum of <b>{MAX_PERSONAL_EXAMS} personal exam countdowns</b>. Delete one above to add a new one.
              </div>
            )}
          </>
        )}
      </section>

      {/* ---------- Section 2: Official Campus Schedule ---------- */}
      <section className="space-y-2.5 pt-1">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <h3 className="font-display font-bold text-base sm:text-lg">Official Campus Schedule</h3>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs sm:text-sm cursor-pointer">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Show past exams
            </label>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setCampusOpen((v) => !v)}
                className="btn-ghost !px-3 !py-1 text-xs"
              >
                {campusOpen ? 'Close' : '+ Campus Exam'}
              </button>
            )}
          </div>
        </div>

        {isAdmin && campusOpen && (
          <form onSubmit={submitCampus} className="card space-y-2.5 pop-in">
            <h4 className="font-bold text-sm">+ Add official campus exam (visible to everyone)</h4>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                className="input"
                placeholder="Title * (e.g. End Semester Exam)"
                value={campusForm.title}
                onChange={(e) => setCampusForm({ ...campusForm, title: e.target.value })}
                maxLength={120}
                required
              />
              <input
                className="input"
                placeholder="Subject"
                value={campusForm.subject}
                onChange={(e) => setCampusForm({ ...campusForm, subject: e.target.value })}
                maxLength={80}
              />
              <input
                className="input"
                type="datetime-local"
                aria-label="Campus exam date and time"
                value={campusForm.examDate}
                onChange={(e) => setCampusForm({ ...campusForm, examDate: e.target.value })}
                required
              />
              <select
                className="input"
                aria-label="Campus exam type"
                value={campusForm.examType}
                onChange={(e) => setCampusForm({ ...campusForm, examType: e.target.value })}
              >
                {EXAM_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <input
                className="input"
                placeholder="Branch (optional)"
                value={campusForm.branch}
                onChange={(e) => setCampusForm({ ...campusForm, branch: e.target.value })}
                maxLength={40}
              />
              <input
                className="input"
                placeholder="Venue (optional)"
                value={campusForm.venue}
                onChange={(e) => setCampusForm({ ...campusForm, venue: e.target.value })}
                maxLength={120}
              />
            </div>
            {campusError && <p className="text-xs font-medium text-red-600 dark:text-red-400">{campusError}</p>}
            <button type="submit" disabled={savingCampus} className="btn-primary text-sm">
              {savingCampus ? 'Publishing…' : 'Publish to Campus'}
            </button>
          </form>
        )}

        <div className="space-y-2">
          {officialExams.map((e, i) => {
            const days = daysUntil(e.examDate, now);
            const level = days < 0 ? 'done' : urgency(days);
            const confirming = confirmDeleteId === e._id;
            return (
              <div
                key={e._id}
                className={`card lift reveal ${level === 'hurry' ? 'hurry border-red-500/60' : ''}`}
                style={{ '--d': `${Math.min(i, 8) * 45}ms` }}
              >
                <div className="flex flex-wrap justify-between gap-2 items-center">
                  <div>
                    <h4 className="font-bold">
                      {level === 'hurry' ? '🔥 ' : ''}{e.title}{' '}
                      <span className="text-xs font-normal opacity-60">{e.examType}</span>
                    </h4>
                    <p className="text-xs opacity-60">
                      {e.subject}{e.branch ? ` • ${e.branch}` : ''}{e.venue ? ` • 📍 ${e.venue}` : ''} • by {e.author}
                    </p>
                    <p className="text-sm mt-0.5">
                      📅 {new Date(e.examDate).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} —{' '}
                      <b className={level === 'hurry' ? 'text-red-600' : ''}>
                        {days < 0 ? 'done ✅' : days === 0 ? 'TODAY!' : `${days} day${days > 1 ? 's' : ''} left`}
                      </b>
                    </p>
                  </div>
                  {isAdmin && (
                    confirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === e._id}
                          onClick={() => confirmDelete(e)}
                          className="px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold"
                        >
                          {deletingId === e._id ? 'Deleting…' : 'Confirm'}
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="btn-ghost !py-1 !px-2 text-xs">
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button type="button" className="btn-ghost !py-1 text-xs text-red-600" onClick={() => setConfirmDeleteId(e._id)}>
                        Delete
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
          {officialExams.length === 0 && (
            <div className="card text-sm opacity-60">
              No official campus exams scheduled yet.
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
