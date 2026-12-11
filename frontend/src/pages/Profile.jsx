import { useState, useEffect, useCallback } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { useSaved } from '../context/SavedContext';
import { usePageMeta } from '../hooks/usePageMeta';
import { SavedItemsPanel } from './Saved';

const DEFAULT_BADGES = [
  { id: 'pyq-contributor', icon: '📚', name: 'PYQ Contributor', category: 'PYQs', desc: 'Upload your first previous year paper or study notes.', earned: false, progress: 0, target: 1 },
  { id: 'pyq-champion', icon: '🏆', name: 'PYQ Champion', category: 'PYQs', desc: 'Share 5 or more PYQs to help juniors ace exams.', earned: false, progress: 0, target: 5 },
  { id: 'exam-lifesaver', icon: '⚡', name: 'Exam Lifesaver', category: 'Impact', desc: 'Reach 25 total downloads on your uploaded papers.', earned: false, progress: 0, target: 25 },
  { id: 'helpful-solver', icon: '💡', name: 'Helpful Solver', category: 'Knowledge', desc: 'Write 3+ Q&A answers or earn 5+ helpful upvotes.', earned: false, progress: 0, target: 3 },
  { id: 'top-contributor', icon: '🌟', name: 'Useful Info Star', category: 'Knowledge', desc: 'Receive 15+ upvotes across your campus questions & answers.', earned: false, progress: 0, target: 15 },
  { id: 'campus-active', icon: '🔥', name: 'Active Voice', category: 'Activity', desc: 'Stay active with 5+ combined posts, answers, PYQs, or chats.', earned: false, progress: 0, target: 5 },
  { id: 'curious-mind', icon: '❓', name: 'Conversation Starter', category: 'Activity', desc: 'Post your first question in Campus Queries.', earned: false, progress: 0, target: 1 },
  { id: 'verified-profile', icon: '✅', name: 'Campus Identity', category: 'Profile', desc: 'Complete your branch, semester, and bio.', earned: false, progress: 0, target: 3 }
];

function fmtJoinDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString([], { month: 'short', year: 'numeric' });
}

function fmtShortDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function BadgeCard({ badge }) {
  const pct = badge.target > 0 ? Math.min(100, Math.round((badge.progress / badge.target) * 100)) : 0;
  return (
    <div
      className={`rounded-2xl border p-3.5 transition-all flex flex-col justify-between gap-2.5 ${
        badge.earned
          ? 'border-brand-500/35 bg-gradient-to-br from-brand-500/10 via-white/90 to-fuchsia-500/10 dark:from-brand-500/20 dark:via-slate-900/90 dark:to-accent-400/10 shadow-sm'
          : 'border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 opacity-85'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`w-10 h-10 rounded-xl grid place-items-center text-lg shrink-0 border ${
            badge.earned
              ? 'bg-white dark:bg-slate-950 border-brand-400/40 shadow-sm'
              : 'bg-slate-200/70 dark:bg-slate-800/80 border-slate-300/60 dark:border-slate-700 grayscale'
          }`}
        >
          {badge.icon}
        </span>
        <div className="min-w-0 flex-1">
          <h4 className="font-display font-bold text-sm leading-snug">{badge.name}</h4>
          <p className="text-xs opacity-70 mt-0.5 leading-snug">{badge.desc}</p>
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] tabular-nums">
          <span className="opacity-65">
            {badge.category}
            <span className="mx-1 opacity-45" aria-hidden="true">·</span>
            <span className={badge.earned ? 'text-emerald-600 dark:text-emerald-400 font-semibold opacity-100' : 'opacity-80'}>
              {badge.earned ? 'Earned' : 'Locked'}
            </span>
          </span>
          <span className="opacity-65">{badge.progress}/{badge.target}</span>
        </div>
        <div className="h-1.5 rounded-full bg-slate-200/90 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-500 ${
              badge.earned
                ? 'bg-gradient-to-r from-brand-600 via-fuchsia-500 to-emerald-500'
                : 'bg-slate-400/70 dark:bg-slate-600'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
    </div>
  );
}

export default function Profile() {
  const { user } = useAuth();
  const { count: savedCount } = useSaved();
  const { username: paramName } = useParams();
  const nav = useNavigate();

  const viewing = paramName || user;
  const own = Boolean(user && viewing === user);

  const [p, setP] = useState(null);
  const [loading, setLoading] = useState(false);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState('overview');
  const [imgDead, setImgDead] = useState(false);

  // Edit profile state
  const [form, setForm] = useState({ branch: '', semester: '', year: '', enrollmentNo: '', bio: '' });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profileNotice, setProfileNotice] = useState({ type: '', text: '' });

  // Quick-post state (inline Ask a Question / Share Info right from Profile)
  const [quickOpen, setQuickOpen] = useState(false);
  const [qTitle, setQTitle] = useState('');
  const [qContent, setQContent] = useState('');
  const [postingQ, setPostingQ] = useState(false);
  const [postNotice, setPostNotice] = useState({ type: '', text: '' });

  usePageMeta(
    viewing
      ? { title: `${viewing}'s profile`, description: `${viewing} on CampusConnect — badges, PYQs, Q&A contributions and saved items.` }
      : { title: 'Profile', noindex: true }
  );

  const fetchProfile = useCallback(async (isCancelled = () => false) => {
    if (!viewing) return;
    setLoading(true);
    setMissing(false);
    try {
      const { data } = await api.get(`/profile/${encodeURIComponent(viewing)}`);
      if (isCancelled()) return;
      if (!data || !data.username) {
        setMissing(true);
        return;
      }
      setP(data);
      setForm({
        branch: data.branch || '',
        semester: data.semester ?? '',
        year: data.year || '',
        enrollmentNo: data.enrollmentNo || '',
        bio: data.bio || ''
      });
    } catch {
      if (!isCancelled()) setMissing(true);
    } finally {
      if (!isCancelled()) setLoading(false);
    }
  }, [viewing]);

  useEffect(() => {
    let cancelled = false;
    setP(null);
    setTab('overview');
    setProfileNotice({ type: '', text: '' });
    setPostNotice({ type: '', text: '' });
    fetchProfile(() => cancelled);
    return () => { cancelled = true; };
  }, [fetchProfile]);

  useEffect(() => { setImgDead(false); }, [viewing, p?.avatarUrl]);

  // Logged-out visitor view — welcoming preview of badges + quick login + local saved items
  if (!viewing) {
    return (
      <div className="space-y-4">
        <section className="hero-stage px-5 sm:px-8 py-9 sm:py-11 anim-fade-up">
          <div aria-hidden className="hero-mesh">
            <div className="aurora-blob aurora-1" />
            <div className="aurora-blob aurora-2" />
            <div className="aurora-blob aurora-3" />
            <div className="aurora-blob aurora-4" />
          </div>
          <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5 text-white">
              <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight">Your Campus Identity</h1>
              <p className="text-sm sm:text-base text-white/85 max-w-xl">
                Track your PYQ uploads, share helpful answers, unlock contribution badges, and keep all your saved papers in one place.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                to="/auth"
                className="inline-flex items-center justify-center rounded-xl bg-white text-slate-950 hover:bg-white/92 active:scale-95 font-semibold px-5 py-2.5 shadow-lg shadow-black/25 transition-all whitespace-nowrap"
              >
                Login / Sign up
              </Link>
              <Link
                to="/saved"
                className="inline-flex items-center justify-center rounded-xl border border-white/25 bg-white/12 hover:bg-white/20 text-white font-medium px-4 py-2.5 backdrop-blur-md transition-all whitespace-nowrap"
              >
                🔖 Saved ({savedCount})
              </Link>
            </div>
          </div>
        </section>

        <div className="card space-y-3">
          <div>
            <h2 className="font-display font-bold text-lg">Earn Campus Badges</h2>
            <p className="text-xs opacity-65">Upload PYQs, help juniors in Q&amp;A, and stay active to unlock badges on your profile.</p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {DEFAULT_BADGES.slice(0, 4).map((b) => <BadgeCard key={b.id} badge={b} />)}
          </div>
        </div>

        {savedCount > 0 && <SavedItemsPanel embedded />}
      </div>
    );
  }

  if (loading && !p) {
    return (
      <div className="space-y-4">
        <div className="skeleton h-52 w-full" />
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28" />)}
        </div>
      </div>
    );
  }

  if (missing || !p) {
    return (
      <div className="card text-center py-10 space-y-2 anim-fade-in">
        <p className="text-lg font-bold">User &ldquo;{viewing}&rdquo; not found</p>
        <p className="text-sm opacity-65">Check the username or head back to the campus feed.</p>
        <Link to="/" className="btn-ghost text-sm inline-block mt-2">← Back home</Link>
      </div>
    );
  }

  const stats = p.stats || { discussionCount: 0, pyqCount: 0, pyqDownloads: 0, answerCount: 0, helpfulLikes: 0, chatCount: 0 };
  const badges = Array.isArray(p.badges) && p.badges.length > 0 ? p.badges : DEFAULT_BADGES;
  const earnedBadges = badges.filter((b) => b.earned);
  const lockedBadges = badges.filter((b) => !b.earned);
  const recentPyqs = p.recentPyqs || [];
  const recentDiscussions = p.recentDiscussions || [];

  const saveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setProfileNotice({ type: '', text: '' });
    try {
      const { data } = await api.put('/profile', form);
      setP((prev) => ({ ...prev, ...data }));
      setForm({
        branch: data.branch || '',
        semester: data.semester ?? '',
        year: data.year || '',
        enrollmentNo: data.enrollmentNo || '',
        bio: data.bio || ''
      });
      setProfileNotice({ type: 'success', text: 'Profile updated successfully.' });
      fetchProfile();
    } catch (err) {
      setProfileNotice({ type: 'error', text: err.response?.data?.error || 'Could not save profile.' });
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatar = async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setUploading(true);
    setProfileNotice({ type: '', text: '' });
    const fd = new FormData();
    fd.append('avatar', f);
    try {
      const { data } = await api.post('/profile/avatar', fd);
      setP((prev) => ({ ...prev, avatarUrl: data.avatarUrl }));
      setProfileNotice({ type: 'success', text: 'Profile photo updated.' });
    } catch (err) {
      setProfileNotice({ type: 'error', text: err.response?.data?.error || 'Avatar upload failed.' });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const submitQuickPost = async (e) => {
    e.preventDefault();
    setPostNotice({ type: '', text: '' });
    if (!qTitle.trim()) return;
    setPostingQ(true);
    try {
      await api.post('/discussions', { title: qTitle.trim(), content: qContent.trim() });
      setQTitle('');
      setQContent('');
      setQuickOpen(false);
      setPostNotice({ type: 'success', text: 'Posted to Campus Queries! Your profile stats and badges have been refreshed.' });
      fetchProfile();
    } catch (err) {
      setPostNotice({ type: 'error', text: err.response?.data?.error || 'Could not publish right now.' });
    } finally {
      setPostingQ(false);
    }
  };

  const metaParts = [
    p.branch,
    p.semester ? `Sem ${p.semester}` : '',
    p.year,
    p.joinedAt ? `Joined ${fmtJoinDate(p.joinedAt)}` : ''
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      {/* Attractive Profile Header Card with Aurora Cover */}
      <section className="card !p-0 overflow-hidden pop-in">
        <div className="hero-stage !rounded-none !border-0 h-24 sm:h-28 relative">
          <div aria-hidden className="hero-mesh">
            <div className="aurora-blob aurora-1" />
            <div className="aurora-blob aurora-2" />
            <div className="aurora-blob aurora-3" />
            <div className="aurora-blob aurora-4" />
          </div>
        </div>

        <div className="px-5 sm:px-6 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 relative z-10">
            <div className="flex items-end gap-3.5 min-w-0">
              <div className="relative shrink-0 -mt-10 sm:-mt-12">
                {!imgDead && p.avatarUrl ? (
                  <img
                    src={p.avatarUrl}
                    alt={`${p.username} avatar`}
                    referrerPolicy="no-referrer"
                    onError={() => setImgDead(true)}
                    className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border-4 border-white dark:border-slate-900 shadow-lg bg-slate-100 dark:bg-slate-800"
                  />
                ) : (
                  <span className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl grid place-items-center text-3xl font-display font-bold border-4 border-white dark:border-slate-900 shadow-lg bg-gradient-to-br from-brand-600 to-fuchsia-600 text-white">
                    {p.username.slice(0, 1).toUpperCase()}
                  </span>
                )}
                {own && (
                  <label
                    title="Change profile photo"
                    className="absolute -bottom-1.5 -right-1.5 w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md grid place-items-center text-xs cursor-pointer hover:scale-105 active:scale-95 transition-transform"
                  >
                    {uploading ? '⏳' : '📷'}
                    <input type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={uploadAvatar} disabled={uploading} />
                  </label>
                )}
              </div>

              <div className="pt-2.5 pb-0.5 min-w-0">
                <h1 className="font-display font-bold text-2xl sm:text-3xl tracking-tight leading-tight truncate">{p.username}</h1>
                {metaParts.length > 0 && (
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                    {metaParts.join(' · ')}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {own ? (
                <>
                  <button
                    type="button"
                    onClick={() => setTab(tab === 'edit' ? 'overview' : 'edit')}
                    className="btn-ghost text-xs sm:text-sm !py-1.5 whitespace-nowrap"
                  >
                    {tab === 'edit' ? '← Back to profile' : '✏️ Edit profile'}
                  </button>
                  <Link to="/pyq?tab=upload" className="btn-primary text-xs sm:text-sm !py-1.5 whitespace-nowrap">
                    ⬆ Upload PYQ
                  </Link>
                </>
              ) : (
                user && (
                  <button
                    type="button"
                    className="btn-primary text-sm !py-2 whitespace-nowrap"
                    onClick={() => nav(`/dms?to=${encodeURIComponent(p.username)}`)}
                  >
                    ✉️ Message
                  </button>
                )
              )}
            </div>
          </div>

          {p.bio ? (
            <p className="mt-4 text-sm sm:text-[15px] text-slate-700 dark:text-slate-300 leading-relaxed max-w-2xl">
              {p.bio}
            </p>
          ) : own ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Add your branch, semester, and a short bio in{' '}
              <button type="button" onClick={() => setTab('edit')} className="text-brand-600 dark:text-accent-400 font-semibold hover:underline">
                Edit profile
              </button>{' '}
              to unlock the Campus Identity badge.
            </p>
          ) : null}

          {/* Highlight row of unlocked badge icons */}
          {earnedBadges.length > 0 && (
            <div className="mt-3.5 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-500 dark:text-slate-400">Earned:</span>
              {earnedBadges.map((b, idx) => (
                <span key={b.id} className="inline-flex items-center gap-1 font-medium">
                  <span>{b.icon}</span>
                  <span>{b.name}</span>
                  {idx < earnedBadges.length - 1 && <span className="opacity-35 ml-1" aria-hidden="true">·</span>}
                </span>
              ))}
            </div>
          )}

          {/* 4-column Contribution Stats Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 mt-5 pt-4 border-t border-slate-200/70 dark:border-slate-800">
            <div className="rounded-xl bg-slate-50/90 dark:bg-slate-950/70 px-3.5 py-2.5">
              <p className="text-xs opacity-65">PYQs Shared</p>
              <p className="font-display font-bold text-xl tabular-nums mt-0.5">{stats.pyqCount}</p>
              <p className="text-[11px] opacity-55 tabular-nums">{stats.pyqDownloads} downloads</p>
            </div>
            <div className="rounded-xl bg-slate-50/90 dark:bg-slate-950/70 px-3.5 py-2.5">
              <p className="text-xs opacity-65">Q&amp;A Activity</p>
              <p className="font-display font-bold text-xl tabular-nums mt-0.5">{stats.discussionCount + stats.answerCount}</p>
              <p className="text-[11px] opacity-55 tabular-nums">{stats.discussionCount} asked · {stats.answerCount} answered</p>
            </div>
            <div className="rounded-xl bg-slate-50/90 dark:bg-slate-950/70 px-3.5 py-2.5">
              <p className="text-xs opacity-65">Helpful Upvotes</p>
              <p className="font-display font-bold text-xl tabular-nums mt-0.5">{stats.helpfulLikes}</p>
              <p className="text-[11px] opacity-55">Community usefulness</p>
            </div>
            <div className="rounded-xl bg-slate-50/90 dark:bg-slate-950/70 px-3.5 py-2.5">
              <p className="text-xs opacity-65">Campus Badges</p>
              <p className="font-display font-bold text-xl tabular-nums mt-0.5">
                {earnedBadges.length}<span className="text-sm font-normal opacity-50">/{badges.length}</span>
              </p>
              <p className="text-[11px] opacity-55">{earnedBadges.length > 0 ? 'Keep contributing' : 'Upload to unlock'}</p>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Post Studio (own profile only) — super easy to share anything right here */}
      {own && (
        <section className="card !p-4 sm:!p-5 space-y-3">
          <div>
            <h2 className="font-display font-bold text-base">Quick Post to Campus</h2>
            <p className="text-xs opacity-65">Share a PYQ, ask a question, post anonymously, or add an exam in one click.</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => { setQuickOpen((v) => !v); setPostNotice({ type: '', text: '' }); }}
              className={`w-full justify-center text-xs sm:text-sm !py-2 whitespace-nowrap ${quickOpen ? 'btn-primary' : 'btn-ghost'}`}
            >
              ❓ {quickOpen ? 'Close quick post' : 'Ask / Share Info'}
            </button>
            <Link to="/pyq?tab=upload" className="btn-ghost w-full justify-center text-xs sm:text-sm !py-2 whitespace-nowrap">
              📚 Upload PYQ
            </Link>
            <Link to="/confessions" className="btn-ghost w-full justify-center text-xs sm:text-sm !py-2 whitespace-nowrap">
              🎭 Post Anonymously
            </Link>
            <Link to="/exams" className="btn-ghost w-full justify-center text-xs sm:text-sm !py-2 whitespace-nowrap">
              ⏳ Add Exam
            </Link>
          </div>

          {postNotice.text && (
            <div
              className={`rounded-xl px-3.5 py-2 text-sm border flex flex-wrap items-center justify-between gap-2 ${
                postNotice.type === 'error'
                  ? 'border-red-500/40 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                  : 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              <span>{postNotice.text}</span>
              {postNotice.type === 'success' && (
                <Link to="/discussions" className="text-xs font-semibold underline">View in Q&amp;A →</Link>
              )}
            </div>
          )}

          {quickOpen && (
            <form onSubmit={submitQuickPost} className="space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800 anim-fade-in">
              <input
                className="input"
                placeholder="Question or helpful campus tip in one line *"
                value={qTitle}
                onChange={(e) => setQTitle(e.target.value)}
                maxLength={150}
                required
              />
              <textarea
                className="input"
                rows="3"
                placeholder="Add details, syllabus tips, subject/branch context, or helpful notes… (optional)"
                value={qContent}
                onChange={(e) => setQContent(e.target.value)}
                maxLength={5000}
              />
              <div className="flex items-center justify-end gap-2">
                <button type="button" className="btn-ghost text-sm !py-1.5" onClick={() => setQuickOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary text-sm !py-1.5 px-5" disabled={postingQ}>
                  {postingQ ? 'Posting…' : 'Publish to Q&A'}
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {/* Segmented Navigation Tabs */}
      <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 overflow-x-auto max-w-full" role="tablist" aria-label="Profile sections">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'overview'}
          onClick={() => setTab('overview')}
          className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'overview' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Overview &amp; Badges
        </button>
        {own && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'saved'}
            onClick={() => setTab('saved')}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all whitespace-nowrap tabular-nums ${
              tab === 'saved' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            🔖 Saved ({savedCount})
          </button>
        )}
        {own && (
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'edit'}
            onClick={() => setTab('edit')}
            className={`px-4 py-1.5 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
              tab === 'edit' ? 'bg-brand-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            ✏️ Edit Profile
          </button>
        )}
      </div>

      {/* TAB 1: OVERVIEW — Badges & Recent Contributions */}
      {tab === 'overview' && (
        <div className="space-y-4 anim-fade-in">
          {/* Badges Section */}
          <section className="card space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-bold text-lg">Contribution Badges</h2>
                <p className="text-xs opacity-65">
                  Earned automatically by uploading PYQs, staying active, and sharing helpful answers.
                </p>
              </div>
              <span className="text-xs font-semibold text-brand-600 dark:text-accent-400 tabular-nums">
                {earnedBadges.length} of {badges.length} unlocked
              </span>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[...earnedBadges, ...lockedBadges].map((b) => (
                <BadgeCard key={b.id} badge={b} />
              ))}
            </div>
          </section>

          {/* Recent PYQs & Recent Q&A Contributions */}
          <div className="grid lg:grid-cols-2 gap-4">
            <section className="card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base">Uploaded PYQs ({stats.pyqCount})</h2>
                {own && (
                  <Link to="/pyq?tab=upload" className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline">
                    + Upload PYQ
                  </Link>
                )}
              </div>
              {recentPyqs.length > 0 ? (
                <div className="space-y-2">
                  {recentPyqs.map((item) => (
                    <Link
                      key={item._id}
                      to={`/pyq?q=${encodeURIComponent(item.title)}`}
                      className="block rounded-xl border border-slate-200/70 dark:border-slate-800 p-3 hover:border-brand-500/40 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-all"
                    >
                      <p className="font-semibold text-sm truncate">{item.title}</p>
                      <p className="text-xs opacity-65 mt-0.5 tabular-nums">
                        {item.branch} · {item.subject} · {item.year} · ⬇ {item.downloads || 0}
                      </p>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-5 text-center space-y-2">
                  <p className="text-sm opacity-70">No PYQs uploaded yet.</p>
                  {own && (
                    <Link to="/pyq?tab=upload" className="btn-primary text-xs inline-block">
                      Upload first PYQ to earn 📚 badge
                    </Link>
                  )}
                </div>
              )}
            </section>

            <section className="card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-base">Campus Q&amp;A Posts ({stats.discussionCount})</h2>
                {own && (
                  <button
                    type="button"
                    onClick={() => setQuickOpen(true)}
                    className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline"
                  >
                    + Ask / Share
                  </button>
                )}
              </div>
              {recentDiscussions.length > 0 ? (
                <div className="space-y-2">
                  {recentDiscussions.map((d) => (
                    <Link
                      key={d._id}
                      to={`/discussions?q=${encodeURIComponent(d.title)}`}
                      className="block rounded-xl border border-slate-200/70 dark:border-slate-800 p-3 hover:border-brand-500/40 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-all"
                    >
                      <p className="font-semibold text-sm truncate">{d.title}</p>
                      <p className="text-xs opacity-65 mt-0.5 tabular-nums">
                        👍 {d.likesCount} · 💬 {d.answersCount} {d.answersCount === 1 ? 'answer' : 'answers'}
                        {d.createdAt ? ` · ${fmtShortDate(d.createdAt)}` : ''}
                      </p>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 p-5 text-center space-y-2">
                  <p className="text-sm opacity-70">No campus questions posted yet.</p>
                  {own && (
                    <button type="button" onClick={() => setQuickOpen(true)} className="btn-ghost text-xs">
                      Post your first question
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* TAB 2: SAVED ITEMS */}
      {own && tab === 'saved' && (
        <div className="anim-fade-in">
          <SavedItemsPanel embedded />
        </div>
      )}

      {/* TAB 3: EDIT PROFILE */}
      {own && tab === 'edit' && (
        <form onSubmit={saveProfile} className="card max-w-2xl space-y-4 anim-fade-in">
          <div>
            <h2 className="font-display font-bold text-lg">Edit Profile Details</h2>
            <p className="text-xs opacity-65">Fill in your branch, semester, and bio to unlock the ✅ Campus Identity badge.</p>
          </div>

          {profileNotice.text && (
            <div
              className={`rounded-xl px-3.5 py-2 text-sm border ${
                profileNotice.type === 'error'
                  ? 'border-red-500/40 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                  : 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {profileNotice.text}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs font-medium opacity-85">
              <span>Branch / Department</span>
              <input
                className="input"
                placeholder="e.g. CSE, ECE, B.Sc Physics"
                value={form.branch}
                onChange={(e) => setForm({ ...form, branch: e.target.value })}
                maxLength={50}
              />
            </label>
            <label className="space-y-1 text-xs font-medium opacity-85">
              <span>Semester</span>
              <select
                className="input"
                value={form.semester}
                onChange={(e) => setForm({ ...form, semester: e.target.value })}
              >
                <option value="">Select semester</option>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                  <option key={s} value={s}>Semester {s}</option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium opacity-85">
              <span>Academic Year / Batch</span>
              <input
                className="input"
                placeholder="e.g. 2nd Year or 2024–2028"
                value={form.year}
                onChange={(e) => setForm({ ...form, year: e.target.value })}
                maxLength={20}
              />
            </label>
            <label className="space-y-1 text-xs font-medium opacity-85">
              <span>Enrollment No. (private — only visible to you)</span>
              <input
                className="input"
                placeholder="Optional enrollment ID"
                value={form.enrollmentNo}
                onChange={(e) => setForm({ ...form, enrollmentNo: e.target.value })}
                maxLength={50}
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-medium opacity-85">
            <span>Bio ({(form.bio || '').length}/200)</span>
            <textarea
              className="input min-h-[84px]"
              placeholder="Tell classmates what subjects you enjoy, clubs you're in, or what notes you share…"
              value={form.bio}
              onChange={(e) => setForm({ ...form, bio: e.target.value })}
              maxLength={200}
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
            <label className="btn-ghost text-xs sm:text-sm cursor-pointer">
              {uploading ? 'Uploading photo…' : '📷 Change profile photo'}
              <input type="file" accept=".jpg,.jpeg,.png,.webp" className="hidden" onChange={uploadAvatar} disabled={uploading} />
            </label>
            <div className="flex items-center gap-2">
              <button type="button" className="btn-ghost text-sm" onClick={() => setTab('overview')}>
                Cancel
              </button>
              <button type="submit" className="btn-primary text-sm px-5" disabled={saving}>
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
