import { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api';
import { usePageMeta } from '../hooks/usePageMeta';
import { SaveButton } from '../context/SavedContext';
import { ShareButton } from '../components/ShareSheet';

const CATEGORIES = [
  'Confession',
  'Advice',
  'Vent',
  'Crush',
  'Campus Life',
  'Unpopular Opinion'
];

const REACTIONS = [
  { key: 'heart', emoji: '❤️', label: 'Relate' },
  { key: 'laugh', emoji: '😂', label: 'Funny' },
  { key: 'shock', emoji: '😮', label: 'Wild' },
  { key: 'fire', emoji: '🔥', label: 'Real talk' },
  { key: 'hug', emoji: '🤝', label: 'Support' }
];

const SAMPLE_ALIASES = [
  'Midnight Owl', 'Hostel Ghost', 'Canteen Philosopher', 'Library Phantom',
  'Last Bencher', 'Coffee Nomad', 'Rainy Thinker', 'Hidden Fox',
  'Quiet Scholar', 'Backyard Dreamer'
];

function randomAlias() {
  const base = SAMPLE_ALIASES[Math.floor(Math.random() * SAMPLE_ALIASES.length)];
  const num = Math.floor(10 + Math.random() * 980);
  return `${base} #${num}`;
}

function timeAgo(iso) {
  if (!iso) return '';
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export default function Confessions() {
  usePageMeta({
    title: 'Anonymous Confessions & Discussions',
    description: '100% anonymous campus confessions, advice, vents, and open discussions — no identity stored.'
  });

  const [params, setParams] = useSearchParams();
  const initialQ = params.get('q') || '';

  const [posts, setPosts] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  // Filters
  const [search, setSearch] = useState(initialQ);
  const [filterCat, setFilterCat] = useState('');
  const [sort, setSort] = useState('latest');

  // Composer
  const [showComposer, setShowComposer] = useState(true);
  const [category, setCategory] = useState('Confession');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [alias, setAlias] = useState(() => randomAlias());
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Thread state
  const [openThreads, setOpenThreads] = useState({});
  const [replyDrafts, setReplyDrafts] = useState({});
  const [replyBusy, setReplyBusy] = useState({});
  const [reportedIds, setReportedIds] = useState({});
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const reqIdRef = useRef(0);

  const load = async (reset = true, overrides = {}) => {
    const p = reset ? 1 : page + 1;
    const q = overrides.search !== undefined ? overrides.search : search;
    const cat = overrides.category !== undefined ? overrides.category : filterCat;
    const s = overrides.sort !== undefined ? overrides.sort : sort;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    try {
      const query = { page: p, limit: 20, sort: s };
      if (q.trim()) query.search = q.trim();
      if (cat) query.category = cat;
      const { data, headers } = await api.get('/confessions', { params: query });
      if (reqId !== reqIdRef.current) return;
      const count = parseInt(headers['x-total-count'] || String(data.length), 10);
      setPosts((prev) => (reset ? data : [...prev, ...data]));
      setTotal(count);
      setPage(p);
      setHasMore(count > p * 20);
    } catch {
      // keep existing posts visible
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

  const submitPost = async (e) => {
    e.preventDefault();
    setFeedback({ type: '', text: '' });
    if (body.trim().length < 3) {
      setFeedback({ type: 'error', text: 'Write at least a few words before posting.' });
      return;
    }
    setSubmitting(true);
    try {
      const { data } = await api.post('/confessions', {
        category,
        title: title.trim(),
        body: body.trim(),
        alias: alias.trim()
      });
      setPosts((prev) => [data, ...prev]);
      setTotal((n) => n + 1);
      setTitle('');
      setBody('');
      setAlias(randomAlias());
      setFeedback({ type: 'success', text: `Posted anonymously as ${data.alias} (#${data.number}).` });
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Could not post right now. Try again.' });
    } finally {
      setSubmitting(false);
    }
  };

  const replacePost = (updated) => {
    setPosts((prev) => prev.map((item) => (item._id === updated._id ? updated : item)));
  };

  const upvotePost = async (id) => {
    try {
      const { data } = await api.post(`/confessions/${id}/upvote`);
      replacePost(data);
    } catch { /* ignore rate limit */ }
  };

  const toggleReaction = async (id, reaction) => {
    try {
      const { data } = await api.post(`/confessions/${id}/react`, { reaction });
      replacePost(data);
    } catch { /* ignore */ }
  };

  const submitReply = async (id) => {
    const text = (replyDrafts[id] || '').trim();
    if (!text) return;
    setReplyBusy((p) => ({ ...p, [id]: true }));
    try {
      const { data } = await api.post(`/confessions/${id}/replies`, { body: text });
      replacePost(data);
      setReplyDrafts((p) => ({ ...p, [id]: '' }));
      setOpenThreads((p) => ({ ...p, [id]: true }));
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Reply could not be sent.' });
    } finally {
      setReplyBusy((p) => ({ ...p, [id]: false }));
    }
  };

  const upvoteReply = async (id, replyId) => {
    try {
      const { data } = await api.post(`/confessions/${id}/replies/${replyId}/upvote`);
      replacePost(data);
    } catch { /* ignore */ }
  };

  const reportPost = async (id) => {
    try {
      const { data } = await api.post(`/confessions/${id}/report`);
      setReportedIds((p) => ({ ...p, [id]: true }));
      if (data?.hidden) {
        setPosts((prev) => prev.filter((item) => item._id !== id));
        setTotal((n) => Math.max(0, n - 1));
      }
    } catch { /* ignore */ }
  };

  const deletePost = async (id) => {
    try {
      await api.delete(`/confessions/${id}`);
      setPosts((prev) => prev.filter((item) => item._id !== id));
      setTotal((n) => Math.max(0, n - 1));
      setConfirmDeleteId(null);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.error || 'Could not delete post.' });
    }
  };

  const clearSearch = () => {
    setSearch('');
    setFilterCat('');
    if (params.get('q')) setParams({}, { replace: true });
    load(true, { search: '', category: '' });
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="card !p-4 sm:!p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-bold text-2xl tracking-tight">Anonymous Confessions &amp; Discussions</h1>
          <p className="text-sm opacity-70 mt-0.5">
            100% anonymous · No username stored · No login required · Keep it respectful.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowComposer((s) => !s)}
          className="btn-primary text-sm self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          {showComposer ? 'Hide composer' : '+ New anonymous post'}
        </button>
      </div>

      {/* Anonymous Post Composer */}
      {showComposer && (
        <form onSubmit={submitPost} className="card space-y-3 anim-fade-in">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-base">Speak freely without your name</h2>
            <div className="flex items-center gap-1.5 text-xs">
              <span className="opacity-65">Posting as</span>
              <input
                value={alias}
                onChange={(e) => setAlias(e.target.value)}
                maxLength={36}
                aria-label="Anonymous alias"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-950 px-2 py-1 text-xs font-medium w-40 outline-none focus:border-brand-500"
              />
              <button
                type="button"
                onClick={() => setAlias(randomAlias())}
                className="btn-ghost !px-2 !py-1 text-xs"
                title="Generate a fresh anonymous alias"
              >
                🎲
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Choose category">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                role="radio"
                aria-checked={category === cat}
                onClick={() => setCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  category === cat
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <input
            className="input"
            placeholder="Topic or headline (optional — great for anonymous discussions)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={120}
          />

          <textarea
            className="input min-h-[96px]"
            placeholder="Share a campus confession, ask something awkward, vent about exams, or start an anonymous discussion…"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={2000}
            required
          />

          {feedback.text && (
            <div
              className={`rounded-xl px-3.5 py-2 text-sm border ${
                feedback.type === 'error'
                  ? 'border-red-500/40 bg-red-50/70 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                  : 'border-emerald-500/40 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-xs opacity-55 tabular-nums">{body.length}/2000 characters · Identity never attached</span>
            <button type="submit" className="btn-primary px-5 whitespace-nowrap" disabled={submitting}>
              {submitting ? 'Posting…' : 'Post Anonymously'}
            </button>
          </div>
        </form>
      )}

      {/* Search & Filter Controls */}
      <div className="card !p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            className="input !w-auto flex-1 min-w-[180px]"
            placeholder="Search confessions or topics…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load(true)}
          />
          <select
            className="input !w-auto"
            value={sort}
            onChange={(e) => {
              const next = e.target.value;
              setSort(next);
              load(true, { sort: next });
            }}
            aria-label="Sort anonymous posts"
          >
            <option value="latest">Latest</option>
            <option value="top">Most upvoted</option>
            <option value="discussed">Most discussed</option>
          </select>
          <button type="button" className="btn-primary !py-2 text-sm" onClick={() => load(true)} disabled={loading}>
            Search
          </button>
          {(search || filterCat) && (
            <button type="button" className="btn-ghost !py-2 text-sm" onClick={clearSearch}>
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 overflow-x-auto pb-0.5" role="tablist" aria-label="Filter by category">
          <button
            type="button"
            role="tab"
            aria-selected={filterCat === ''}
            onClick={() => { setFilterCat(''); load(true, { category: '' }); }}
            className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              filterCat === ''
                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            All{total > 0 && !filterCat ? ` (${total})` : ''}
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={filterCat === cat}
              onClick={() => { setFilterCat(cat); load(true, { category: cat }); }}
              className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                filterCat === cat
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Loading skeleton */}
      {loading && posts.length === 0 && (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => <div key={i} className="skeleton h-40 w-full" />)}
        </div>
      )}

      {/* Confessions Feed */}
      <div className="space-y-3">
        {posts.map((c, idx) => {
          const threadOpen = Boolean(openThreads[c._id]);
          const replies = c.replies || [];
          const shownReplies = threadOpen ? replies : replies.slice(0, 2);

          return (
            <article key={c._id} className="card lift space-y-3 anim-fade-up" style={{ '--d': `${Math.min(idx, 6) * 40}ms` }}>
              {/* Clean unboxed metadata header + Save button */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-brand-600 dark:text-accent-400">{c.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums font-medium">#{c.number}</span>
                    <span aria-hidden="true">·</span>
                    <span>{c.alias}</span>
                    <span aria-hidden="true">·</span>
                    <span>{timeAgo(c.createdAt)}</span>
                  </div>
                  {c.title && (
                    <h3 className="font-display font-bold text-lg leading-snug mt-1 break-words">{c.title}</h3>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <ShareButton
                    compact
                    payload={{
                      kind: 'confession',
                      badge: `Confession #${c.number} · ${c.category}`,
                      title: c.title || `Anonymous ${c.category} #${c.number}`,
                      meta: `Posted as ${c.alias} · ${c.upvoteCount || 0} upvotes`,
                      text: c.body,
                      path: `/confessions?q=${encodeURIComponent(c.title || c.body.slice(0, 36))}`
                    }}
                  />
                  <SaveButton
                    itemType="confession"
                    refId={c._id}
                    snapshot={{
                      title: c.title || c.body.slice(0, 90),
                      subtitle: c.body.slice(0, 180),
                      meta: `${c.category} · #${c.number} · ${c.alias}`,
                      link: `/confessions?q=${encodeURIComponent(c.title || c.body.slice(0, 36))}`
                    }}
                  />
                </div>
              </div>

              {/* Body */}
              <p className="text-[15px] leading-relaxed whitespace-pre-wrap break-words">{c.body}</p>

              {/* Action Row: Upvote, Reactions, Replies Toggle, Report/Delete */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => upvotePost(c._id)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-semibold tabular-nums active:scale-95 transition-all ${
                    c.upvoted
                      ? 'bg-brand-600 text-white border-brand-600'
                      : 'border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  ▲ {c.upvoteCount || 0}
                </button>

                {REACTIONS.map((r) => {
                  const active = (c.myReactions || []).includes(r.key);
                  const count = c.reactionCounts?.[r.key] || 0;
                  return (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => toggleReaction(c._id, r.key)}
                      title={r.label}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-xs font-medium tabular-nums active:scale-95 transition-all ${
                        active
                          ? 'border-brand-500/60 bg-brand-600/10 text-brand-700 dark:border-accent-400/60 dark:bg-accent-400/15 dark:text-accent-300'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span>{r.emoji}</span>
                      {count > 0 && <span>{count}</span>}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setOpenThreads((p) => ({ ...p, [c._id]: !p[c._id] }))}
                  className="btn-ghost !py-1.5 !px-3 text-xs font-medium tabular-nums"
                >
                  💬 {c.replyCount || 0} {c.replyCount === 1 ? 'reply' : 'replies'}
                </button>

                <div className="ml-auto flex items-center gap-2 text-xs">
                  {reportedIds[c._id] ? (
                    <span className="opacity-55">Reported</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => reportPost(c._id)}
                      className="text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 px-1.5 py-1 transition-colors"
                    >
                      Report
                    </button>
                  )}

                  {c.canDelete && (
                    confirmDeleteId === c._id ? (
                      <span className="inline-flex items-center gap-1">
                        <button type="button" onClick={() => deletePost(c._id)} className="text-red-600 font-semibold px-1.5 py-1">
                          Confirm delete
                        </button>
                        <button type="button" onClick={() => setConfirmDeleteId(null)} className="opacity-65 px-1 py-1">
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(c._id)}
                        className="text-slate-400 hover:text-red-600 px-1.5 py-1 transition-colors"
                      >
                        Delete
                      </button>
                    )
                  )}
                </div>
              </div>

              {/* Anonymous Discussion Replies */}
              {(shownReplies.length > 0 || threadOpen) && (
                <div className="space-y-2 pt-1">
                  {shownReplies.map((rep) => (
                    <div key={rep._id} className="rounded-xl bg-slate-50 dark:bg-slate-950/80 px-3.5 py-2.5 text-sm space-y-1">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">{rep.alias}</span>
                          {rep.isOp && (
                            <span className="font-bold text-brand-600 dark:text-accent-400">· OP</span>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{timeAgo(rep.createdAt)}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => upvoteReply(c._id, rep._id)}
                          className={`text-xs font-semibold tabular-nums px-2 py-0.5 rounded-lg border transition-colors ${
                            rep.upvoted
                              ? 'bg-brand-600 text-white border-brand-600'
                              : 'border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          ▲ {rep.upvoteCount || 0}
                        </button>
                      </div>
                      <p className="whitespace-pre-wrap break-words leading-snug">{rep.body}</p>
                    </div>
                  ))}

                  {replies.length > 2 && !threadOpen && (
                    <button
                      type="button"
                      onClick={() => setOpenThreads((p) => ({ ...p, [c._id]: true }))}
                      className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline px-1"
                    >
                      View all {replies.length} anonymous replies →
                    </button>
                  )}

                  <div className="flex gap-2 pt-1">
                    <input
                      className="input"
                      placeholder="Reply anonymously…"
                      value={replyDrafts[c._id] || ''}
                      onChange={(e) => setReplyDrafts((p) => ({ ...p, [c._id]: e.target.value }))}
                      onKeyDown={(e) => e.key === 'Enter' && submitReply(c._id)}
                      maxLength={800}
                    />
                    <button
                      type="button"
                      className="btn-primary shrink-0 text-sm"
                      disabled={Boolean(replyBusy[c._id])}
                      onClick={() => submitReply(c._id)}
                    >
                      {replyBusy[c._id] ? '…' : 'Reply'}
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      {posts.length === 0 && !loading && (
        <div className="card text-center py-10 space-y-2">
          <p className="text-base font-semibold">No anonymous posts here yet</p>
          <p className="text-sm opacity-65">
            {search || filterCat
              ? 'No confessions match your current filter.'
              : 'Be the first to share a campus confession or start an anonymous discussion above.'}
          </p>
          {(search || filterCat) && (
            <button type="button" onClick={clearSearch} className="btn-ghost text-sm mt-2">
              Show all posts
            </button>
          )}
        </div>
      )}

      {hasMore && (
        <button type="button" className="btn-ghost w-full" onClick={() => load(false)} disabled={loading}>
          {loading ? 'Loading…' : 'Load more'}
        </button>
      )}
    </div>
  );
}
