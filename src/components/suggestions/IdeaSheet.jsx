import { Sheet } from '../ui/Sheet';
import { StatusPill } from '../ui/StatusPill';
import { SUGGESTION_STATUS, formatWhen } from '../../services/support';
import VoteButton from './VoteButton';

// One idea in full: votes, status, details, the team's response, and the ideas merged into it.
export default function IdeaSheet({ idea, open, onClose, voted, onVote, mine }) {
  if (!idea) return null;
  const status = SUGGESTION_STATUS[idea.status] || SUGGESTION_STATUS.open;
  return (
    <Sheet open={open} onClose={onClose} ariaLabel={idea.title} size="lg">
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <VoteButton count={idea.voteCount || 0} voted={voted} title={idea.title} onToggle={(want) => onVote(idea.id, want)} />
          <div className="flex-1 min-w-0 flex flex-col gap-1.5">
            <h2 className="text-lg font-semibold text-[var(--text-primary)] break-words">{idea.title}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <StatusPill tone={status.tone}>{status.label}</StatusPill>
              {mine && <StatusPill tone="brand">Your idea</StatusPill>}
              <span className="text-xs text-[var(--text-secondary)]">{formatWhen(idea.createdAt)}</span>
            </div>
          </div>
        </div>
        {idea.details && <p className="text-sm text-[var(--text-primary)] whitespace-pre-line break-words">{idea.details}</p>}
        {idea.response && (
          <section className="rounded-lg bg-[var(--brand-primary-tint)] p-3 flex flex-col gap-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--brand-primary-hover)]">Jailbreak team</h3>
            <p className="text-sm text-[var(--text-primary)] whitespace-pre-line">{idea.response}</p>
          </section>
        )}
        {idea.mergedFrom?.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Similar ideas merged here</h3>
            <ul className="list-disc pl-5 text-sm text-[var(--text-secondary)] flex flex-col gap-1">
              {idea.mergedFrom.map(m => <li key={m.id} className="break-words">{m.title}</li>)}
            </ul>
            <p className="text-xs text-[var(--text-secondary)]">Their votes count here.</p>
          </section>
        )}
      </div>
    </Sheet>
  );
}
