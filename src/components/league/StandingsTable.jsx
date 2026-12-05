import { TeamAvatar } from '../ui/TeamAvatar';
import { EmptyState } from '../ui/States';
import { formatPoints, formatRecord } from '../matchup/matchupFormat';
import { CARD } from './leagueFormat';
import { ownerFullName } from '../../services/ownerName';

// Team name with the owner's name under it, when the team has one.
function TeamNameBlock({ team }) {
  const owner = ownerFullName(team);
  return (
    <span className="min-w-0 flex flex-col">
      <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{team.teamName || 'Team'}</span>
      {owner && <span className="truncate text-xs font-normal text-[var(--text-secondary)]">{owner}</span>}
    </span>
  );
}

// Standings (fantasy-patterns.md → "Standings and playoffs"). `rankedTeams` arrive already sorted the way
// the server seeds the playoffs. A line under the last playoff seed; my row in the brand tint.
// Fits 375 px without sideways scroll: fixed layout, the team name truncates.
export default function StandingsTable({ rankedTeams, myTeamId, playoffTeams, onOpenTeam, className = '' }) {
  if (rankedTeams.length === 0) {
    return (
      <section className={`${CARD} ${className}`}>
        <EmptyState title="No teams yet" />
      </section>
    );
  }

  const cutoff = Number(playoffTeams) || 0;
  const showLine = cutoff > 0 && cutoff < rankedTeams.length;
  const head = 'px-2 py-2.5 text-xs font-semibold text-slate-500';

  return (
    <section className={`${CARD} overflow-hidden ${className}`}>
      <h2 className="sr-only">Standings</h2>
      <div className="overflow-x-auto">
        <table className="w-full table-fixed border-collapse text-left">
          <thead className="bg-[var(--bg-surface-alt)]">
            <tr>
              <th scope="col" className={`${head} w-10 text-center`}>#</th>
              <th scope="col" className={head}>Team</th>
              <th scope="col" className={`${head} w-[4.5rem] text-right`}>W-L-T</th>
              <th scope="col" className={`${head} w-16 text-right pr-3`}>PTS</th>
            </tr>
          </thead>
          <tbody>
            {rankedTeams.map((team, idx) => {
              const mine = Boolean(myTeamId && team.id === myTeamId);
              const lastSeed = showLine && idx === cutoff - 1;
              return (
                <tr
                  key={team.id}
                  aria-current={mine || undefined}
                  className={`${mine ? 'bg-[var(--brand-primary-tint)]' : 'bg-white'}
                    ${lastSeed ? 'border-b-2 border-slate-400' : 'border-b border-[var(--border-subtle)] last:border-b-0'}`}
                >
                  <td className="px-2 py-2 text-center text-sm font-semibold tabular-nums text-slate-500">{idx + 1}</td>
                  <th scope="row" className="px-2 py-2 font-normal">
                    {onOpenTeam && !mine ? (
                      <button
                        type="button"
                        onClick={() => onOpenTeam(team)}
                        aria-label={`${team.teamName || 'Team'} roster`}
                        className="w-full flex items-center gap-2 min-w-0 min-h-[44px] text-left cursor-pointer rounded-lg hover:bg-[var(--bg-surface-alt)]"
                      >
                        <TeamAvatar name={team.teamName} logo={team.logo} size="sm" />
                        <TeamNameBlock team={team} />
                        {lastSeed && <span className="sr-only">(last playoff spot: playoff line below)</span>}
                      </button>
                    ) : (
                      <span className="flex items-center gap-2 min-w-0 min-h-[40px]">
                        <TeamAvatar name={team.teamName} logo={team.logo} size="sm" mine={mine} />
                        <TeamNameBlock team={team} />
                        {mine && <span className="shrink-0 text-xs font-semibold text-[var(--brand-primary-hover)]">You</span>}
                        {lastSeed && <span className="sr-only">(last playoff spot: playoff line below)</span>}
                      </span>
                    )}
                  </th>
                  <td className="px-2 py-2 text-right text-sm tabular-nums text-slate-600">{formatRecord(team)}</td>
                  <td className="px-2 pr-3 py-2 text-right text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatPoints(team.points)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
