import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api';
import BrandLogo from './BrandLogo';
import { PWAInstallButton } from './PWAInstallButton';

const tabs = [
  { to: '/', label: 'Home', icon: <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z" /> },
  { to: '/discussions', label: 'Q&A', icon: <><rect x="3" y="5" width="18" height="12" rx="3" /><path d="M9 21l3-4" /></> },
  { to: '/confessions', label: 'Anon', icon: <><path d="M4 8c0-2 3.5-3.5 8-3.5s8 1.5 8 3.5v3.5c0 4.5-3.5 8-8 8s-8-3.5-8-8V8Z" /><path d="M8.5 11.5h2M13.5 11.5h2" /><path d="M9.5 15.5c1.5 1 3.5 1 5 0" /></> },
  { to: '/chat', label: 'Chat', icon: <><circle cx="12" cy="12" r="9" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" /></> },
  { to: '/dms', label: 'DMs', icon: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></> },
  { to: '/pyq', label: 'PYQs', icon: <><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v17H7.5A2.5 2.5 0 0 0 5 21.5v-17Z" /><path d="M5 17h14" /></> },
  { to: '/teachers', label: 'Teachers', icon: <><path d="M22 9 12 4 2 9l10 5 10-5Z" /><path d="M6 11.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5" /><path d="M22 9v5" /></> },
  { to: '/exams', label: 'Exams', icon: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /><circle cx="12" cy="15.5" r="2.2" /><path d="M12 14.5v1l.8.8" /></> },
  { to: '/notices', label: 'Notices AI', icon: <><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" /><path d="M5 19h14" /></> },
  { to: '/profile', label: 'Profile', icon: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5c0-4 3.4-6 7.5-6s7.5 2 7.5 6" /></> }
];

const MOBILE_BOTTOM_ROUTES = new Set(['/', '/chat', '/discussions', '/pyq', '/profile']);
const mobileBottomTabs = tabs.filter((t) => MOBILE_BOTTOM_ROUTES.has(t.to));

const SAVED_TAB = {
  to: '/saved',
  label: 'Saved',
  icon: <path d="M6 4h12a1 1 0 0 1 1 1v16l-7-4-7 4V5a1 1 0 0 1 1-1Z" />
};

const iconProps = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' };

export function ThemeToggle() {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('cc_theme');
    if (saved) return saved === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('cc_theme', dark ? 'dark' : 'light');
  }, [dark]);
  return (
    <button
      onClick={() => setDark(!dark)}
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={`toggle${dark ? ' toggle-dark' : ''}`}
    >
      {dark && (
        <>
          <span className="toggle-star" style={{ left: '.55rem', top: '.3rem', fontSize: '.55rem', animationDelay: '0s' }}>✦</span>
          <span className="toggle-star" style={{ left: '1rem', bottom: '.3rem', fontSize: '.45rem', animationDelay: '.7s' }}>✦</span>
        </>
      )}
      <span key={String(dark)} className="toggle-thumb"><span>{dark ? '🌙' : '☀️'}</span></span>
    </button>
  );
}

function useNotifications() {
  const { user, socket } = useAuth();
  const [items, setItems] = useState([]);
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!user) { setItems([]); setUnread(0); return; }
    api.get('/notifications', { params: { limit: 20 } })
      .then(({ data }) => {
        const list = Array.isArray(data) ? data : [];
        setItems(list);
        setUnread(list.filter((n) => !n.read).length);
      })
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    if (!socket) return;
    const onNotification = (n) => {
      setItems((p) => [n, ...p].slice(0, 20));
      setUnread((c) => c + 1);
    };
    socket.on('notification', onNotification);
    return () => socket.off('notification', onNotification);
  }, [socket]);

  const markAllRead = async () => {
    if (unread <= 0) return;
    try { await api.post('/notifications/read-all'); } catch { /* retry next load */ }
    setItems((p) => p.map((n) => ({ ...n, read: true })));
    setUnread(0);
  };

  return { items, unread, markAllRead };
}

