import { StatusPill } from '../ui/StatusPill';
import { Skeleton } from '../ui/States';

// PWHL games of the day viewed. Same four states as LiveBadge:
// live (LIVE · P2 12:34), unofficial (Final (unofficial)), final (Final), scheduled (7:00 PM).

export function GameStatus({ state, period, clock, time }) {
  if (state === 'live') {
    return <StatusPill tone="live">LIVE · P{period || '1'}{clock ? ` ${clock}` : ''}</StatusPill>;
  }
  if (state === 'unofficial') return <StatusPill tone="warning">Final (unofficial)</StatusPill>;
  if (state === 'final') return <StatusPill tone="neutral">Final</StatusPill>;
  return <span className="text-xs font-semibold text-slate-500 tabular-nums">{time}</span>;
}

function TeamCell({ code, logo, align }) {
  return (
    <span className={`min-w-0 flex items-center gap-2 ${align === 'right' ? 'justify-start' : 'justify-end'}`}>
      {align === 'right' && logo && <img src={logo} alt="" className="w-5 h-5 object-contain shrink-0" />}
      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">{code}</span>
      {align !== 'right' && logo && <img src={logo} alt="" className="w-5 h-5 object-contain shrink-0" />}
    </span>
  );
}

/**
 * One game: away left, home right, score between, status under. `game` is a view model from Matchup.
 * A tap opens the game tray (home/GameSheet.jsx), as on Home.
 */
export function GameCard({ game, onOpen }) {
  const started = game.state !== 'scheduled';
  return (
    <li>
      <button
        type="button"
        onClick={onOpen ? () => onOpen(game) : undefined}
        className="w-full min-h-[44px] rounded-lg border border-[var(--border-primary)] p-3 flex flex-col items-center gap-2
          cursor-pointer hover:bg-[var(--bg-surface-alt)] text-left"
      >
      <span className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <TeamCell code={game.awayCode} logo={game.awayLogo} />
        <span className="font-sports text-lg font-bold tabular-nums text-[var(--text-primary)]">
          {started ? `${game.awayGoals} – ${game.homeGoals}` : '–'}
        </span>
        <TeamCell code={game.homeCode} logo={game.homeLogo} align="right" />
      </span>
      <GameStatus state={game.state} period={game.period} clock={game.clock} time={game.time} />
      </button>
    </li>
  );
}

/** "Games" panel: skeleton while loading, "No games" when empty. */
export function GamesPanel({ dateLabel, games, loading, onOpenGame }) {
  return (
    <section aria-label="Games" className="rounded-xl border border-[var(--border-primary)] bg-white p-4 md:p-6">
      <h2 className="text-lg font-semibold text-[var(--text-primary)]">
        Games {dateLabel && <span className="text-sm font-medium text-slate-500">· {dateLabel}</span>}
      </h2>
      {loading ? (
        <div className="mt-3 grid gap-2 md:grid-cols-2" role="status" aria-label="Loading">
          <Skeleton className="h-20" />
          <Skeleton className="h-20" />
        </div>
      ) : games.length === 0 ? (
        <p className="mt-3 py-6 text-center text-sm text-slate-500">No games</p>
      ) : (
        <ul className="mt-3 grid gap-2 md:grid-cols-2">
          {games.map(g => <GameCard key={g.id} game={g} onOpen={onOpenGame} />)}
        </ul>
      )}
    </section>
  );
}
