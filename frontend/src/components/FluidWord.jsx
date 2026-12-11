// Dual-tone brand display wordmark (Campus + Connect).
export default function FluidWord({ word = 'CampusConnect', size = 'hero', delay = 0, className = '' }) {
  const isBrand = word === 'CampusConnect';
  return (
    <span
      className={`fluid-word fluid-${size} ${className}`}
      style={{ animationDelay: `${delay}s` }}
    >
      {isBrand ? (
        <>
          <span className="fluid-tone-a">Campus</span>
          <span className="fluid-tone-b">Connect</span>
        </>
      ) : (
        word
      )}
    </span>
  );
}
