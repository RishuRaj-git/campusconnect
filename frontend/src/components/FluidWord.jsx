// Reusable fluid wordmark with Apple-style vibrant gradient and light sweep.
export default function FluidWord({ word = 'CampusConnect', size = 'hero', delay = 0, className = '' }) {
  return (
    <span
      className={`fluid-word fluid-${size} ${className}`}
      style={{ animationDelay: `${delay}s, 0s` }}
    >
      {word}
      <span className="intro-sheen" style={{ animationDelay: `${delay + 0.35}s` }} aria-hidden />
    </span>
  );
}
