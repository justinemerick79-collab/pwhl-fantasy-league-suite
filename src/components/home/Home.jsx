import { ChevronRight, Plus } from 'lucide-react';
import { StatusPill } from '../ui/StatusPill';
import { ErrorState, Skeleton } from '../ui/States';
import { getLeagueStage, leagueStageLine } from '../../services/leagueStage';

// Home, at the base URL (CEO, 2026-12-02). Every manager lands here after login.
// Step 1 of the Home plan: one row per league and "Join or start a league". The league cards (score, draft,
// bye week…) and News come in later steps.

const CARD = 'w-full min-h-[64px] flex items-center gap-3 px-4 py-3 rounded-xl border bg-white text-left cursor-pointer';

export default function Home({ leagues, loading, error, onRetry, activeLeagueId, now, onOpenLeague, onJoinOrCreate }) {
  if (loading && leagues.length === 0) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label="Loading">
        <Skeleton className="h-16 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }
  if (error && leagues.length === 0) return <ErrorState title="Couldn't load your leagues" onRetry={onRetry} />;

  return (
    <section aria-label="Your leagues" className="flex flex-col gap-3">
      {leagues.map(l => {
        const live = getLeagueStage(l, { now }) === 'drafting';
        const line = live ? '' : leagueStageLine(l, { now });
        return (
          <button
            key={l.id}
            type="button"
            onClick={() => onOpenLeague(l.id, l.name)}
            aria-current={l.id === activeLeagueId ? 'true' : undefined}
            className={`${CARD} border-[var(--border-primary)] hover:bg-[var(--bg-surface-alt)]`}
          >
            <span className="flex-1 min-w-0 flex flex-col items-start gap-1">
              <span className="max-w-full truncate text-base font-semibold text-[var(--text-primary)]">{l.name}</span>
              {live ? (
                <StatusPill tone="live">Draft live</StatusPill>
              ) : line ? (
                <span className="max-w-full truncate text-sm text-[var(--text-secondary)]">{line}</span>
              ) : null}
            </span>
            <ChevronRight className="w-5 h-5 shrink-0 text-slate-400" aria-hidden="true" />
          </button>
        );
      })}

      <button
        type="button"
        onClick={onJoinOrCreate}
        className={`${CARD} border-dashed border-slate-300 justify-center text-[var(--brand-primary-hover)] font-semibold
          hover:bg-[var(--bg-surface-alt)] ${leagues.length === 0 ? 'min-h-[120px] flex-col' : ''}`}
      >
        <Plus className="w-5 h-5" aria-hidden="true" />
        Join or start a league
      </button>
    </section>
  );
}