function NotificationButton({ items, unread, markAllRead }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && user && unread > 0) await markAllRead();
  };

  const openItem = (n) => {
    setOpen(false);
    nav(n.type === 'dm' ? '/dms' : n.type === 'mention' ? '/chat' : '/discussions');
  };

  return (
    <div className="relative shrink-0" ref={boxRef}>
      <button
        type="button"
        onClick={toggle}
        aria-label="Notifications"
        aria-expanded={open}
        title="Notifications"
        className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-900/80 hover:bg-slate-100/90 dark:hover:bg-slate-800/90 grid place-items-center text-slate-700 dark:text-slate-200 active:scale-95 transition-all cursor-pointer"
      >
        <svg {...iconProps} className="w-[18px] h-[18px] sm:w-5 sm:h-5">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {user && unread > 0 && (
          <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] max-h-80 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shadow-2xl p-2 z-50 anim-pop-in">
          <div className="flex items-center justify-between px-2.5 py-1.5 border-b border-slate-200/70 dark:border-slate-800 mb-1">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">Notifications</p>
            {user && items.length > 0 && (
              <span className="text-[11px] text-slate-400 tabular-nums">{items.length} recent</span>
            )}
          </div>
          {!user ? (
            <div className="px-2.5 py-3 text-center space-y-2.5">
              <p className="text-xs text-slate-500 dark:text-slate-400">Sign in to receive likes, answers, @mentions, and DM alerts.</p>
              <Link
                to="/auth"
                onClick={() => setOpen(false)}
                className="btn-primary inline-block text-xs !px-4 !py-1.5"
              >
                Login / Sign up
              </Link>
            </div>
          ) : items.length > 0 ? (
            items.map((n) => (
              <button
                key={n._id}
                type="button"
                onClick={() => openItem(n)}
                className={`row-hover block w-full text-left px-2.5 py-2 text-sm cursor-pointer ${n.read ? '' : 'font-semibold'}`}
              >
                <span className="block break-words leading-snug">{n.text}</span>
                {n.createdAt && (
                  <span className="block text-[10px] opacity-50 mt-0.5 tabular-nums">
                    {new Date(n.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </button>
            ))
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400 px-2.5 py-4 text-center">
              Nothing yet. Likes, answers, @mentions and DMs show up here.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export default function Navbar({ onOpenSearch }) {
  const { user, logout, isAdmin } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const { items: notifItems, unread, markAllRead } = useNotifications();

  const [menuOpen, setMenuOpen] = useState(false);
  const [notifsExpanded, setNotifsExpanded] = useState(false);

  // Close menu drawer whenever route changes
  useEffect(() => {
    setMenuOpen(false);
    setNotifsExpanded(false);
  }, [loc.pathname]);

  // Close on Escape + prevent background scroll while drawer is open
  useEffect(() => {
    if (!menuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const toggleMenuNotifs = async () => {
    const next = !notifsExpanded;
    setNotifsExpanded(next);
    if (next && unread > 0) await markAllRead();
  };

  const openNotif = (n) => {
    setMenuOpen(false);
    nav(n.type === 'dm' ? '/dms' : n.type === 'mention' ? '/chat' : '/discussions');
  };

  const menuSections = [
    ...tabs,
    SAVED_TAB,
    ...(isAdmin ? [{
      to: '/admin',
      label: 'Admin',
      icon: <path d="M12 3l2.5 5.5L20 9.5l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1Z" />
    }] : [])
  ];

  return (
    <>
      {/* Header matches <main>'s exact max-w-5xl + px-4 container so left/right edges align consistently */}
      <header className="sticky top-0 z-40 px-4 pt-3">
        <div className="max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3 rounded-2xl frost border px-3 sm:px-4 py-2 shadow-sm">
          {/* Brand Emblem + Wordmark */}
          <Link to="/" aria-label="CampusConnect Home" className="brand-mark shrink-0 whitespace-nowrap">
            <BrandLogo size="md" />
          </Link>

          {/* Right controls: Search (desktop), Notifications, Dark/Light toggle, and Menu button */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Search CampusConnect"
                title="Search CampusConnect (Ctrl+K)"
                className="search-bar-gloss hidden md:inline-flex items-center gap-2 px-4 py-1.5 text-xs sm:text-[13px] text-slate-600 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white shrink-0 whitespace-nowrap"
              >
                <svg {...iconProps} className="w-3.5 h-3.5 text-brand-600 dark:text-accent-400 shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <span className="font-medium">Search CampusConnect</span>
              </button>
            )}

            {/* Native PWA Install Button (auto-appears when installable or on iOS; hides once installed) */}
            <PWAInstallButton variant="header" />

            {/* Consistent Notification Bell in the top bar (desktop & mobile) */}
            <NotificationButton items={notifItems} unread={unread} markAllRead={markAllRead} />

            {/* Dark / Light Mode Toggle stays right here on mobile and desktop */}
            <ThemeToggle />

            {/* Unified Menu Button (mobile & desktop: sections, notifications, search, logout/login) */}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Open menu"
              aria-expanded={menuOpen}
              title="Menu"
              className="relative w-10 h-10 sm:w-11 sm:h-11 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-900/80 hover:bg-slate-100/90 dark:hover:bg-slate-800/90 grid place-items-center text-slate-800 dark:text-slate-100 active:scale-95 transition-all shrink-0 cursor-pointer"
            >
              <svg {...iconProps} className="w-5 h-5">
                {menuOpen ? (
                  <path d="M6 6l12 12M18 6 6 18" />
                ) : (
                  <path d="M4 7h16M4 12h16M4 17h16" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* Mobile: clean 5-tab bottom bar (no horizontal crowding) */}
        <nav className="tabbar md:hidden">
          <div className="max-w-5xl mx-auto grid grid-cols-5 px-1 pt-1 pb-1.5">
            {mobileBottomTabs.map(t => (
              <NavLink key={t.to} to={t.to} className={({ isActive }) => `tab-item !min-w-0 !px-1${isActive ? ' active' : ''}`}>
                {({ isActive }) => (<><svg {...iconProps}>{t.icon}</svg>{t.label}{isActive && <span className="tab-dot" />}</>)}
              </NavLink>
            ))}
          </div>
        </nav>
      </header>

      {/* Unified Menu Drawer (Mobile & Desktop: Sections, Notifications, Search, Logout) */}
      {menuOpen && createPortal(
        <div
          className="fixed inset-0 z-[60] flex justify-end bg-slate-950/50 backdrop-blur-sm"
          onClick={() => setMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="CampusConnect menu"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[86vw] max-w-sm h-full bg-white dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col drawer-slide-in"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800">
              <div className="min-w-0 space-y-1">
                <BrandLogo size="sm" />
                {user ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Signed in as <b>@{user}</b></p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Campus Menu</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 hover:bg-slate-200/80 dark:hover:bg-slate-800 grid place-items-center text-slate-700 dark:text-slate-200 active:scale-95 transition-all shrink-0 cursor-pointer"
              >
                <svg {...iconProps} className="w-5 h-5"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>

            {/* Drawer Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
              {/* Quick Search inside menu */}
              {onOpenSearch && (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); onOpenSearch(); }}
                  className="search-bar-gloss w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-600 dark:text-slate-200 text-left cursor-pointer"
                >
                  <svg {...iconProps} className="w-4 h-4 text-brand-600 dark:text-accent-400 shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                  <span className="font-medium truncate">Search CampusConnect…</span>
                </button>
              )}

              {/* Notifications section inside menu */}
              {user && (
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={toggleMenuNotifs}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-sm font-semibold hover:bg-slate-200/40 dark:hover:bg-slate-800/50 active:bg-slate-200/60 dark:active:bg-slate-800/70 transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <svg {...iconProps} className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0">
                        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                      </svg>
                      <span>Notifications</span>
                      {unread > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold tabular-nums">
                          {unread > 9 ? '9+' : unread}
                        </span>
                      )}
                    </span>
                    <span className="text-xs opacity-60">{notifsExpanded ? 'Hide' : 'View'}</span>
                  </button>
                  {notifsExpanded && (
                    <div className="border-t border-slate-200/70 dark:border-slate-800 max-h-56 overflow-y-auto divide-y divide-slate-200/60 dark:divide-slate-800/70">
                      {notifItems.length > 0 ? notifItems.map((n) => (
                        <button
                          key={n._id}
                          type="button"
                          onClick={() => openNotif(n)}
                          className={`w-full text-left px-3.5 py-2.5 text-xs hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition-colors cursor-pointer ${n.read ? 'opacity-80' : 'font-semibold'}`}
                        >
                          <span className="block break-words leading-snug">{n.text}</span>
                          {n.createdAt && (
                            <span className="block text-[10px] opacity-55 mt-0.5 tabular-nums">
                              {new Date(n.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          )}
                        </button>
                      )) : (
                        <p className="px-3.5 py-3 text-xs opacity-60">No notifications yet. Mentions, answers, and DMs show up here.</p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* All Campus Sections */}
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 px-1">Sections</p>
                <div className="grid grid-cols-2 gap-2">
                  {menuSections.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMenuOpen(false)}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium border transition-all active:scale-95 ${
                          isActive
                            ? 'bg-brand-600 text-white border-brand-600 shadow-sm'
                            : 'bg-slate-50/90 dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-brand-400/50 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                        }`
                      }
                    >
                      <svg {...iconProps} className="w-4 h-4 shrink-0">{item.icon}</svg>
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
              {/* Install CampusConnect PWA Card (auto-hides once installed) */}
              <PWAInstallButton variant="drawer" onAction={() => setMenuOpen(false)} />
            </div>

            {/* Drawer Footer: Logout or Login */}
            <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); logout(); nav('/'); }}
                  className="w-full py-2.5 rounded-xl border border-red-500/35 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100/80 dark:hover:bg-red-950/50 text-red-600 dark:text-red-400 font-semibold text-sm active:scale-[0.98] transition-all cursor-pointer"
                >
                  Logout (@{user})
                </button>
              ) : (
                <Link
                  to="/auth"
                  onClick={() => setMenuOpen(false)}
                  className="btn-primary w-full block text-center text-sm !py-2.5"
                >
                  Login / Sign up
                </Link>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
