import { STATUS_TONES } from './statusTones';

// Status pill with words, one meaning per tone (design-tokens.md → Status colours).
// `live` adds a pulsing dot (still while the user prefers reduced motion).
export function StatusPill({ tone = 'neutral', children, className = '' }) {
  const t = STATUS_TONES[tone] || STATUS_TONES.neutral;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${t.pill} ${className}`}
    >
      {tone === 'live' && (
        <span className="relative flex w-2 h-2" aria-hidden="true">
          <span className={`absolute inline-flex w-full h-full rounded-full opacity-75 motion-safe:animate-ping ${t.dot}`} />
          <span className={`relative inline-flex w-2 h-2 rounded-full ${t.dot}`} />
        </span>
      )}
      {children}
    </span>
  );
}
