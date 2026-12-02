import { useState } from 'react';
import { Skeleton } from '../ui/States';
import { track } from '../../services/analytics';
import { useSchedule } from './useSchedule';
import GameSheet, { GameStatusLine, TeamLogo } from './GameSheet';

// PWHL schedule on Home (CEO, 2026-12-02): today's games, then upcoming ones, by start time. Swipe sideways on a
// phone. A card opens the game tray. Public: shown signed out too. Hidden when there are no games to show.

function TeamRow({ team, goals, started, lead }) {
  return (
    <span className="flex items-center gap-2 min-w-0">
      <TeamLogo team={team} size="sm" />
      <span className={`flex-1 truncate text-sm ${lead ? 'font-bold' : 'font-semibold'} text-[var(--text-primary)]`}>{team.code}</span>
      {started && <span className={`font-sports text-base tabular-nums ${lead ? 'font-bold' : 'font-semibold'} text-[var(--text-primary)]`}>{goals}</span>}
    </span>
  );
}

export default function ScheduleSection() {
  const { games, loading, at } = useSchedule();
  const [openId, setOpenId] = useState(null);
  if (!loading && games.length === 0) return null;
  const open = games.find(g => g.id === openId) || null;

  const openGame = (g) => {
    track('schedule_game_open', { game_id: g.id, state: g.state });
    setOpenId(g.id);
  };

  return (
    <section aria-labelledby="home-schedule" className="flex flex-col gap-2">
      <h2 id="home-schedule" className="text-base font-semibold text-[var(--text-primary)]">PWHL schedule</h2>
      {loading ? (
        <div className="flex gap-3" role="status" aria-label="Loading schedule">
          <Skeleton className="h-28 w-40 shrink-0" />
          <Skeleton className="h-28 w-40 shrink-0" />
        </div>
      ) : (
        <ul className="relative -mx-4 px-4 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-px-4 pb-1
          [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {games.map(g => (
            <li key={g.id} className="snap-start shrink-0 w-40">
              <button
                type="button"
                onClick={() => openGame(g)}
                aria-haspopup="dialog"
                aria-label={`${g.away.name} at ${g.home.name}`}
                className="w-full h-full rounded-xl border border-[var(--border-primary)] bg-white p-3 flex flex-col gap-2
                  text-left hover:bg-[var(--bg-surface-alt)] cursor-pointer"
              >
                <GameStatusLine game={g} nowMs={at} />
                <TeamRow team={g.away} goals={g.awayGoals} started={g.started} lead={g.started && g.awayGoals > g.homeGoals} />
                <TeamRow team={g.home} goals={g.homeGoals} started={g.started} lead={g.started && g.homeGoals > g.awayGoals} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <GameSheet game={open} nowMs={at} onClose={() => setOpenId(null)} />
    </section>
  );
}
