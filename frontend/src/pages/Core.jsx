import { useState, useEffect, useRef } from 'react';
import api from '../api';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { ExamCountdown } from './Exams';
import FluidWord from '../components/FluidWord';
import BrandLogo from '../components/BrandLogo';
import { usePageMeta } from '../hooks/usePageMeta';
import { SaveButton, useSaved } from '../context/SavedContext';
import { ShareButton } from '../components/ShareSheet';

export function AuthPage() {
  usePageMeta({ title: 'Login', noindex: true });
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const { login } = useAuth();
  const nav = useNavigate();
  const submit = async (e) => {
    e.preventDefault(); setMsg('');
    try {
      if (mode === 'signup') { await api.post('/auth/signup', { username, password }); setMode('login'); setMsg('Account created! Please log in.'); }
      else {
        const { data } = await api.post('/auth/login', { username, password });
        login(data.token, data.username, data.isAdmin);
        nav('/');
      }
    } catch (err) { setMsg(err.response?.data?.error || 'Something went wrong'); }
  };
  return (
    <div className="max-w-md mx-auto card mt-8">
      <div className="mb-3">
        <BrandLogo size="lg" />
      </div>
      <h1 className="font-display text-xl font-bold mb-0.5">Welcome back</h1>
      <p className="text-sm opacity-70 mb-4">Where your campus talks.</p>
      <div className="flex gap-2 mb-4">
        <button onClick={() => setMode('login')} className={`${mode === 'login' ? 'btn-primary' : 'btn-ghost'} active:scale-95 transition-all duration-150`}>Login</button>
        <button onClick={() => setMode('signup')} className={`${mode === 'signup' ? 'btn-primary' : 'btn-ghost'} active:scale-95 transition-all duration-150`}>Signup</button>
      </div>
      <form key={mode} onSubmit={submit} className="space-y-3 anim-pop-in">
        <input className="input" placeholder="Username" value={username} onChange={e => setUsername(e.target.value)} required />
        <input className="input" type="password" placeholder="Password (6+ chars)" value={password} onChange={e => setPassword(e.target.value)} required />
        <button className="btn-primary w-full">{mode === 'login' ? 'Log in' : 'Sign up'}</button>
      </form>
      {msg && <p key={msg} className="mt-3 text-sm nudge">{msg}</p>}
    </div>
  );
}

const HOME_FEATURES = [
  { to: '/chat', icon: '💬', title: 'Live Chat', desc: 'Campus group room', grad: 'from-indigo-500/20 to-violet-500/20 border-indigo-400/30' },
  { to: '/discussions', icon: '❓', title: 'Queries', desc: 'Ask & upvote Q&A', grad: 'from-pink-500/20 to-rose-500/20 border-pink-400/30' },
  { to: '/confessions', icon: '🎭', title: 'Anonymous', desc: 'Confess & discuss', grad: 'from-violet-500/20 to-fuchsia-500/20 border-violet-400/30' },
  { to: '/pyq', icon: '📚', title: 'PYQ Bank', desc: 'Past exam papers', grad: 'from-amber-500/20 to-orange-500/20 border-amber-400/30' },
  { to: '/teachers', icon: '👩‍🏫', title: 'Teachers', desc: 'Ratings & notes', grad: 'from-emerald-500/20 to-teal-500/20 border-emerald-400/30' },
  { to: '/exams', icon: '⏳', title: 'Exams', desc: 'Live countdowns', grad: 'from-sky-500/20 to-cyan-500/20 border-sky-400/30' },
  { to: '/dms', icon: '✉️', title: 'DMs', desc: '1-on-1 messages', grad: 'from-fuchsia-500/20 to-purple-500/20 border-fuchsia-400/30' },
  { to: '/saved', icon: '🔖', title: 'Saved', desc: 'Your bookmarks', grad: 'from-teal-500/20 to-emerald-500/20 border-teal-400/30' }
];

