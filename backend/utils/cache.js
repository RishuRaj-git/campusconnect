// Lightweight bounded in-memory TTL cache (zero dependencies).
// Used for hot read paths (auth user-status checks, PYQ filter metadata,
// teacher departments) to avoid redundant MongoDB round-trips.
function createTTLCache({ ttlMs = 15000, maxSize = 2000 } = {}) {
  const store = new Map(); // key -> { value, exp }

  return {
    get(key) {
      const entry = store.get(key);
      if (!entry) return undefined;
      if (Date.now() > entry.exp) {
        store.delete(key);
        return undefined;
      }
      return entry.value;
    },
    set(key, value, customTtlMs) {
      if (store.size >= maxSize) {
        const now = Date.now();
        for (const [k, v] of store) {
          if (now > v.exp) store.delete(k);
        }
        // If still full, evict oldest insertion (Map preserves insertion order)
        if (store.size >= maxSize) {
          const firstKey = store.keys().next().value;
          if (firstKey !== undefined) store.delete(firstKey);
        }
      }
      store.set(key, { value, exp: Date.now() + (customTtlMs ?? ttlMs) });
    },
    delete(key) {
      store.delete(key);
    },
    clear() {
      store.clear();
    }
  };
}

// Shared caches so mutations (ban/unban, upload, add teacher) invalidate immediately
const userStatusCache = createTTLCache({ ttlMs: 15000, maxSize: 4000 });
const metaCache = createTTLCache({ ttlMs: 30000, maxSize: 50 });

module.exports = { createTTLCache, userStatusCache, metaCache };
