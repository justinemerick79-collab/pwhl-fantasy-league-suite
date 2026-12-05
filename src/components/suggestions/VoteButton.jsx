import { ChevronUp } from 'lucide-react';

// The vote box on an idea: count over an up arrow, pressed when the manager voted. 48 px wide, 56 px tall.
export default function VoteButton({ count = 0, voted = false, onToggle, disabled = false, title = '' }) {
  return (
    <button
      type="button"
      aria-pressed={voted}
      aria-label={`${voted ? 'Remove your vote for' : 'Vote for'} ${title}. ${count} ${count === 1 ? 'vote' : 'votes'}`}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onToggle?.(!voted); }}
      className={`shrink-0 w-12 min-h-[56px] flex flex-col items-center justify-center rounded-lg border text-sm font-bold tabular-nums
        transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed
        ${voted
          ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white'
          : 'border-[var(--border-primary)] bg-white text-[var(--text-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)]'}`}
    >
      <ChevronUp className="w-4 h-4" strokeWidth={3} aria-hidden="true" />
      <span>{count}</span>
    </button>
  );
}