export function Home({ onReplayIntro, onOpenSearch }) {
  const { count: savedCount } = useSaved();
  usePageMeta({ title: 'Where your campus talks', description: 'CampusConnect: live chat, Q&A, anonymous confessions, PYQ bank, teacher ratings and exam countdowns for your campus.' });
  return (
    <div className="space-y-4">
      <section className="hero-stage px-4 sm:px-8 py-8 sm:py-16 text-center anim-fade-up">
        <div aria-hidden className="hero-mesh">
          <div className="aurora-blob aurora-1" />
          <div className="aurora-blob aurora-2" />
          <div className="aurora-blob aurora-3" />
          <div className="aurora-blob aurora-4" />
        </div>
        <div className="relative z-10 max-w-2xl mx-auto">
          <p className="font-['Caveat',cursive] text-2xl sm:text-3xl font-bold text-amber-100/95 drop-shadow-[0_2px_12px_rgba(253,224,71,0.35)] mb-0.5 sm:mb-1">
            hello, welcome to
          </p>
          <h1><FluidWord size="hero" delay={0.08} className="fluid-aurora" /></h1>
          <p className="text-white/85 mt-2.5 sm:mt-3.5 text-sm sm:text-lg max-w-xl mx-auto leading-relaxed" style={{ textWrap: 'balance' }}>
            Where your campus talks — live group chat, Q&amp;A threads, anonymous confessions, previous year papers, teacher ratings, and exam countdowns.
          </p>
          {onOpenSearch && (
            <div className="mt-5 sm:mt-6 flex justify-center">
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Search CampusConnect"
                className="search-bar-gloss search-bar-hero w-full max-w-lg flex items-center gap-2.5 sm:gap-3 px-4 sm:px-5 py-2.5 sm:py-3 text-left text-sm sm:text-[15px]"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 text-white/90 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <span className="flex-1 truncate text-white/90 font-medium">
                  Search CampusConnect — PYQs, Q&amp;A, Confessions…
                </span>
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 mt-4 sm:mt-5">
            <Link
              to="/chat"
              className="inline-flex items-center justify-center rounded-xl bg-white text-slate-950 hover:bg-white/92 active:scale-95 font-semibold px-5 sm:px-6 py-2.5 text-sm sm:text-base shadow-lg shadow-black/25 transition-all duration-150 whitespace-nowrap"
            >
              Open Chat
            </Link>
            <Link
              to="/pyq"
              className="inline-flex items-center justify-center rounded-xl border border-white/25 bg-white/15 hover:bg-white/25 active:scale-95 text-white font-medium px-4 sm:px-5 py-2.5 text-sm sm:text-base transition-colors transition-transform duration-150 whitespace-nowrap"
            >
              Browse PYQs
            </Link>
            <ShareButton
              label="Share App"
              payload={{
                kind: 'app',
                badge: 'CUSB Student Hub',
                title: 'CampusConnect — Where Your Campus Talks',
                meta: 'Live CUSB Notices AI · PYQ Bank · Exam Countdowns · Teacher Reviews',
                text: 'Get instant AI summaries of CUSB notices, browse past year question papers, track exam countdowns, and talk anonymously or in live campus chat.',
                path: '/'
              }}
              className="!border-white/30 !bg-white/15 hover:!bg-white/25 !text-white !px-4 !py-2.5 !text-sm sm:!text-base"
            />
            {onReplayIntro && (
              <button
                type="button"
                onClick={onReplayIntro}
                className="text-xs sm:text-sm font-medium text-white/75 hover:text-white px-2.5 py-2 transition-colors whitespace-nowrap"
              >
                ↻ Replay hello
              </button>
            )}
          </div>
        </div>
      </section>
      <ExamCountdown />
      <Link
        to="/notices"
        className="card lift reveal group flex items-center justify-between gap-3 !p-3.5 sm:!p-4 border-indigo-500/25 bg-gradient-to-r from-indigo-500/[0.06] via-transparent to-sky-500/[0.06] dark:from-indigo-500/10 dark:to-sky-500/10"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-600 to-slate-900 text-white grid place-items-center shrink-0 shadow-sm group-hover:scale-105 transition-transform">
            <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
              <path d="M5 19h14" />
            </svg>
          </span>
          <div className="min-w-0">
            <h3 className="font-display font-bold text-sm sm:text-base leading-tight">
              CUSB Notices AI Summary Agent
            </h3>
            <p className="text-xs opacity-75 truncate mt-0.5">
              Extract key dates, deadlines &amp; action steps from official cusb.ac.in notices and PDFs
            </p>
          </div>
        </div>
        <span className="btn-primary !py-1.5 !px-3 text-xs shrink-0 whitespace-nowrap">
          Open Agent →
        </span>
      </Link>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {HOME_FEATURES.map((f, i) => (
          <Link
            key={f.to}
            to={f.to}
            className="card lift reveal group flex items-center gap-2.5 sm:gap-3 !p-3 sm:!p-3.5"
            style={{ '--d': `${Math.min(i, 7) * 45}ms` }}
          >
            <span className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-br ${f.grad} border text-base sm:text-lg grid place-items-center shrink-0 group-hover:scale-105 transition-transform`}>
              {f.icon}
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-display font-bold text-sm sm:text-[15px] leading-tight truncate">
                {f.title}
                {f.to === '/saved' && savedCount > 0 ? ` (${savedCount})` : ''}
              </h3>
              <p className="text-[11px] sm:text-xs opacity-70 truncate mt-0.5">{f.desc}</p>
            </div>
            <span aria-hidden className="hidden sm:inline text-slate-400 group-hover:text-brand-600 dark:group-hover:text-accent-400 group-hover:translate-x-0.5 transition-all shrink-0">→</span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Answer({ qid, a, user, onLike }) {
  const [open, setOpen] = useState(false);
  const likes = a.likes?.length || 0;
  const liked = user && a.likes?.includes(user);
  return (
    <div className="bg-slate-50 dark:bg-slate-950 rounded-xl p-3">
      <div className="flex items-center gap-2 text-xs mb-1">
        <Link to={`/profile/${a.author}`} className="font-bold text-brand-600 link-anim">{a.author}</Link>
        {a.createdAt && <span className="opacity-50">{new Date(a.createdAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>}
      </div>
      <p className="text-sm whitespace-pre-wrap">{a.text.length > 300 && !open ? a.text.slice(0, 300) + '…' : a.text}</p>
      {a.text.length > 300 && (
        <button className="text-xs text-brand-600 font-semibold mt-0.5" onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Read more'}</button>
      )}
      <div className="mt-1.5">
        <button
          onClick={() => onLike(qid, a._id)}
          className={`inline-flex items-center gap-1 text-xs font-semibold rounded-full px-3 py-1 border active:scale-90 transition-all ${liked ? 'bg-brand-600 text-white border-brand-600' : 'border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
        >
          ▲ <span key={likes} className="anim-pop inline-block">{likes}</span>
        </button>
      </div>
    </div>
  );
}

export function Discussions() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  usePageMeta({ title: 'Campus Queries', description: 'Ask questions, write answers and upvote the best ones — campus Q&A forum.' });
  const [posts, setPosts] = useState([]);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [search, setSearch] = useState(() => params.get('q') || '');
  const [sort, setSort] = useState('latest');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState({});
  const [drafts, setDrafts] = useState({});
  const reqIdRef = useRef(0);
  const load = async (reset = true, overrides = {}) => {
    const p = reset ? 1 : page + 1;
    const q = overrides.search !== undefined ? overrides.search : search;
    const s = overrides.sort !== undefined ? overrides.sort : sort;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const { data, headers } = await api.get('/discussions', { params: { search: q, sort: s, page: p, limit: 20 } });
      if (reqId !== reqIdRef.current) return; // ignore stale response
      const total = parseInt(headers['x-total-count'] || '0', 10);
      setPosts((prev) => (reset ? data : [...prev, ...data]));
      setPage(p);
      setHasMore(total > p * 20);
    } catch {
      // keep the list that is already on screen
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  };
  useEffect(() => {
    const qParam = params.get('q') || '';
    setSearch(qParam);
    load(true, { search: qParam });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);
  const create = async (e) => {
    e.preventDefault();
    try { await api.post('/discussions', { title, content }); setTitle(''); setContent(''); load(true); }
    catch (err) { alert(err.response?.data?.error || 'Login required to ask'); }
  };
  const likeQ = async (id) => {
    try { const { data } = await api.post(`/discussions/${id}/like`); setPosts((prev) => prev.map((p) => (p._id === id ? data : p))); }
    catch { alert('Login required'); }
  };
  const likeA = async (qid, cid) => {
    try { const { data } = await api.post(`/discussions/${qid}/comments/${cid}/like`); setPosts((prev) => prev.map((p) => (p._id === qid ? data : p))); }
    catch (err) { alert(err.response?.data?.error || 'Login required'); }
  };
  const answer = async (id) => {
    const text = (drafts[id] || '').trim();
    if (!text) return;
    try {
      const { data } = await api.post(`/discussions/${id}/comments`, { text });
      setPosts((prev) => prev.map((p) => (p._id === id ? data : p)));
      setDrafts((prev) => ({ ...prev, [id]: '' }));
      setExpanded((prev) => ({ ...prev, [id]: true }));
    } catch (err) { alert(err.response?.data?.error || 'Failed'); }
  };
  return (
    <div className="space-y-3">
      <h2 className="font-display font-bold text-2xl">❓ Campus Queries</h2>
      <div className="flex flex-wrap gap-2">
        <input className="input !w-auto flex-1 min-w-[160px]" placeholder="Search questions..." value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => e.key === 'Enter' && load(true)} />
        <select className="input !w-auto" value={sort} onChange={e => { const next = e.target.value; setSort(next); load(true, { sort: next }); }}>
          <option value="latest">Latest</option>
          <option value="liked">Most liked</option>
        </select>
        <button className="btn-ghost shrink-0" onClick={() => load(true)}>Go</button>
      </div>
      {user && (
        <form onSubmit={create} className="card space-y-2">
          <h3 className="font-bold">Ask the campus 💬</h3>
          <input className="input" placeholder="Your question in one line? *" value={title} onChange={e => setTitle(e.target.value)} required />
          <textarea className="input" rows="2" placeholder="Details, branch/subject context… (optional, helps better answers)" value={content} onChange={e => setContent(e.target.value)} />
          <button className="btn-primary">Ask question</button>
        </form>
      )}
      {posts.map((p, i) => {
        const answers = [...(p.comments || [])].sort((a, b) => (b.likes || []).length - (a.likes || []).length);
        const isOpen = expanded[p._id];
        const shown = isOpen ? answers : answers.slice(0, 2);
        const n = p.comments?.length || 0;
        return (
          <div key={p._id} className="card lift reveal" style={{ '--d': `${Math.min(i, 8) * 50}ms` }}>
            <div className="flex items-start justify-between gap-2">
              <h3 className="font-display font-bold text-lg leading-snug">{p.title}</h3>
              <div className="flex items-center gap-1.5 shrink-0">
                <ShareButton
                  compact
                  payload={{
                    kind: 'discussion',
                    badge: 'Campus Query',
                    title: p.title,
                    meta: `Asked by ${p.author} · ${n} answer${n === 1 ? '' : 's'}`,
                    text: p.content || 'Join the campus discussion and help answer this query on CampusConnect.',
                    path: `/discussions?q=${encodeURIComponent(p.title)}`
                  }}
                />
                <SaveButton
                  itemType="discussion"
                  refId={p._id}
                  snapshot={{
                    title: p.title,
                    subtitle: (p.content || '').slice(0, 160),
                    meta: `Asked by ${p.author} · ${n} answer${n === 1 ? '' : 's'}`,
                    link: `/discussions?q=${encodeURIComponent(p.title)}`
                  }}
                />
              </div>
            </div>
            {p.content && <p className="text-sm mt-1 opacity-80">{p.content}</p>}
            <p className="text-xs opacity-60 mt-1.5">
              Asked by <Link to={`/profile/${p.author}`} className="text-brand-600 link-anim font-semibold">{p.author}</Link>
              {' '}• <span key={p.likes?.length || 0} className="anim-pop inline-block">👍 {p.likes?.length || 0}</span>
              {' '}• 💬 {n} answer{n === 1 ? '' : 's'}
            </p>
            <div className="flex flex-wrap gap-2 mt-2">
              <button className="btn-ghost text-sm !py-1" onClick={() => likeQ(p._id)}>👍 Like question</button>
              {n > 2 && (
                <button className="btn-ghost text-sm !py-1" onClick={() => setExpanded((prev) => ({ ...prev, [p._id]: !prev[p._id] }))}>
                  {isOpen ? 'Hide answers ▲' : `View all ${n} answers ▼`}
                </button>
              )}
            </div>
            {shown.length > 0 && (
              <div key={String(isOpen)} className="mt-3 space-y-2 anim-fade-up">
                {shown.map(a => <Answer key={a._id} qid={p._id} a={a} user={user} onLike={likeA} />)}
              </div>
            )}
            {user ? (
              <div className="flex gap-2 mt-3">
                <input
                  className="input" placeholder="Write your answer…" value={drafts[p._id] || ''}
                  onChange={e => setDrafts((prev) => ({ ...prev, [p._id]: e.target.value }))}
                  onKeyDown={e => e.key === 'Enter' && answer(p._id)} maxLength={1000}
                />
                <button className="btn-primary shrink-0" onClick={() => answer(p._id)}>Answer</button>
              </div>
            ) : (
              <p className="text-xs opacity-60 mt-3"><Link to="/auth" className="text-brand-600">Log in</Link> to answer.</p>
            )}
          </div>
        );
      })}
      {posts.length === 0 && !loading && <div className="card text-sm opacity-60">No questions yet — ask the first one! ☝️</div>}
      {hasMore && <button className="btn-ghost w-full" onClick={() => load(false)} disabled={loading}>{loading ? 'Loading…' : 'Load more'}</button>}
    </div>
  );
}
