import { useEffect, useRef, useState } from 'react';

// Apple-OS-inspired "hello" opening: vibrant shifting aurora mesh backdrop,
// continuous calligraphic SVG stroke-draw for "hello", and smooth unlock lift.
export default function Intro({ onDone }) {
  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const leaveTimerRef = useRef(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const dismiss = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    leaveTimerRef.current = setTimeout(() => onDoneRef.current?.(), 520);
  };

  useEffect(() => {
    const t1 = setTimeout(dismiss, 3100);
    const onKey = (e) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(t1);
      if (leaveTimerRef.current) clearTimeout(leaveTimerRef.current);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // Continuous calligraphic path spelling cursive "hello"
  const helloPath =
    'M 34 102 ' +
    'C 52 86, 74 44, 73 26 ' +
    'C 72 15, 58 16, 54 29 ' +
    'C 48 50, 46 84, 46 108 ' +
    'C 51 86, 65 63, 82 63 ' +
    'C 96 63, 96 82, 92 98 ' +
    'C 90 107, 99 109, 112 100 ' +
    'C 127 90, 142 78, 142 67 ' +
    'C 142 56, 123 57, 117 69 ' +
    'C 109 84, 114 108, 134 108 ' +
    'C 149 108, 161 97, 171 84 ' +
    'C 187 62, 200 35, 198 22 ' +
    'C 196 13, 184 15, 181 26 ' +
    'C 176 48, 175 88, 181 103 ' +
    'C 185 111, 199 109, 213 91 ' +
    'C 229 68, 244 35, 242 22 ' +
    'C 240 13, 228 15, 225 26 ' +
    'C 220 48, 219 88, 225 103 ' +
    'C 231 111, 249 107, 264 88 ' +
    'C 275 74, 290 61, 302 62 ' +
    'C 288 57, 270 67, 267 86 ' +
    'C 264 102, 278 112, 296 108 ' +
    'C 312 104, 321 86, 314 70 ' +
    'C 308 58, 293 62, 294 74 ' +
    'C 295 86, 316 90, 338 80 ' +
    'C 350 75, 360 67, 368 60';

  return (
    <div
      onClick={dismiss}
      role="dialog"
      aria-label="Welcome to CampusConnect"
      className={`intro-curtain fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer transition-all duration-500 ease-out ${
        leaving ? 'opacity-0 scale-105 pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Vibrant Apple-OS liquid aurora backdrop */}
      <div aria-hidden className="intro-aurora-bg">
        <div className="aurora-blob aurora-1" />
        <div className="aurora-blob aurora-2" />
        <div className="aurora-blob aurora-3" />
        <div className="aurora-blob aurora-4" />
        <div className="intro-vignette" />
      </div>

      {/* Center stage: cursive "hello" stroke-draw + brand reveal */}
      <div className="relative z-10 flex flex-col items-center text-center px-6 max-w-2xl w-full">
        <div className="w-full max-w-[440px] sm:max-w-[520px]">
          <svg
            viewBox="0 0 400 132"
            className="w-full h-auto overflow-visible"
            role="img"
            aria-label="hello"
          >
            <defs>
              <linearGradient id="helloPrism" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#fde68a" />
                <stop offset="28%" stopColor="#f9a8d4" />
                <stop offset="58%" stopColor="#a5f3fc" />
                <stop offset="85%" stopColor="#c4b5fd" />
                <stop offset="100%" stopColor="#ffffff" />
              </linearGradient>
              <linearGradient id="helloInk" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#ffffff" />
                <stop offset="55%" stopColor="#f8fafc" />
                <stop offset="100%" stopColor="#fef9c3" />
              </linearGradient>
              <filter id="helloSoftGlow" x="-15%" y="-25%" width="130%" height="150%">
                <feGaussianBlur stdDeviation="5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Luminous prism under-stroke */}
            <path
              d={helloPath}
              pathLength="1000"
              fill="none"
              stroke="url(#helloPrism)"
              strokeWidth="12"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter="url(#helloSoftGlow)"
              className="hello-stroke-glow"
            />
            {/* Crisp handwritten white ink stroke */}
            <path
              d={helloPath}
              pathLength="1000"
              fill="none"
              stroke="url(#helloInk)"
              strokeWidth="6.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="hello-stroke-ink"
            />
          </svg>
        </div>

        <div className="mt-3 space-y-1.5">
          <p className="intro-sub-brand font-display font-bold text-xl sm:text-2xl tracking-tight text-white/95">
            Welcome to <span className="intro-brand-gradient">CampusConnect</span>
          </p>
          <p className="intro-sub-tag text-sm sm:text-base text-white/75">
            Where your campus talks · Chat, Q&amp;A, PYQs &amp; Exams
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          dismiss();
        }}
        className="intro-skip relative z-10 mt-10 text-xs font-medium tracking-wide text-white/70 hover:text-white transition-colors px-4 py-2 rounded-full border border-white/20 bg-white/10 backdrop-blur-md"
      >
        Tap anywhere to enter →
      </button>
    </div>
  );
}
