import { StatusPill } from '../ui/StatusPill';
import { SUGGESTION_STATUS } from '../../services/support';
import VoteButton from './VoteButton';

// One idea in a list: vote box, title, two lines of details, status. The row opens the idea (IdeaSheet).
export default function IdeaRow({ idea, voted, onVote, onOpen, mine = false, compact = false }) {
  const status = SUGGESTION_STATUS[idea.status] || SUGGESTION_STATUS.open;
  const merged = idea.mergedFrom?.length || 0;
  return (
    <div className={`flex items-start gap-3 rounded-xl border border-[var(--border-subtle)] bg-white ${compact ? 'p-2.5' : 'p-3'}`}>
      <VoteButton count={idea.voteCount || 0} voted={voted} title={idea.title} onToggle={(want) => onVote?.(idea.id, want)} />
      <button
        type="button"
        onClick={() => onOpen?.(idea.id)}
        className="flex-1 min-w-0 text-left flex flex-col gap-1 py-0.5 cursor-pointer rounded-md
          focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--brand-primary)]"
      >
        <span className="text-sm font-semibold text-[var(--text-primary)] break-words">{idea.title}</span>
        {!compact && idea.details && (
          <span className="text-sm text-[var(--text-secondary)] line-clamp-2 break-words">{idea.details}</span>
        )}
        <span className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {idea.status !== 'open' && <StatusPill tone={status.tone}>{status.label}</StatusPill>}
          {mine && <StatusPill tone="brand">Your idea</StatusPill>}
          {merged > 0 && <span className="text-xs text-[var(--text-secondary)]">+{merged} similar {merged === 1 ? 'idea' : 'ideas'} merged</span>}
          {idea.response && <span className="text-xs font-medium text-[var(--brand-primary-hover)]">Team replied</span>}
        </span>
      </button>
    </div>
  );
}
