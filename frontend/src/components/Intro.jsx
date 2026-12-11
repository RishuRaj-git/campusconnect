import { useEffect, useId, useRef, useState } from 'react';

// Single continuous Apple macOS-inspired cursive "hello" stroke path.
const HELLO_PATH = [
  // h: tall ascender loop + arch
  'M 64 166 C 98 122, 134 62, 122 44 C 110 26, 90 54, 78 166',
  'C 96 122, 122 96, 142 104 C 156 110, 146 144, 152 162 C 158 174, 178 158, 194 134',
  // e: tilted cursive loop
  'C 216 124, 240 112, 236 98 C 232 84, 202 88, 190 116 C 178 144, 198 172, 230 164 C 254 158, 274 128, 290 96',
  // first l: tall ascender loop
  'C 312 60, 326 36, 314 34 C 300 32, 282 78, 276 138 C 272 166, 294 174, 318 152 C 338 134, 356 106, 370 84',
  // second l: tall ascender loop
  'C 392 54, 404 36, 392 34 C 378 32, 360 78, 354 138 C 350 166, 372 174, 396 154 C 412 140, 424 120, 438 106',
  // o: round counter-clockwise bowl + classic exit flick
  'C 454 92, 484 90, 494 106 C 478 88, 442 96, 434 128 C 426 158, 454 174, 482 160 C 504 148, 512 118, 494 106 C 504 116, 522 118, 540 106',
].join(' ');

// Original fullscreen Apple macOS-style vibrant dark aurora opening curtain
// drawing "hello" stroke-by-stroke before revealing CampusConnect.
export default function Intro({ onDone }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `cc-hello-grad-${uid}`;
  const wideGlowId = `cc-hello-wide-${uid}`;
  const softRimId = `cc-hello-rim-${uid}`;

  const [leaving, setLeaving] = useState(false);
  const leavingRef = useRef(false);
  const leaveTimerRef = useRef(null);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const dismiss = () => {
    if (leavingRef.current) return;
    leavingRef.current = true;
    setLeaving(true);
    leaveTimerRef.current = setTimeout(() => onDoneRef.current?.(), 500);
  };

  useEffect(() => {
    const t1 = setTimeout(dismiss, 3600);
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

  return (
    <div
      onClick={dismiss}
      role="dialog"
      aria-label="Hello, welcome to CampusConnect"
      className={`intro-curtain fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden select-none cursor-pointer px-6 transition-all duration-500 ease-out ${
        leaving ? 'opacity-0 scale-[1.03] pointer-events-none' : 'opacity-100 scale-100'
      }`}
    >
      {/* Vibrant dark aurora mesh backdrop */}
      <div aria-hidden className="intro-aurora-bg">
        <div className="aurora-blob aurora-1" />
        <div className="aurora-blob aurora-2" />
        <div className="aurora-blob aurora-3" />
        <div className="aurora-blob aurora-4" />
      </div>

      {/* Unboxed floating glowing "hello" stroke */}
      <div className="relative z-10 w-full max-w-xl text-center">
        <h1 className="mx-auto max-w-[26rem] sm:max-w-[30rem]">
          <svg
            viewBox="0 0 600 210"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label="hello"
            className="w-full h-auto overflow-visible"
          >
            <defs>
              <linearGradient id={gradId} gradientUnits="userSpaceOnUse" x1="55" y1="110" x2="545" y2="110">
                <stop offset="0%" stopColor="#fde047" />
                <stop offset="30%" stopColor="#f472b6" />
                <stop offset="65%" stopColor="#67e8f9" />
                <stop offset="90%" stopColor="#a5b4fc" />
                <stop offset="100%" stopColor="#fde68a" />
              </linearGradient>
              <filter id={wideGlowId} x="-12%" y="-35%" width="124%" height="170%">
                <feGaussianBlur stdDeviation="16" />
              </filter>
              <filter id={softRimId} x="-8%" y="-25%" width="116%" height="150%">
                <feGaussianBlur stdDeviation="2.5" />
              </filter>
            </defs>

            {/* Wide outer luminous aurora bloom */}
            <path
              d={HELLO_PATH}
              pathLength="1000"
              filter={`url(#${wideGlowId})`}
              stroke={`url(#${gradId})`}
              strokeWidth="34"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.88"
              className="hello-stroke"
            />

            {/* Crisp colorful neon rim */}
            <path
              d={HELLO_PATH}
              pathLength="1000"
              filter={`url(#${softRimId})`}
              stroke={`url(#${gradId})`}
              strokeWidth="22"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="hello-stroke"
            />

            {/* Bright pure-white glowing inner core */}
            <path
              d={HELLO_PATH}
              pathLength="1000"
              stroke="#ffffff"
              strokeWidth="12.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="hello-stroke"
            />
          </svg>
        </h1>

        <p className="intro-sub-tag mt-4 text-lg sm:text-2xl font-bold text-white tracking-tight">
          Welcome to <span className="text-indigo-200">CampusConnect</span>
        </p>

        <p className="intro-sub-meta mt-2 text-xs sm:text-sm text-white/70">
          Where your campus talks · Chat, Q&amp;A, PYQs &amp; Exams
        </p>
      </div>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          dismiss();
        }}
        className="intro-skip relative z-10 mt-10 text-xs sm:text-sm font-medium text-white/60 hover:text-white transition-colors px-4 py-2 rounded-xl"
      >
        Tap anywhere to enter →
      </button>
    </div>
  );
}
