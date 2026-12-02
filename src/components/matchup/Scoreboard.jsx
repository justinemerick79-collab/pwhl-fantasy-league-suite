import { TeamAvatar } from '../ui/TeamAvatar';
import { formatPoints, formatRecord } from './matchupFormat';

// The first thing seen in season: my team left, opponent right, who leads.
// Ink card; the leading score is Volt, the other white; a tie leaves both white.
function TeamSide({ team, mine, align }) {
  const right = align === 'right';
  return (
    <div className={`min-w-0 flex items-center gap-2 ${right ? 'flex-row-reverse text-right' : ''}`}>
      <TeamAvatar name={team?.teamName} logo={team?.logo} mine={mine} />
      <div className="min-w-0">
        <p className="text-sm font-semibold truncate">{team?.teamName || 'Team'}</p>
        <p className="text-xs text-white/70 tabular-nums">{formatRecord(team)}</p>
      </div>
    </div>
  );
}

export default function Scoreboard({ myTeam, oppTeam, myScore, oppScore, className = '' }) {
  const mine = Number(formatPoints(myScore));
  const theirs = Number(formatPoints(oppScore));
  const tone = (a, b) => (a > b ? 'text-[var(--brand-highlight)]' : 'text-white');
  const scoreClass = 'font-sports text-5xl font-black tabular-nums leading-none';

  return (
    <section aria-label="Score" className={`rounded-2xl bg-[var(--brand-ink)] text-white p-4 ${className}`}>
      <div className="grid grid-cols-2 gap-4">
        <TeamSide team={myTeam} mine />
        <TeamSide team={oppTeam} align="right" />
      </div>
      <div aria-live="polite" className="grid grid-cols-2 gap-4 mt-4">
        <p className={`${scoreClass} ${tone(mine, theirs)}`}>
          <span className="sr-only">{myTeam?.teamName} </span>{formatPoints(myScore)}
        </p>
        <p className={`${scoreClass} text-right ${tone(theirs, mine)}`}>
          <span className="sr-only">{oppTeam?.teamName} </span>{formatPoints(oppScore)}
        </p>
      </div>
    </section>
  );
}
