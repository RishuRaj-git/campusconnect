import { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import api from '../api';
import { useAuth } from './AuthContext';

const LOCAL_KEY = 'cc_saved_items_v1';
const SavedCtx = createContext(null);

function readLocal() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal(list) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, 200)));
  } catch { /* ignore storage quota errors */ }
}

const keyOf = (itemType, refId) => `${itemType}:${String(refId)}`;

export function SavedProvider({ children }) {
  const { user } = useAuth();
  const [items, setItems] = useState(() => readLocal());
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!user) {
      setItems(readLocal());
      return;
    }
    setLoading(true);
    try {
      const { data } = await api.get('/saved');
      if (Array.isArray(data)) {
        // If DB is connected and returns items, prefer server list; if empty and
        // local cache has items (e.g. offline DB preview), keep local items visible.
        if (data.length > 0) {
          setItems(data);
          writeLocal(data);
        } else {
          const local = readLocal();
          setItems(local);
        }
      }
    } catch {
      setItems(readLocal());
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const savedSet = useMemo(() => {
    const set = new Set();
    for (const it of items) set.add(keyOf(it.itemType, it.refId));
    return set;
  }, [items]);

  const isSaved = useCallback((itemType, refId) => {
    if (!itemType || !refId) return false;
    return savedSet.has(keyOf(itemType, refId));
  }, [savedSet]);

  const toggleSave = useCallback(async ({ itemType, refId, snapshot = {} }) => {
    const idStr = String(refId);
    const k = keyOf(itemType, idStr);
    const currentlySaved = savedSet.has(k);

    const optimisticEntry = {
      _id: `local-${k}`,
      itemType,
      refId: idStr,
      snapshot: {
        title: String(snapshot.title || 'Saved item').slice(0, 200),
        subtitle: String(snapshot.subtitle || '').slice(0, 240),
        meta: String(snapshot.meta || '').slice(0, 160),
        link: typeof snapshot.link === 'string' && snapshot.link.startsWith('/') ? snapshot.link : '/'
      },
      createdAt: new Date().toISOString()
    };

    // Optimistic update for snappy UI
    setItems((prev) => {
      const next = currentlySaved
        ? prev.filter((it) => keyOf(it.itemType, it.refId) !== k)
        : [optimisticEntry, ...prev.filter((it) => keyOf(it.itemType, it.refId) !== k)];
      writeLocal(next);
      return next;
    });

    if (user) {
      try {
        const { data } = await api.post('/saved/toggle', {
          itemType,
          refId: idStr,
          snapshot: optimisticEntry.snapshot
        });
        if (data?.saved && data.item) {
          setItems((prev) => {
            const next = [data.item, ...prev.filter((it) => keyOf(it.itemType, it.refId) !== k)];
            writeLocal(next);
            return next;
          });
        }
      } catch {
        // Keep local bookmark state cleanly when offline/preview DB is down
      }
    }

    return !currentlySaved;
  }, [savedSet, user]);

  const removeSaved = useCallback(async (itemType, refId) => {
    const idStr = String(refId);
    const k = keyOf(itemType, idStr);
    setItems((prev) => {
      const next = prev.filter((it) => keyOf(it.itemType, it.refId) !== k);
      writeLocal(next);
      return next;
    });
    if (user) {
      try {
        await api.delete(`/saved/${itemType}/${idStr}`);
      } catch { /* ignore when offline */ }
    }
  }, [user]);

  const value = useMemo(() => ({
    items,
    count: items.length,
    loading,
    isSaved,
    toggleSave,
    removeSaved,
    refresh
  }), [items, loading, isSaved, toggleSave, removeSaved, refresh]);

  return <SavedCtx.Provider value={value}>{children}</SavedCtx.Provider>;
}

export function useSaved() {
  const ctx = useContext(SavedCtx);
  if (!ctx) {
    return {
      items: [],
      count: 0,
      loading: false,
      isSaved: () => false,
      toggleSave: async () => false,
      removeSaved: async () => {},
      refresh: async () => {}
    };
  }
  return ctx;
}

export function SaveButton({ itemType, refId, snapshot, compact = false, className = '' }) {
  const { isSaved, toggleSave } = useSaved();
  const saved = isSaved(itemType, refId);

  const onClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSave({ itemType, refId, snapshot });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={saved}
      aria-label={saved ? 'Remove from saved items' : 'Save item'}
      title={saved ? 'Saved — click to remove' : 'Save for later'}
      className={`inline-flex items-center gap-1.5 rounded-xl border text-xs font-medium active:scale-95 transition-all whitespace-nowrap shrink-0 ${
        compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'
      } ${
        saved
          ? 'border-brand-500/50 bg-brand-600/10 text-brand-700 dark:border-accent-400/50 dark:bg-accent-400/15 dark:text-accent-300'
          : 'border-slate-300/80 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
      } ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="w-3.5 h-3.5 shrink-0"
        fill={saved ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M6 4h12a1 1 0 0 1 1 1v15l-7-4.2L5 20V5a1 1 0 0 1 1-1Z" />
      </svg>
      {!compact && <span>{saved ? 'Saved' : 'Save'}</span>}
    </button>
  );
}
