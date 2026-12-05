import { TeamAvatar } from '../ui/TeamAvatar';
import { formatPoints, formatRecord } from './matchupFormat';
import { ownerFullName } from '../../services/ownerName';

// The first thing seen in season: my team left, opponent right, who leads.
// Ink card; the leading score is Volt, the other white; a tie leaves both white.
// `onOpen` (the opponent): tap the logo or name to open that team's roster tray.
function TeamSide({ team, mine, align, onOpen }) {
  const right = align === 'right';
  const layout = `min-w-0 flex items-center gap-2 ${right ? 'flex-row-reverse text-right' : ''}`;
  const content = (
    <>
      <TeamAvatar name={team?.teamName} logo={team?.logo} mine={mine} />
      <span className="min-w-0 flex flex-col">
        <span className="text-sm font-semibold truncate">{team?.teamName || 'Team'}</span>
        {ownerFullName(team) && <span className="text-xs text-white/70 truncate">{ownerFullName(team)}</span>}
        <span className="text-xs text-white/70 tabular-nums">{formatRecord(team)}</span>
      </span>
    </>
  );
  if (!onOpen || !team) return <div className={layout}>{content}</div>;
  return (
    <button
      type="button"
      onClick={() => onOpen(team)}
      aria-label={`${team.teamName || 'Team'} roster`}
      className={`${layout} min-h-[44px] -m-1 p-1 rounded-lg cursor-pointer hover:bg-white/10`}
    >
      {content}
    </button>
  );
}

export default function Scoreboard({ myTeam, oppTeam, myScore, oppScore, onOpenTeam, className = '' }) {
  const mine = Number(formatPoints(myScore));
  const theirs = Number(formatPoints(oppScore));
  const tone = (a, b) => (a > b ? 'text-[var(--brand-highlight)]' : 'text-white');
  const scoreClass = 'font-sports text-5xl font-black tabular-nums leading-none';

  return (
    <section aria-label="Score" className={`rounded-2xl bg-[var(--brand-ink)] text-white p-4 ${className}`}>
      <div className="grid grid-cols-2 gap-4">
        <TeamSide team={myTeam} mine />
        <TeamSide team={oppTeam} align="right" onOpen={onOpenTeam} />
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
