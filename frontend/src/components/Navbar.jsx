import { useState, useEffect, useRef } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import api from '../api';

const tabs = [
  { to: '/', label: 'Home', icon: <path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1Z" /> },
  { to: '/discussions', label: 'Q&A', icon: <><rect x="3" y="5" width="18" height="12" rx="3" /><path d="M9 21l3-4" /></> },
  { to: '/confessions', label: 'Anon', icon: <><path d="M4 8c0-2 3.5-3.5 8-3.5s8 1.5 8 3.5v3.5c0 4.5-3.5 8-8 8s-8-3.5-8-8V8Z" /><path d="M8.5 11.5h2M13.5 11.5h2" /><path d="M9.5 15.5c1.5 1 3.5 1 5 0" /></> },
  { to: '/chat', label: 'Chat', icon: <><circle cx="12" cy="12" r="9" /><path d="M8.5 12h.01M12 12h.01M15.5 12h.01" /></> },
  { to: '/dms', label: 'DMs', icon: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="m4 7 8 6 8-6" /></> },
  { to: '/pyq', label: 'PYQs', icon: <><path d="M5 4.5A2.5 2.5 0 0 1 7.5 2H19v17H7.5A2.5 2.5 0 0 0 5 21.5v-17Z" /><path d="M5 17h14" /></> },
  { to: '/teachers', label: 'Teachers', icon: <><path d="M22 9 12 4 2 9l10 5 10-5Z" /><path d="M6 11.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-4.5" /><path d="M22 9v5" /></> },
  { to: '/exams', label: 'Exams', icon: <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M8 3v4M16 3v4M3 10h18" /><circle cx="12" cy="15.5" r="2.2" /><path d="M12 14.5v1l.8.8" /></> },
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

function DesktopNotifications({ items, unread, markAllRead }) {
  const { user } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  if (!user) return null;

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && unread > 0) await markAllRead();
  };
  const openItem = (n) => {
    setOpen(false);
    nav(n.type === 'dm' ? '/dms' : n.type === 'mention' ? '/chat' : '/discussions');
  };

  return (
    <div className="relative hidden md:block" ref={boxRef}>
      <button
        onClick={toggle}
        aria-label="Notifications"
        title="Notifications"
        className="btn-ghost !px-2.5 !py-1.5 relative"
      >
        🔔{unread > 0 && <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-80 max-w-[85vw] max-h-80 overflow-y-auto card !p-2 z-30 anim-pop-in">
          <p className="text-xs font-bold uppercase tracking-wide opacity-60 px-2 py-1">Notifications</p>
          {items.map((n) => (
            <button
              key={n._id}
              onClick={() => openItem(n)}
              className={`row-hover block w-full text-left px-2 py-2 text-sm ${n.read ? '' : 'font-semibold'}`}
            >
              <span className="block break-words">{n.text}</span>
              {n.createdAt && (
                <span className="block text-[10px] opacity-50 mt-0.5 tabular-nums">
                  {new Date(n.createdAt).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </button>
          ))}
          {items.length === 0 && <p className="text-sm opacity-60 px-2 py-3">Nothing yet. Likes, answers, mentions and DMs show up here.</p>}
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

  // Close mobile menu whenever route changes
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
      <header className="sticky top-0 z-40 px-3 pt-2.5 sm:pt-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 rounded-2xl md:rounded-none frost md:bg-transparent md:dark:bg-transparent md:backdrop-blur-none border md:border-0 px-3 py-2 md:p-0 shadow-sm md:shadow-none">
          {/* Clean Brand Mark — no purple dot */}
          <Link to="/" className="brand-mark font-display font-bold text-lg sm:text-xl tracking-tight shrink-0 whitespace-nowrap">
            Campus<span className="text-brand-600 dark:text-accent-400">Connect</span>
          </Link>

          {/* Desktop: floating Apple-style pill */}
          <nav className="nav-pill hidden md:flex items-center gap-0.5 px-1.5 py-1.5 min-w-0 overflow-x-auto">
            {tabs.map(t => (
              <NavLink key={t.to} to={t.to} className={({ isActive }) => `nav-link shrink-0${isActive ? ' active' : ''}`}>
                <svg {...iconProps} className="w-4 h-4 shrink-0">{t.icon}</svg>{t.label}
              </NavLink>
            ))}
            {isAdmin && (
              <NavLink to="/admin" className={({ isActive }) => `nav-link shrink-0${isActive ? ' active' : ''}`}>
                <svg {...iconProps} className="w-4 h-4 shrink-0"><path d="M12 3l2.5 5.5L20 9.5l-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1Z" /></svg>Admin
              </NavLink>
            )}
          </nav>

          {/* Right controls: Light/Dark toggle stays here on BOTH mobile & desktop; Menu button on mobile */}
          <div className="flex items-center gap-2 shrink-0">
            {onOpenSearch && (
              <button
                type="button"
                onClick={onOpenSearch}
                aria-label="Search CampusConnect"
                title="Search CampusConnect (Ctrl+K)"
                className="search-bar-gloss hidden md:inline-flex items-center gap-2 px-3.5 py-1.5 text-xs sm:text-[13px] text-slate-600 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white shrink-0 whitespace-nowrap"
              >
                <svg {...iconProps} className="w-3.5 h-3.5 text-brand-600 dark:text-accent-400 shrink-0"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <span className="font-medium">
                  <span className="hidden xl:inline">Search CampusConnect</span>
                  <span className="xl:hidden">Search</span>
                </span>
              </button>
            )}

            <DesktopNotifications items={notifItems} unread={unread} markAllRead={markAllRead} />

            {/* Dark / Light Mode Toggle stays right here on mobile and desktop */}
            <ThemeToggle />

            {/* Desktop auth button */}
            <div className="hidden md:flex items-center gap-2 shrink-0">
              {user ? (
                <>
                  <span className="hidden 2xl:inline text-sm max-w-[8rem] truncate">Hi, <b>{user}</b></span>
                  <button className="btn-ghost !px-3.5 !py-1.5 text-sm shrink-0" onClick={() => { logout(); nav('/'); }}>Logout</button>
                </>
              ) : (
                <Link to="/auth" className="btn-primary !px-4 !py-1.5 text-sm shrink-0">Login</Link>
              )}
            </div>

            {/* Mobile Menu Button (sections, notifications, search, logout/login) */}
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              className="md:hidden relative w-11 h-11 rounded-xl border border-slate-200/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-900/80 grid place-items-center text-slate-800 dark:text-slate-100 active:scale-95 transition-all shrink-0"
            >
              <svg {...iconProps} className="w-5 h-5">
                {menuOpen ? (
                  <path d="M6 6l12 12M18 6 6 18" />
                ) : (
                  <path d="M4 7h16M4 12h16M4 17h16" />
                )}
              </svg>
              {unread > 0 && !menuOpen && (
                <span className="notif-badge">{unread > 9 ? '9+' : unread}</span>
              )}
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

      {/* Mobile Liquid-Glass Menu Drawer (Sections, Notifications, Search, Logout) */}
      {menuOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-sm anim-fade-in"
          onClick={() => setMenuOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="CampusConnect menu"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-[86vw] max-w-sm h-full bg-white/95 dark:bg-slate-950/95 backdrop-blur-2xl border-l border-slate-200/80 dark:border-slate-800 shadow-2xl flex flex-col anim-slide-in"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200/70 dark:border-slate-800">
              <div className="min-w-0">
                <p className="font-display font-bold text-lg tracking-tight text-slate-900 dark:text-white">
                  Campus<span className="text-brand-600 dark:text-accent-400">Connect</span>
                </p>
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
                className="w-10 h-10 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-900 grid place-items-center text-slate-700 dark:text-slate-200 active:scale-95 transition-transform shrink-0"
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
                  className="search-bar-gloss w-full flex items-center gap-2.5 px-4 py-2.5 text-sm text-slate-600 dark:text-slate-200 text-left"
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
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-3 text-sm font-semibold active:bg-slate-200/50 dark:active:bg-slate-800/60 transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <span className="text-base">🔔</span>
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
                          className={`w-full text-left px-3.5 py-2.5 text-xs hover:bg-slate-100/80 dark:hover:bg-slate-800/60 transition-colors ${n.read ? 'opacity-80' : 'font-semibold'}`}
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
                            : 'bg-white/75 dark:bg-slate-900/70 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-brand-400/50'
                        }`
                      }
                    >
                      <svg {...iconProps} className="w-4 h-4 shrink-0">{item.icon}</svg>
                      <span className="truncate">{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            </div>

            {/* Drawer Footer: Logout or Login */}
            <div className="p-4 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
              {user ? (
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); logout(); nav('/'); }}
                  className="w-full py-2.5 rounded-xl border border-red-500/35 bg-red-50/70 dark:bg-red-950/30 text-red-600 dark:text-red-400 font-semibold text-sm active:scale-[0.98] transition-all"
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
        </div>
      )}
    </>
  );
}
