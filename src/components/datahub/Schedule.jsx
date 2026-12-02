import { ChevronDown } from 'lucide-react';
import { EmptyState, Skeleton } from '../ui/States';
import { GameStatus } from '../matchup/GameCard';
import { GameSummaryDetail } from './BoxScore';
import { shortDate } from './format';

// Feed status: 1 scheduled, 2 in progress, 3 unofficial final, 4 final.
function gameState(status) {
  if (status === '4') return 'final';
  if (status === '1') return 'scheduled';
  if (status === '3') return 'unofficial';
  return 'live';
}

function TeamSide({ code, logo, home }) {
  return (
    <span className={`min-w-0 flex items-center gap-2 ${home ? 'justify-start' : 'justify-end'}`}>
      {home && logo && <img src={logo} alt="" className="w-5 h-5 object-contain shrink-0" />}
      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{code}</span>
      {!home && logo && <img src={logo} alt="" className="w-5 h-5 object-contain shrink-0" />}
    </span>
  );
}

/**
 * Season schedule. Each game is a button (aria-expanded) that opens its box score.
 * games: [{ id, gameId, date, time, venue, status, awayCode, awayLogo, homeCode, homeLogo, awayGoals, homeGoals, isFutureGame }]
 */
export function ScheduleList({ games, expandedGameId, onToggle, summaries, getTeamName }) {
  if (games.length === 0) return <EmptyState title="No schedule yet" />;
  return (
    <ul className="flex flex-col rounded-xl border border-[var(--border-primary)] bg-white divide-y divide-[var(--border-subtle)] overflow-hidden">
      {games.map(g => {
        const open = expandedGameId === g.gameId;
        const state = gameState(g.status);
        const showScore = g.status === '4' || g.status === '3';
        const panelId = `datahub-game-${g.id}`;
        const summary = summaries[g.gameId];
        return (
          <li key={g.id}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={panelId}
              onClick={() => onToggle(g.gameId)}
              className={`w-full min-h-[44px] flex flex-col gap-1.5 px-3 py-2.5 text-left cursor-pointer
                ${open ? 'bg-[var(--bg-surface-alt)]' : 'bg-white hover:bg-slate-50'}`}
            >
              <span className="w-full flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-xs font-semibold text-slate-500">
                  {shortDate(g.date)}
                  {g.venue && <span className="hidden sm:inline font-medium"> · {g.venue}</span>}
                </span>
                <GameStatus state={state} time={g.time} />
              </span>
              <span className="w-full grid grid-cols-[1fr_auto_1fr_auto] items-center gap-3">
                <TeamSide code={g.awayCode} logo={g.awayLogo} />
                <span className="font-sports text-base font-bold tabular-nums text-[var(--text-primary)]">
                  {showScore ? `${g.awayGoals} – ${g.homeGoals}` : '–'}
                </span>
                <TeamSide code={g.homeCode} logo={g.homeLogo} home />
                <ChevronDown
                  className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </span>
            </button>
            {open && (
              <div id={panelId} className="border-t border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3 sm:p-4">
                {!summary ? (
                  <div role="status" aria-label="Loading" className="flex flex-col gap-2">
                    <Skeleton className="h-5 w-40" />
                    <Skeleton className="h-24" />
                  </div>
                ) : (
                  <GameSummaryDetail summary={summary} getTeamName={getTeamName} isFutureGame={g.isFutureGame} />
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
