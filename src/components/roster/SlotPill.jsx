import { Loader2, Lock } from 'lucide-react';

// The slot pill on Roster rows (CEO, 2026-12-03, ESPN-style): F / D / G for starter slots, BE for the bench, left of the
// headshot. Tap it to move the player; in the move tray, tap a place's pill to move there.
//
// mode:
//   'action'  — a pill button (today and later days)
//   'target'  — a filled pill button: a place in the move tray
//   'current' — filled Ink, not a button: the player being moved, at the top of the tray
//   'locked'  — greyed pill with a lock (game started or final). Still a button: a tap says why (`onLockedTap`)
//   'busy'    — spinner while the move saves
//   'text'    — plain label, no pill (past days: view only)
// Each pill is a 44 × 44 px target; the visible pill is smaller.

const PILL = 'inline-flex items-center justify-center gap-0.5 h-7 min-w-[2.5rem] px-2 rounded-full text-xs font-bold tracking-wide';

export function SlotPill({ label, mode = 'action', ariaLabel, onClick, onLockedTap, disabled = false }) {
  const box = 'shrink-0 w-12 h-11 flex items-center justify-center';

  if (mode === 'text') {
    return (
      <span className={box}>
        <span className="text-xs font-bold tracking-wide text-slate-600">{label}</span>
      </span>
    );
  }
  if (mode === 'busy') {
    return (
      <span className={box} role="status" aria-label="Saving">
        <span className={`${PILL} border border-[var(--border-primary)] bg-white`}>
          <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-500" aria-hidden="true" />
        </span>
      </span>
    );
  }
  if (mode === 'current') {
    return (
      <span className={box}>
        <span className={`${PILL} bg-[var(--brand-ink)] text-white`}>{label}</span>
      </span>
    );
  }
  if (mode === 'locked') {
    return (
      <button
        type="button"
        aria-disabled="true"
        aria-label={ariaLabel}
        title={ariaLabel}
        onClick={onLockedTap}
        className={`${box} cursor-not-allowed`}
      >
        <span className={`${PILL} bg-slate-100 text-slate-500`}>
          <Lock className="w-3 h-3" aria-hidden="true" />
          {label}
        </span>
      </button>
    );
  }

  const tone = mode === 'target'
    ? 'bg-[var(--brand-primary)] text-white group-hover:bg-[var(--brand-primary-hover)]'
    : 'border border-[var(--brand-primary)] bg-white text-[var(--brand-primary-hover)] group-hover:bg-[var(--brand-primary-tint)]';
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      title={ariaLabel}
      className={`group ${box} cursor-pointer disabled:cursor-not-allowed disabled:opacity-40`}
    >
      <span className={`${PILL} ${tone} transition-colors`}>{label}</span>
    </button>
  );
}

export const BENCH_LABEL = 'BE';
