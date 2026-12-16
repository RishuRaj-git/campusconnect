import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, useLocation, useNavigate, Link } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SavedProvider } from './context/SavedContext';
import { ShareProvider } from './components/ShareSheet';
import Navbar from './components/Navbar';
import Intro from './components/Intro';
import SmartSearch from './components/SmartSearch';
import { OfflineIndicator } from './components/PWAInstallButton';
import { AuthPage, Home, Discussions } from './pages/Core';
import { CONTACT_EMAIL, MAKER } from './pages/Legal';
import useReveal from './hooks/useReveal';
import { usePageMeta } from './hooks/usePageMeta';

// Code-split secondary routes so initial home page loads minimal JS
const Chat = lazy(() => import('./pages/Chat'));
const DMs = lazy(() => import('./pages/Features').then((m) => ({ default: m.DMs })));
const PYQ = lazy(() => import('./pages/Features').then((m) => ({ default: m.PYQ })));
const Profile = lazy(() => import('./pages/Profile'));
const Admin = lazy(() => import('./pages/Features').then((m) => ({ default: m.Admin })));
const Teachers = lazy(() => import('./pages/Teachers').then((m) => ({ default: m.Teachers })));
const TeacherDetail = lazy(() => import('./pages/Teachers').then((m) => ({ default: m.TeacherDetail })));
const ExamsPage = lazy(() => import('./pages/Exams').then((m) => ({ default: m.ExamsPage })));
const PrivacyPolicy = lazy(() => import('./pages/Legal').then((m) => ({ default: m.PrivacyPolicy })));
const Confessions = lazy(() => import('./pages/Confessions'));
const SavedPage = lazy(() => import('./pages/Saved'));
const NoticesAgent = lazy(() => import('./pages/NoticesAgent'));

function RouteFallback() {
  return (
    <div className="space-y-3 py-2" aria-busy="true">
      <div className="skeleton h-12 w-56" />
      <div className="skeleton h-40 w-full" />
      <div className="skeleton h-32 w-full" />
    </div>
  );
}

function NotFound() {
  usePageMeta({ title: 'Page not found', noindex: true });
  return (
    <div className="card text-center space-y-3 max-w-md mx-auto mt-6 anim-fade-up">
      <p className="text-5xl">🧭</p>
      <h2 className="font-display font-bold text-xl">Page not found</h2>
      <p className="text-sm opacity-70">That link does not exist — it may have moved or been deleted.</p>
      <Link to="/" className="btn-primary inline-block">Back home</Link>
    </div>
  );
}

function AnimatedRoutes({ onReplayIntro, onOpenSearch }) {
  const loc = useLocation();
  const nav = useNavigate();
  const { logout } = useAuth();

  // Open every new page at the top instead of keeping the previous scroll.
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);

  // Handle expired/suspended sessions via SPA navigation instead of full reload
  useEffect(() => {
    const onUnauthorized = () => {
      logout();
      if (!window.location.pathname.startsWith('/auth')) nav('/auth', { replace: true });
    };
    window.addEventListener('cc:unauthorized', onUnauthorized);
    return () => window.removeEventListener('cc:unauthorized', onUnauthorized);
  }, [logout, nav]);

  return (
    <main className="px-4 pt-4 pb-24 md:pb-16">
      <div className="max-w-5xl mx-auto">
      {/* key remounts on navigation → page-enter transition plays per page */}
      <div key={loc.pathname} className="page-enter">
        <Suspense fallback={<RouteFallback />}>
          <Routes location={loc}>
            <Route path="/" element={<Home onReplayIntro={onReplayIntro} onOpenSearch={onOpenSearch} />} />
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/discussions" element={<Discussions />} />
            <Route path="/confessions" element={<Confessions />} />
            <Route path="/saved" element={<SavedPage />} />
            <Route path="/chat" element={<Chat />} />
            <Route path="/dms" element={<DMs />} />
            <Route path="/pyq" element={<PYQ />} />
            <Route path="/teachers" element={<Teachers />} />
            <Route path="/teachers/:id" element={<TeacherDetail />} />
            <Route path="/exams" element={<ExamsPage />} />
            <Route path="/notices" element={<NoticesAgent />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/profile/:username" element={<Profile />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </div>
      </div>
    </main>
  );
}

export default function App() {
  const [intro, setIntro] = useState(() => {
    try { return !sessionStorage.getItem('cc_intro_seen'); } catch { return true; }
  });
  const [searchOpen, setSearchOpen] = useState(false);
  useReveal();

  const finishIntro = () => {
    try { sessionStorage.setItem('cc_intro_seen', '1'); } catch { /* noop */ }
    setIntro(false);
  };

  // Global Cmd/Ctrl+K (or `/` outside text inputs) opens Smart Search
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !document.activeElement?.isContentEditable) {
          e.preventDefault();
          setSearchOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <AuthProvider>
      <SavedProvider>
        <ShareProvider>
          <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
            {intro && <Intro onDone={finishIntro} />}
            <SmartSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
            <div aria-hidden className="fixed inset-0 -z-10 overflow-hidden">
              <div className="orb orb-a" />
              <div className="orb orb-b" />
              <div className="orb orb-c" />
            </div>
            <Navbar onOpenSearch={() => setSearchOpen(true)} />
            <AnimatedRoutes onReplayIntro={() => setIntro(true)} onOpenSearch={() => setSearchOpen(true)} />
            <OfflineIndicator />
            <footer className="text-center text-xs opacity-80 pb-28 md:pb-8 space-y-1">
              <p>CampusConnect © 2026 — Where your campus talks.</p>
              <p>Made with ❤️ by <b>{MAKER}</b> • <a className="text-brand-600 link-anim" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> • <Link className="text-brand-600 link-anim" to="/privacy">Privacy Policy</Link></p>
            </footer>
          </BrowserRouter>
        </ShareProvider>
      </SavedProvider>
    </AuthProvider>
  );
}
