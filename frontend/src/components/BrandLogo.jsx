import { useId } from 'react';

export function BrandMark({ className = 'w-8 h-8' }) {
  const uid = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={`brand-emblem shrink-0 ${className}`}
    >
      <defs>
        <linearGradient id={`${uid}-tile`} x1="36" y1="24" x2="476" y2="488" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#172033" />
          <stop offset="100%" stopColor="#090d16" />
        </linearGradient>
        <linearGradient id={`${uid}-indigo`} x1="224" y1="146" x2="412" y2="366" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#818cf8" />
          <stop offset="100%" stopColor="#4f46e5" />
        </linearGradient>
      </defs>
      <rect x="20" y="20" width="472" height="472" rx="108" fill={`url(#${uid}-tile)`} />
      <rect x="24" y="24" width="464" height="464" rx="104" stroke="#334155" strokeOpacity="0.72" strokeWidth="6" />
      <path
        d="M278.5 186.5A98 98 0 1 0 278.5 325.5"
        stroke="#f8fafc"
        strokeWidth="46"
        strokeLinecap="butt"
      />
      <path
        d="M394.5 186.5A98 98 0 1 0 394.5 325.5"
        stroke="#0f172a"
        strokeWidth="66"
        strokeLinecap="butt"
      />
      <path
        d="M394.5 186.5A98 98 0 1 0 394.5 325.5"
        stroke={`url(#${uid}-indigo)`}
        strokeWidth="46"
        strokeLinecap="butt"
      />
    </svg>
  );
}

export default function BrandLogo({ size = 'md', showMark = true, className = '' }) {
  const sizes = {
    sm: { mark: 'w-7 h-7', text: 'text-[1.06rem]' },
    md: { mark: 'w-8 h-8 sm:w-9 sm:h-9', text: 'text-[1.12rem] sm:text-[1.24rem]' },
    lg: { mark: 'w-11 h-11', text: 'text-2xl' }
  }[size] || { mark: 'w-8 h-8', text: 'text-lg' };

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {showMark && <BrandMark className={sizes.mark} />}
      <span className={`brand-wordmark ${sizes.text}`}>
        <span className="brand-word-campus">Campus</span>
        <span className="brand-word-connect">Connect</span>
      </span>
    </span>
  );
}
