import { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useSaved } from '../context/SavedContext';
import { useAuth } from '../context/AuthContext';
import { usePageMeta } from '../hooks/usePageMeta';

const TYPE_META = {
  pyq: { label: 'PYQ', icon: '📚', fallbackLink: '/pyq' },
  discussion: { label: 'Q&A', icon: '❓', fallbackLink: '/discussions' },
  confession: { label: 'Confession', icon: '🎭', fallbackLink: '/confessions' },
  teacher: { label: 'Teacher', icon: '👩‍🏫', fallbackLink: '/teachers' }
};

const TABS = [
  { id: 'all', label: 'All' },
  { id: 'pyq', label: 'PYQs' },
  { id: 'discussion', label: 'Q&A' },
  { id: 'confession', label: 'Confessions' },
  { id: 'teacher', label: 'Teachers' }
];

export function SavedItemsPanel({ embedded = false }) {
  const { items, removeSaved, loading } = useSaved();
  const { user } = useAuth();
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');

  const counts = useMemo(() => {
    const c = { all: items.length, pyq: 0, discussion: 0, confession: 0, teacher: 0 };
    for (const it of items) {
      if (c[it.itemType] !== undefined) c[it.itemType] += 1;
    }
    return c;
  }, [items]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((it) => {
      if (filter !== 'all' && it.itemType !== filter) return false;
      if (!needle) return true;
      const hay = `${it.snapshot?.title || ''} ${it.snapshot?.subtitle || ''} ${it.snapshot?.meta || ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [items, filter, q]);

  return (
    <div className="space-y-3">
      {!embedded && (
        <div className="card !p-4 sm:!p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="font-display font-bold text-2xl tracking-tight">Saved Items</h1>
            <p className="text-sm opacity-70 mt-0.5">
              {user
                ? 'Your bookmarked PYQs, questions, teachers, and confessions — synced to your account.'
                : 'Your saved items on this device. Log in anytime to sync bookmarks across devices.'}
            </p>
          </div>
          {!user && (
            <Link to="/auth" className="btn-primary text-sm self-start sm:self-auto whitespace-nowrap">
              Login to sync
            </Link>
          )}
        </div>
      )}

      <div className="card !p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Filter saved items">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={filter === t.id}
                onClick={() => setFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors tabular-nums ${
                  filter === t.id
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {t.label} ({counts[t.id] || 0})
              </button>
            ))}
          </div>
          <input
            className="input !w-auto flex-1 min-w-[160px]"
            placeholder="Filter saved items…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      </div>

      {loading && items.length === 0 && (
        <div className="space-y-2">
          <div className="skeleton h-20 w-full" />
          <div className="skeleton h-20 w-full" />
        </div>
      )}

      {visible.length > 0 ? (
        <div className="grid sm:grid-cols-2 gap-3">
          {visible.map((it) => {
            const meta = TYPE_META[it.itemType] || TYPE_META.pyq;
            const link = it.snapshot?.link || meta.fallbackLink;
            return (
              <div key={`${it.itemType}-${it.refId}`} className="card lift flex flex-col justify-between gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{meta.icon}</span>
                    <span className="font-semibold text-brand-600 dark:text-accent-400">{meta.label}</span>
                    {it.snapshot?.meta && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate">{it.snapshot.meta}</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-display font-bold text-base leading-snug line-clamp-2">
                    {it.snapshot?.title || 'Saved item'}
                  </h3>
                  {it.snapshot?.subtitle && (
                    <p className="text-xs opacity-70 line-clamp-2">{it.snapshot.subtitle}</p>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-800">
                  <Link to={link} className="text-xs font-semibold text-brand-600 dark:text-accent-400 hover:underline">
                    Open {meta.label} →
                  </Link>
                  <button
                    type="button"
                    onClick={() => removeSaved(it.itemType, it.refId)}
                    className="text-xs text-slate-500 hover:text-red-600 transition-colors px-2 py-1"
                  >
                    Remove
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="card text-center py-10 space-y-2">
          <p className="text-base font-semibold">
            {items.length === 0 ? 'No saved items yet' : 'No saved items match this filter'}
          </p>
          <p className="text-sm opacity-65">
            {items.length === 0
              ? 'Tap the Save button on any PYQ, Q&A thread, teacher profile, or anonymous confession to bookmark it here.'
              : 'Try switching tabs or clearing your filter.'}
          </p>
          {items.length === 0 && (
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Link to="/pyq" className="btn-primary text-xs">Browse PYQs</Link>
              <Link to="/confessions" className="btn-ghost text-xs">Explore Confessions</Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function SavedPage() {
  usePageMeta({ title: 'Saved Items', description: 'Your bookmarked PYQs, campus questions, teachers, and anonymous confessions.' });
  return <SavedItemsPanel />;
}
